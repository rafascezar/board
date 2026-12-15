import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useEditor, useValue, type Editor, type TLImageShape, type TLShapeId, type TLVideoShape } from 'tldraw'
import { Camera, Maximize2, Repeat, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react'
import { isAnimatedImage } from './BoardImageShape'
import { getGifController, subscribeGifRegistry } from './gifDecoder'
import { grabGifStillToCanvas, grabVideoStillToCanvas } from './boardPowerTools'
import { VideoScrubPreview } from './VideoScrubPreview'

type MediaBounds = { left: number; top: number; width: number; height: number }

// Shared reactive flags for Focus View trigger and Smart Autoplay (Phase 3 & 4).
let smartAutoplayEnabled = false
const smartAutoplayListeners = new Set<() => void>()
export function getSmartAutoplay() { return smartAutoplayEnabled }
export function setSmartAutoplay(next: boolean) {
	smartAutoplayEnabled = next
	smartAutoplayListeners.forEach((fn) => fn())
}
export function subscribeSmartAutoplay(fn: () => void) {
	smartAutoplayListeners.add(fn)
	return () => { smartAutoplayListeners.delete(fn) }
}

let focusViewHandler: ((shapeId: TLShapeId) => void) | null = null
export function registerFocusViewHandler(handler: ((shapeId: TLShapeId) => void) | null) {
	focusViewHandler = handler
}
export function openInFocusView(shapeId: TLShapeId) {
	focusViewHandler?.(shapeId)
}

function getVideoElement(editor: Editor, shape: TLVideoShape) {
	const token = shape.id.split(':')[1]
	return editor.getContainer().querySelector<HTMLVideoElement>(`.tl-video-shape-${CSS.escape(token)}`)
}

function getBounds(editor: Editor, shape: TLImageShape | TLVideoShape): MediaBounds | null {
	const bounds = editor.getShapePageBounds(shape)
	if (!bounds) return null
	const topLeft = editor.pageToViewport({ x: bounds.x, y: bounds.y })
	const bottomRight = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
	const width = Math.max(0, bottomRight.x - topLeft.x)
	const height = Math.max(0, bottomRight.y - topLeft.y)
	return width < 44 || height < 44 ? null : { left: topLeft.x, top: topLeft.y, width, height }
}

function formatTime(seconds: number) {
	if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
	const mins = Math.floor(seconds / 60)
	const secs = Math.floor(seconds % 60)
	return `${mins}:${secs.toString().padStart(2, '0')}`
}

function GifControl({ editor, shape, bounds }: { editor: Editor; shape: TLImageShape; bounds: MediaBounds }) {
	const playing = shape.props.playing
	const [, setTick] = useState(0)
	const controller = getGifController(shape.id)

	useEffect(() => {
		const unsubReg = subscribeGifRegistry(() => setTick((t) => t + 1))
		const unsubCtrl = controller?.subscribe(() => setTick((t) => t + 1))
		return () => {
			unsubReg()
			unsubCtrl?.()
		}
	}, [controller])

	const state = controller?.getState()
	const setPlaying = (next: boolean) => editor.updateShape({ id: shape.id, type: 'image', props: { playing: next } })
	const showScrub = bounds.width >= 150 && Boolean(state?.ready)

	return (
		<div className="board-video-overlay" style={bounds}>
			<span className="board-video-badge">GIF</span>
			<button
				className={`board-video-play ${playing ? 'is-playing' : ''}`}
				type="button"
				aria-label={playing ? 'Pause GIF' : 'Play GIF'}
				title={playing ? 'Pause GIF' : 'Play GIF'}
				onPointerDown={(event) => event.stopPropagation()}
				onClick={(event) => { event.stopPropagation(); setPlaying(!playing) }}
			>
				{playing
					? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm6 0h4v14h-4z" /></svg>
					: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>}
			</button>

			{showScrub && controller && state && (
				<div className="board-media-scrubbar" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
					<button
						type="button"
						aria-label="Previous frame"
						title="Previous frame"
						onClick={() => controller.step(-1)}
					>
						<SkipBack size={13} />
					</button>
					<button
						type="button"
						aria-label="Next frame"
						title="Next frame"
						onClick={() => controller.step(1)}
					>
						<SkipForward size={13} />
					</button>
					<input
						type="range"
						min={0}
						max={Math.max(0, state.frameCount - 1)}
						value={state.currentFrame}
						aria-label="Scrub GIF frame"
						onChange={(e) => controller.seekFrame(Number(e.target.value))}
					/>
					<span className="board-media-time">{state.currentFrame + 1}/{state.frameCount}</span>
					<button
						type="button"
						className={state.loop ? 'is-active' : ''}
						aria-label={state.loop ? 'Disable GIF loop' : 'Enable GIF loop'}
						title={state.loop ? 'Loop on' : 'Loop off'}
						onClick={() => controller.setLoop(!state.loop)}
					>
						<Repeat size={13} />
					</button>
					<button
						type="button"
						aria-label="Grab still frame"
						title="Grab a still frame onto canvas"
						onClick={() => void grabGifStillToCanvas(editor, shape, controller)}
					>
						<Camera size={13} />
					</button>
					<button
						type="button"
						aria-label="Open in Focus view"
						title="Focus view"
						onClick={() => openInFocusView(shape.id)}
					>
						<Maximize2 size={13} />
					</button>
				</div>
			)}
		</div>
	)
}

function VideoControl({
	editor,
	shape,
	bounds,
	isEditing,
	onPlay,
}: {
	editor: Editor
	shape: TLVideoShape
	bounds: MediaBounds
	isEditing: boolean
	onPlay: () => void
}) {
	const [currentTime, setCurrentTime] = useState(0)
	const [duration, setDuration] = useState(0)
	const [volume, setVolume] = useState(1)
	const [source, setSource] = useState('')
	const [muted, setMuted] = useState(false)
	const [loop, setLoop] = useState(true)
	const playing = shape.props.playing

	useEffect(() => {
		const container = editor.getContainer()
		// The video may mount after its overlay while the original resolves.
		const sync = (event?: Event) => {
			const video = getVideoElement(editor, shape)
			if (!video || (event && event.target !== video)) return
			video.loop = loop
			setSource(video.currentSrc)
			setVolume(video.volume)
			setCurrentTime(video.currentTime || 0)
			setDuration(Number.isFinite(video.duration) ? video.duration : 0)
			setMuted(video.muted)
		}
		sync()
		const events = ['timeupdate', 'loadedmetadata', 'durationchange', 'volumechange']
		for (const name of events) container.addEventListener(name, sync, true)
		return () => {
			for (const name of events) container.removeEventListener(name, sync, true)
		}
	}, [editor, shape, loop, playing])

	const togglePlay = () => {
		const video = getVideoElement(editor, shape)
		if (playing) {
			video?.pause()
			editor.updateShape({ id: shape.id, type: 'video', props: { playing: false } })
			if (isEditing) editor.setEditingShape(null)
		} else {
			onPlay()
		}
	}

	const seek = (nextTime: number) => {
		const video = getVideoElement(editor, shape)
		if (video) {
			video.currentTime = nextTime
			setCurrentTime(nextTime)
		}
	}

	const toggleMute = () => {
		const video = getVideoElement(editor, shape)
		if (video) {
			video.muted = !video.muted
			setMuted(video.muted)
		}
	}

	const showScrub = bounds.width >= 150

	return (
		<div className="board-video-overlay" style={bounds}>
			<span className="board-video-badge">Video</span>
			{!playing && (
				<button
					className="board-video-play"
					type="button"
					aria-label="Play video"
					title="Play video"
					onPointerDown={(event) => event.stopPropagation()}
					onClick={(event) => { event.stopPropagation(); onPlay() }}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>
				</button>
			)}
			{playing && (
				<button
					className="board-video-play is-playing"
					type="button"
					aria-label="Pause video"
					title="Pause video"
					onPointerDown={(event) => event.stopPropagation()}
					onClick={(event) => { event.stopPropagation(); togglePlay() }}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm6 0h4v14h-4z" /></svg>
				</button>
			)}

			{showScrub && (
				<div className="board-media-scrubbar" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
					<VideoScrubPreview src={source} duration={duration}>
						<input
							type="range"
							min={0}
							max={Math.max(duration, 0.1)}
							step={0.05}
							value={Math.min(currentTime, Math.max(duration, 0.1))}
							aria-label="Scrub video timeline"
							onChange={(e) => seek(Number(e.target.value))}
						/>
					</VideoScrubPreview>
					<span className="board-media-time">{formatTime(currentTime)}/{formatTime(duration)}</span>
					{bounds.width >= 360 && <input type="range" aria-label="Video volume" min={0} max={1} step={0.01}
						style={{ flex: '0 0 52px' }} value={muted ? 0 : volume}
						onChange={event => {
							const video = getVideoElement(editor, shape)
							if (video) {
								video.volume = Number(event.target.value)
								video.muted = video.volume === 0
							}
						}} />}
					<button type="button" aria-label={muted ? 'Unmute video' : 'Mute video'} title={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
						{muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
					</button>
					<button type="button" className={loop ? 'is-active' : ''} aria-label="Toggle loop" title={loop ? 'Loop on' : 'Loop off'} onClick={() => setLoop((l) => !l)}>
						<Repeat size={13} />
					</button>
					<button
						type="button"
						aria-label="Grab still frame"
						title="Grab a still frame onto canvas"
						onClick={() => {
							const video = getVideoElement(editor, shape)
							if (video) void grabVideoStillToCanvas(editor, shape, video)
						}}
					>
						<Camera size={13} />
					</button>
					<button type="button" aria-label="Open in Focus view" title="Focus view" onClick={() => openInFocusView(shape.id)}>
						<Maximize2 size={13} />
					</button>
				</div>
			)}
		</div>
	)
}

export function BoardMediaOverlay() {
	const editor = useEditor()
	const initializedMedia = useRef(new Set<string>())
	const [smartAuto, setSmartAuto] = useState(getSmartAutoplay)
	const media = useValue('board media', () => editor.getCurrentPageShapes().filter((shape): shape is TLImageShape | TLVideoShape => {
		if (shape.type === 'video') return true
		return shape.type === 'image' && !!isAnimatedImage(editor, shape)
	}), [editor])
	const editingShapeId = useValue('editing media', () => editor.getEditingShapeId(), [editor])
	const camera = useValue('media overlay camera', () => editor.getCamera(), [editor])
	void camera

	useEffect(() => subscribeSmartAutoplay(() => setSmartAuto(getSmartAutoplay())), [])

	// Durable invariant: GIF and MP4 arrive paused on open/refresh.
	useLayoutEffect(() => {
		const changes = media.flatMap((shape) => {
			if (initializedMedia.current.has(shape.id)) return []
			initializedMedia.current.add(shape.id)
			return [{ id: shape.id, type: shape.type, props: shape.type === 'video' ? { playing: false, autoplay: false } : { playing: false } }]
		})
		if (changes.length) editor.updateShapes(changes as never)
	}, [editor, media])

	// Smart Autoplay (opt-in toggle, Phase 4): auto-plays the most centered visible media muted, pauses offscreen media.
	useEffect(() => {
		if (!smartAuto || !media.length) return
		const vp = editor.getViewportPageBounds()
		const center = vp.center
		let bestId: TLShapeId | null = null
		let bestDist = Infinity
		for (const shape of media) {
			const b = editor.getShapePageBounds(shape)
			if (!b || !vp.collides(b)) continue
			const dist = Math.hypot(b.center.x - center.x, b.center.y - center.y)
			if (dist < bestDist) {
				bestDist = dist
				bestId = shape.id
			}
		}
		for (const shape of media) {
			const shouldPlay = shape.id === bestId
			if (shape.type === 'video') {
				const video = getVideoElement(editor, shape)
				if (shouldPlay && !shape.props.playing) {
					if (video) { video.muted = true; void video.play().catch(() => undefined) }
					editor.updateShape({ id: shape.id, type: 'video', props: { playing: true } })
				} else if (!shouldPlay && shape.props.playing && shape.id !== editingShapeId) {
					video?.pause()
					editor.updateShape({ id: shape.id, type: 'video', props: { playing: false } })
				}
			} else if (shape.type === 'image') {
				if (shouldPlay !== shape.props.playing) {
					editor.updateShape({ id: shape.id, type: 'image', props: { playing: shouldPlay } })
				}
			}
		}
	}, [editor, media, smartAuto, camera, editingShapeId])

	const playVideo = (shape: TLVideoShape) => {
		const video = getVideoElement(editor, shape)
		if (video) {
			void video.play().catch(() => undefined)
		}
		editor.updateShape({ id: shape.id, type: 'video', props: { playing: true, autoplay: false } })
		editor.select(shape.id)
		editor.setEditingShape(shape.id)
	}

	return (
		<div className="board-media-overlays" aria-label="Media controls">
			{media.map((shape) => {
				const bounds = getBounds(editor, shape)
				if (!bounds) return null
				if (shape.type === 'image') return <GifControl key={shape.id} editor={editor} shape={shape} bounds={bounds} />
				return (
					<VideoControl
						key={shape.id}
						editor={editor}
						shape={shape}
						bounds={bounds}
						isEditing={shape.id === editingShapeId}
						onPlay={() => playVideo(shape)}
					/>
				)
			})}
		</div>
	)
}
