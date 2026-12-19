import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useEditor, useValue, type Editor, type TLImageShape, type TLShapeId, type TLVideoShape } from 'tldraw'
import { Camera, Check, ChevronLeft, ChevronRight, Maximize2, MessageSquarePlus, Pause, Play, Repeat, Trash2, Undo2, Volume2, VolumeX, X } from 'lucide-react'
import { BoardReviewDrawing } from './BoardReviewDrawing'
import { MakeIcon } from './boardMakeIcons'
import { useFilmstrip } from './BoardVideoReviewWorkspace'
import { isAnimatedImage } from './BoardImageShape'
import { getGifController, subscribeGifRegistry } from './gifDecoder'
import { grabGifStillToCanvas, grabVideoStillToCanvas } from './boardPowerTools'
import { croppingVideoIdAtom, getSavedVideoTime, mediaLabelsAtom, pauseAllBoardMedia, persistVideoTime, reviewingVideoAtom, smartAutoplayAtom } from './boardMediaState'
import { addNote, clearRange, deleteNote, formatTimecode, getReview, registerReviewPlayer, setRangePoint, toggleNoteDone, type ReviewStroke } from './boardVideoReview'

const videoSteppers = new Map<string, (delta: number) => void>()
export function stepVideoShape(shapeId: string, delta: number) {
	const step = videoSteppers.get(shapeId)
	if (!step) return false
	step(delta)
	return true
}

const STANDARD_FPS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60]
function snapDetectedFps(rawFps: number) {
	for (const rate of STANDARD_FPS) {
		if (Math.abs(rawFps - rate) / rate < 0.04) return rate
	}
	return Math.max(12, Math.min(120, Math.round(rawFps)))
}

function formatPreciseTime(seconds: number) {
	if (!Number.isFinite(seconds) || seconds < 0) return '0:00.00'
	const totalCentis = Math.round(seconds * 100)
	const mins = Math.floor(totalCentis / 6000)
	const secs = Math.floor((totalCentis % 6000) / 100)
	const centis = totalCentis % 100
	return `${mins}:${secs.toString().padStart(2, '0')}.${centis.toString().padStart(2, '0')}`
}

type MediaBounds = { left: number; top: number; width: number; height: number }
type ViewportPoint = { x: number; y: number }

function isPointerOverMedia(pointer: ViewportPoint | null, bounds: MediaBounds, includeBar: boolean) {
	if (!pointer) return false
	const extraBottom = includeBar ? 56 : 0
	const extraX = includeBar ? Math.max(0, (330 - bounds.width) / 2) + 8 : 0
	return (
		pointer.x >= bounds.left - extraX &&
		pointer.x <= bounds.left + bounds.width + extraX &&
		pointer.y >= bounds.top &&
		pointer.y <= bounds.top + bounds.height + extraBottom
	)
}

// Shared handler for opening Focus View from media controls.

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
	if (width < 44 || height < 44) return null
	const screen = editor.getViewportScreenBounds()
	if (bottomRight.x < -80 || bottomRight.y < -80 || topLeft.x > screen.width + 80 || topLeft.y > screen.height + 80) return null
	return { left: topLeft.x, top: topLeft.y, width, height }
}

function overlayStyle(bounds: MediaBounds): React.CSSProperties {
	return {
		['--media-x' as string]: `${bounds.left}px`,
		['--media-y' as string]: `${bounds.top}px`,
		left: 0,
		top: 0,
		width: bounds.width,
		height: bounds.height,
		transform: `translate3d(${bounds.left}px, ${bounds.top}px, 0)`,
	}
}

function formatTime(seconds: number) {
	if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
	const mins = Math.floor(seconds / 60)
	const secs = Math.floor(seconds % 60)
	return `${mins}:${secs.toString().padStart(2, '0')}`
}

function GifControl({
	editor,
	shape,
	bounds,
	hasPlayed,
	isHovered,
	isMultiSelected,
	showMediaLabels,
	onMarkPlayed,
	onMarkHovered,
	onManualToggle,
}: {
	editor: Editor
	shape: TLImageShape
	bounds: MediaBounds
	hasPlayed: boolean
	isHovered: boolean
	isMultiSelected: boolean
	showMediaLabels: boolean
	onMarkPlayed: () => void
	onMarkHovered: () => void
	onManualToggle: () => void
}) {
	const playing = shape.props.playing
	const [barInteracting, setBarInteracting] = useState(false)
	const [barHovered, setBarHovered] = useState(false)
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

	const beginBarInteraction = () => {
		setBarInteracting(true)
		const end = () => {
			setBarInteracting(false)
			window.removeEventListener('pointerup', end)
			window.removeEventListener('pointercancel', end)
		}
		window.addEventListener('pointerup', end)
		window.addEventListener('pointercancel', end)
	}

	const state = controller?.getState()
	const setPlaying = (next: boolean) => {
		onManualToggle()
		if (next) onMarkPlayed()
		editor.run(() => {
			editor.updateShape({ id: shape.id, type: 'image', props: { playing: next } })
		}, { history: 'ignore' })
	}
	const canShowScrub = bounds.width >= 150 && Boolean(state?.ready)
	const barVisible = canShowScrub && hasPlayed && (isHovered || barInteracting)
	const suppressCenterPlay = isMultiSelected || (!playing && barVisible && (barHovered || barInteracting))

	useEffect(() => {
		if (!barVisible) setBarHovered(false)
	}, [barVisible])

	return (
		<div className={`board-video-overlay ${barVisible ? 'is-bar-visible' : ''}`} style={overlayStyle(bounds)}>
			{showMediaLabels && <span className="board-video-badge">GIF</span>}
			{(!playing || !canShowScrub) && (
				<button
					className={`board-video-play ${playing ? 'is-playing' : ''} ${suppressCenterPlay ? 'is-suppressed' : ''}`}
					type="button"
					aria-hidden={suppressCenterPlay}
					tabIndex={suppressCenterPlay ? -1 : undefined}
					aria-label={playing ? 'Pause GIF' : 'Play GIF'}
					title={playing ? 'Pause GIF' : 'Play GIF'}
					onPointerDown={(event) => event.stopPropagation()}
					onClick={(event) => {
						event.stopPropagation()
						onMarkHovered()
						setPlaying(!playing)
					}}
				>
					{playing
						? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm6 0h4v14h-4z" /></svg>
						: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>}
				</button>
			)}

			{canShowScrub && hasPlayed && controller && state && (
				<div
					className={`board-media-scrubbar ${barVisible ? '' : 'is-hidden'}`}
					aria-hidden={!barVisible}
					onPointerEnter={() => setBarHovered(true)}
					onPointerLeave={() => setBarHovered(false)}
					onPointerDown={(e) => { e.stopPropagation(); beginBarInteraction() }}
					onClick={(e) => e.stopPropagation()}
				>
					{!playing && state.frameCount > 1 && bounds.width >= 260 && (state.loop || state.currentFrame > 0) && (
						<button
							type="button"
							aria-label="Previous frame"
							title="Previous frame (←)"
							onClick={(e) => { e.currentTarget.blur(); controller.step(-1) }}
						>
							<ChevronLeft size={14} />
						</button>
					)}
					<button
						type="button"
						className={playing ? 'is-active' : ''}
						aria-label={playing ? 'Pause GIF' : 'Play GIF'}
						title={playing ? 'Pause GIF' : 'Play GIF'}
						onClick={(event) => { event.currentTarget.blur(); onMarkHovered(); setPlaying(!playing) }}
					>
						{playing ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
					</button>
					{!playing && state.frameCount > 1 && bounds.width >= 260 && (state.loop || state.currentFrame < state.frameCount - 1) && (
						<button
							type="button"
							aria-label="Next frame"
							title="Next frame (→)"
							onClick={(e) => { e.currentTarget.blur(); controller.step(1) }}
						>
							<ChevronRight size={14} />
						</button>
					)}
					<input
						type="range"
						min={0}
						max={Math.max(0, state.frameCount - 1)}
						value={state.currentFrame}
						aria-label="Scrub GIF frame"
						onPointerUp={(e) => e.currentTarget.blur()}
						onChange={(e) => controller.seekFrame(Number(e.target.value))}
					/>
					<span className="board-media-time is-gif">{state.currentFrame + 1}/{state.frameCount}</span>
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
	hasPlayed,
	isHovered,
	isMultiSelected,
	showMediaLabels,
	onMarkPlayed,
	onMarkHovered,
	onManualToggle,
	onPlay,
}: {
	editor: Editor
	shape: TLVideoShape
	bounds: MediaBounds
	isEditing: boolean
	hasPlayed: boolean
	isHovered: boolean
	isMultiSelected: boolean
	showMediaLabels: boolean
	onMarkPlayed: () => void
	onMarkHovered: () => void
	onManualToggle: () => void
	onPlay: () => void
}) {
	const [currentTime, setCurrentTime] = useState(() => getSavedVideoTime(shape))
	const [duration, setDuration] = useState(0)
	const [volume, setVolume] = useState(1)
	const [muted, setMuted] = useState(false)
	const [loop, setLoop] = useState(true)
	const playing = shape.props.playing
	const [barInteracting, setBarInteracting] = useState(false)
	const [barHovered, setBarHovered] = useState(false)
	const [previewSource, setPreviewSource] = useState<string | null>(null)
	const [previewPosition, setPreviewPosition] = useState<number | null>(null)
	const previewActive = previewPosition !== null && !playing && !barInteracting
	const previewFrames = useFilmstrip(previewSource, duration)
	const fpsRef = useRef(30)
	const seekingRef = useRef(false)
	const pendingSeekRef = useRef<number | null>(null)
	const seekFallbackRef = useRef<number | null>(null)
	const scrubbingRef = useRef(false)
	const resumeAfterScrubRef = useRef(false)
	const vfcActiveRef = useRef(false)

	useEffect(() => {
		if (!previewActive) {
			setPreviewSource(null)
			return
		}
		const delay = window.setTimeout(() => {
			setPreviewSource(getVideoElement(editor, shape)?.currentSrc || null)
		}, 200)
		return () => window.clearTimeout(delay)
	}, [previewActive, editor, shape.id])

	const beginBarInteraction = () => {
		setBarInteracting(true)
		const end = () => {
			setBarInteracting(false)
			window.removeEventListener('pointerup', end)
			window.removeEventListener('pointercancel', end)
		}
		window.addEventListener('pointerup', end)
		window.addEventListener('pointercancel', end)
	}

	// Coalesced one-seek-at-a-time pipeline so dragging updates the actual canvas video frame-by-frame without stalling the decoder.
	const flushSeek = (video: HTMLVideoElement, target: number) => {
		const maxDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration
		const clamped = Math.max(0, Math.min(maxDur > 0 ? Math.max(maxDur - 0.002, 0) : target, target))
		setCurrentTime(clamped)
		if (Math.abs(video.currentTime - clamped) < 0.0005) return
		if (seekingRef.current) {
			pendingSeekRef.current = clamped
			return
		}
		seekingRef.current = true
		if (seekFallbackRef.current) window.clearTimeout(seekFallbackRef.current)
		seekFallbackRef.current = window.setTimeout(() => {
			seekingRef.current = false
			const next = pendingSeekRef.current
			pendingSeekRef.current = null
			if (next !== null) flushSeek(video, next)
		}, 180)
		video.currentTime = clamped
	}

	const stepFrame = (delta: number) => {
		const video = getVideoElement(editor, shape)
		if (!video) return
		onMarkPlayed()
		if (playing || !video.paused) {
			video.pause()
			editor.run(() => {
				editor.updateShape({ id: shape.id, type: 'video', props: { playing: false } })
			}, { history: 'ignore' })
			if (isEditing) editor.setEditingShape(null)
		}
		const frameStep = 1 / fpsRef.current
		const base = pendingSeekRef.current ?? video.currentTime
		const nudge = delta > 0 ? 0.001 : -0.001
		const maxDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration
		const target = Math.max(0, Math.min(maxDur > 0 ? Math.max(maxDur - 0.002, 0) : base + delta * frameStep + nudge, base + delta * frameStep + nudge))
		flushSeek(video, target)
		persistVideoTime(editor, shape.id, target)
	}

	const stepFrameRef = useRef(stepFrame)
	stepFrameRef.current = stepFrame

	useEffect(() => {
		const id = shape.id
		videoSteppers.set(id, (delta) => stepFrameRef.current(delta))
		return () => {
			videoSteppers.delete(id)
			if (seekFallbackRef.current) window.clearTimeout(seekFallbackRef.current)
		}
	}, [shape.id])

	// ---- Review: in/out loop range, time-pinned notes, J/K/L shuttle (boardVideoReview.ts) ----
	const review = getReview(shape)
	const rangeRef = useRef(review)
	rangeRef.current = review
	const [composing, setComposing] = useState(false)
	const [draft, setDraft] = useState('')
	const [drawing, setDrawing] = useState(false)
	const [strokes, setStrokes] = useState<ReviewStroke[]>([])
	const noteTimeRef = useRef(0)

	const pauseHere = () => {
		const video = getVideoElement(editor, shape)
		if (!video) return 0
		if (!video.paused || shape.props.playing) {
			video.pause()
			video.playbackRate = 1
			editor.run(() => { editor.updateShape({ id: shape.id, type: 'video', props: { playing: false } }) }, { history: 'ignore' })
		}
		const t = video.currentTime || 0
		setCurrentTime(t)
		persistVideoTime(editor, shape.id, t)
		return t
	}
	const seekTo = (t: number) => {
		const video = getVideoElement(editor, shape)
		if (!video) return
		onMarkPlayed()
		pauseHere()
		flushSeek(video, t)
		persistVideoTime(editor, shape.id, t)
	}
	const reviewRef = useRef({ pauseHere, seekTo, onPlay, onMarkPlayed })
	reviewRef.current = { pauseHere, seekTo, onPlay, onMarkPlayed }

	useEffect(() => registerReviewPlayer(shape.id, {
		time: () => getVideoElement(editor, shape)?.currentTime ?? 0,
		fps: () => fpsRef.current,
		seek: (t) => reviewRef.current.seekTo(t),
		shuttle: (direction) => {
			const video = getVideoElement(editor, shape)
			if (!video) return
			reviewRef.current.onMarkPlayed()
			if (direction === 0) { reviewRef.current.pauseHere(); return }
			if (direction < 0) {
				// Browsers can't play backwards smoothly, so J steps back one second per press.
				const t = reviewRef.current.pauseHere()
				reviewRef.current.seekTo(Math.max(0, t - 1))
				return
			}
			// L plays; pressing it again while playing speeds up 1× → 2× → 4×.
			if (!video.paused) video.playbackRate = video.playbackRate >= 4 ? 1 : video.playbackRate * 2
			else { video.playbackRate = 1; reviewRef.current.onPlay() }
		},
		compose: () => {
			reviewRef.current.onMarkPlayed()
			noteTimeRef.current = reviewRef.current.pauseHere()
			setDraft('')
			setDrawing(false)
			setStrokes([])
			setComposing(true)
		},
	}), [editor, shape])

	// While playing with a range set, loop between in and out (an open end runs to the clip's end).
	useEffect(() => {
		if (!playing) return
		let raf = 0
		const video = getVideoElement(editor, shape)
		const { in: start, out: end } = rangeRef.current
		if (video && start !== null && (video.currentTime < start || (end !== null && video.currentTime >= end))) video.currentTime = start
		const tick = () => {
			const el = getVideoElement(editor, shape)
			const { in: a, out: b } = rangeRef.current
			if (el && !scrubbingRef.current && b !== null && el.currentTime >= b) el.currentTime = a ?? 0
			raf = requestAnimationFrame(tick)
		}
		raf = requestAnimationFrame(tick)
		return () => cancelAnimationFrame(raf)
	}, [editor, shape, playing])

	useEffect(() => {
		const container = editor.getContainer()
		// The video may mount after its overlay while the original resolves.
		const sync = (event?: Event) => {
			const video = getVideoElement(editor, shape)
			if (!video || (event && event.target !== video)) return
			video.controls = false
			video.loop = loop
			setVolume(video.volume)
			if (!scrubbingRef.current && !seekingRef.current && !(event?.type === 'timeupdate' && vfcActiveRef.current)) {
				const liveTime = video.currentTime || 0
				const saved = getSavedVideoTime(shape)
				// Don't overwrite the saved timestamp with 0 before BoardVideo's initial restore seek lands.
				if (playing || liveTime > 0.01 || saved <= 0.01) {
					setCurrentTime(liveTime)
				}
			}
			setDuration(Number.isFinite(video.duration) ? video.duration : 0)
			setMuted(video.muted)
		}
		const onSeeked = (event: Event) => {
			const video = getVideoElement(editor, shape)
			if (!video || event.target !== video) return
			if (seekFallbackRef.current) {
				window.clearTimeout(seekFallbackRef.current)
				seekFallbackRef.current = null
			}
			seekingRef.current = false
			const next = pendingSeekRef.current
			pendingSeekRef.current = null
			if (next !== null) {
				flushSeek(video, next)
			} else if (!scrubbingRef.current) {
				const settled = video.currentTime || 0
				setCurrentTime(settled)
				if (!playing) persistVideoTime(editor, shape.id, settled)
			}
		}
		sync()
		const events = ['timeupdate', 'loadedmetadata', 'durationchange', 'volumechange']
		for (const name of events) container.addEventListener(name, sync, true)
		container.addEventListener('seeked', onSeeked, true)
		return () => {
			for (const name of events) container.removeEventListener(name, sync, true)
			container.removeEventListener('seeked', onSeeked, true)
		}
	}, [editor, shape, loop, playing])

	// Frame-accurate timeline sync and automatic FPS detection while playing.
	useEffect(() => {
		if (!playing) return
		let active = true
		let rafId = 0
		let vfcId = 0
		let lastMediaTime: number | null = null
		const deltas: number[] = []
		type VfcVideo = HTMLVideoElement & {
			requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number
			cancelVideoFrameCallback?: (handle: number) => void
		}
		const video = getVideoElement(editor, shape) as VfcVideo | null

		if (video && typeof video.requestVideoFrameCallback === 'function') {
			vfcActiveRef.current = true
			const onFrame = (_now: number, meta: { mediaTime: number }) => {
				if (!active) return
				if (!scrubbingRef.current && !seekingRef.current) {
					setCurrentTime(meta.mediaTime)
				}
				if (lastMediaTime !== null) {
					const dt = meta.mediaTime - lastMediaTime
					if (dt >= 0.008 && dt <= 0.12) {
						deltas.push(dt)
						if (deltas.length >= 6) {
							const sorted = [...deltas].sort((a, b) => a - b)
							const median = sorted[Math.floor(sorted.length / 2)]
							if (median > 0) fpsRef.current = snapDetectedFps(1 / median)
							if (deltas.length > 24) deltas.shift()
						}
					}
				}
				lastMediaTime = meta.mediaTime
				vfcId = video.requestVideoFrameCallback!(onFrame)
			}
			vfcId = video.requestVideoFrameCallback(onFrame)
			return () => {
				active = false
				vfcActiveRef.current = false
				video.cancelVideoFrameCallback?.(vfcId)
			}
		}

		const tick = () => {
			if (!active) return
			const el = getVideoElement(editor, shape)
			if (el && !scrubbingRef.current && !seekingRef.current) {
				setCurrentTime(el.currentTime || 0)
			}
			rafId = requestAnimationFrame(tick)
		}
		rafId = requestAnimationFrame(tick)
		return () => {
			active = false
			cancelAnimationFrame(rafId)
		}
	}, [editor, shape, playing])

	const togglePlay = () => {
		onManualToggle()
		const video = getVideoElement(editor, shape)
		if (playing) {
			video?.pause()
			const pauseTime = video && Number.isFinite(video.currentTime) ? video.currentTime : currentTime
			setCurrentTime(pauseTime)
			persistVideoTime(editor, shape.id, pauseTime)
			editor.run(() => {
				editor.updateShape({ id: shape.id, type: 'video', props: { playing: false } })
			}, { history: 'ignore' })
			if (isEditing) editor.setEditingShape(null)
		} else {
			onPlay()
		}
	}

	const beginScrub = (event: React.PointerEvent<HTMLInputElement>) => {
		const inputEl = event.currentTarget
		scrubbingRef.current = true
		const video = getVideoElement(editor, shape)
		resumeAfterScrubRef.current = Boolean(playing && video && !video.paused)
		if (video && !video.paused) video.pause()
		const finish = () => {
			scrubbingRef.current = false
			inputEl.blur()
			const el = getVideoElement(editor, shape)
			const finalTime = pendingSeekRef.current ?? (el && Number.isFinite(el.currentTime) ? el.currentTime : currentTime)
			persistVideoTime(editor, shape.id, finalTime)
			if (resumeAfterScrubRef.current && el) {
				void el.play().catch(() => undefined)
			}
			resumeAfterScrubRef.current = false
			window.removeEventListener('pointerup', finish)
			window.removeEventListener('pointercancel', finish)
		}
		window.addEventListener('pointerup', finish)
		window.addEventListener('pointercancel', finish)
	}

	const seek = (nextTime: number) => {
		const video = getVideoElement(editor, shape)
		if (video) flushSeek(video, nextTime)
	}

	const toggleMute = () => {
		const video = getVideoElement(editor, shape)
		if (video) {
			video.muted = !video.muted
			setMuted(video.muted)
		}
	}

	const canShowScrub = bounds.width >= 150
	const reviewing = useValue('video review controls', () => {
		const target = reviewingVideoAtom.get()
		return target?.editor === editor && target.id === shape.id && !editor.getIsReadonly()
	}, [editor, shape.id])
	const showScrub = canShowScrub && (hasPlayed || reviewing)
	const barVisible = showScrub && (reviewing || isHovered || barInteracting)
	const suppressCenterPlay = isMultiSelected || (!playing && barVisible && (barHovered || barInteracting))

	useEffect(() => {
		if (!barVisible) setBarHovered(false)
	}, [barVisible])

	const pct = (t: number) => `${duration > 0 ? Math.min(100, Math.max(0, (t / duration) * 100)) : 0}%`
	const frameTolerance = Math.max(1 / fpsRef.current, 0.05)
	const [chosenMark, setChosenMark] = useState<string>()
	const nearby = !playing && !composing ? review.notes.filter(n => Math.abs(n.t - currentTime) <= frameTolerance) : []
	const noteHere = nearby.find(n => n.id === chosenMark) ?? nearby[0]
	const jumpToMark = (note: typeof review.notes[number]) => {
		setChosenMark(note.id)
		seekTo(note.t)
	}
	const selected = useValue('video selected', () => editor.getOnlySelectedShapeId() === shape.id, [editor, shape.id])
	const saveDraft = () => {
		addNote(editor, shape, noteTimeRef.current, draft, strokes)
		setComposing(false)
		setDraft('')
		setDrawing(false)
		setStrokes([])
		editor.focus()
	}

	return (
		<div className={`board-video-overlay ${barVisible ? 'is-bar-visible' : ''}`} style={overlayStyle(bounds)}>
			{showMediaLabels && <span className="board-video-badge">Video</span>}
			{composing && (drawing || strokes.length > 0) && (
				<BoardReviewDrawing
					strokes={strokes}
					showToolbar={drawing}
					onDraw={drawing && strokes.length < 50 ? stroke => setStrokes(current => [...current, stroke]) : undefined}
					onErase={drawing ? idx => setStrokes(current => current.filter((_, i) => i !== idx)) : undefined}
					onUndo={drawing ? () => setStrokes(current => current.slice(0, -1)) : undefined}
				/>
			)}
			{noteHere?.strokes?.length ? <BoardReviewDrawing strokes={noteHere.strokes} /> : null}
			{composing && (
				<form className="board-video-note is-composing" onPointerDown={e => e.stopPropagation()}
					onSubmit={e => { e.preventDefault(); saveDraft() }}>
					<span className="board-video-note-tc">{formatTimecode(noteTimeRef.current, fpsRef.current)}</span>
					<input autoFocus value={draft} placeholder="Note on this frame…" aria-label="Note on this frame"
						onChange={e => setDraft(e.target.value)}
						onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { setComposing(false); editor.focus() } }} />
					<button type="button" aria-label="Draw on this frame" aria-pressed={drawing} onClick={() => setDrawing(current => !current)}><MakeIcon name="pen" size={14} /></button>
					{strokes.length > 0 && <button type="button" aria-label="Undo last stroke" onClick={() => setStrokes(current => current.slice(0, -1))}><Undo2 size={13} /></button>}
					<button type="submit" disabled={!draft.trim() && !strokes.length} aria-label="Save note" title="Save note (Enter)"><Check size={13} /></button>
				</form>
			)}
			{!playing && !composing && review.notes.length > 0 && (selected || reviewing || noteHere) && (
				(bounds.width < 380 || bounds.height < 240) ? (
					<button
						type="button"
						className="board-video-notes-pill"
						title="Open video review notes"
						onPointerDown={e => e.stopPropagation()}
						onClick={e => {
							e.stopPropagation()
							reviewingVideoAtom.set({ editor, id: shape.id })
						}}
					>
						<span className="board-video-note-n">{review.notes.length}</span>
						<span>{review.notes.length === 1 ? 'note' : 'notes'}</span>
					</button>
				) : (
					<div className="board-video-note board-video-marks" role="list" aria-label="Video marks"
						onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
						{review.notes.map((note, index) => (selected || reviewing || noteHere?.id === note.id) && (
							<div key={note.id} className="board-video-mark" role="listitem" aria-current={noteHere?.id === note.id}
								data-done={note.done || undefined}>
								<button type="button" className="board-video-jump" onClick={() => jumpToMark(note)} title={note.text || 'Drawing'}>
									<span className="board-video-note-n">{index + 1}</span>
									<span className="board-video-note-text">{note.text || 'Drawing'}</span>
									<span className="board-video-note-tc">{formatTimecode(note.t, fpsRef.current)}</span>
								</button>
								<button type="button" aria-label={note.done ? 'Reopen note' : 'Resolve note'} title={note.done ? 'Reopen' : 'Resolve'}
									onClick={() => toggleNoteDone(editor, shape, note.id)}><Check size={12} /></button>
								<button type="button" aria-label="Delete note" title="Delete note" onClick={() => deleteNote(editor, shape, note.id)}><Trash2 size={12} /></button>
							</div>
						))}
					</div>
				)
			)}
			{!playing && (
				<button
					className={`board-video-play ${suppressCenterPlay ? 'is-suppressed' : ''}`}
					type="button"
					aria-hidden={suppressCenterPlay}
					tabIndex={suppressCenterPlay ? -1 : undefined}
					aria-label="Play video"
					title="Play video"
					onPointerDown={(event) => event.stopPropagation()}
					onClick={(event) => {
						event.stopPropagation()
						onMarkHovered()
						onMarkPlayed()
						onPlay()
					}}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>
				</button>
			)}
			{playing && !canShowScrub && (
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
				<div
					className={`board-media-scrubbar ${barVisible ? '' : 'is-hidden'}`}
					aria-hidden={!barVisible}
					onPointerEnter={() => setBarHovered(true)}
					onPointerLeave={() => setBarHovered(false)}
					onPointerDown={(e) => { e.stopPropagation(); beginBarInteraction() }}
					onClick={(e) => e.stopPropagation()}
				>
					<button
						type="button"
						className={playing ? 'is-active' : ''}
						aria-label={playing ? 'Pause video' : 'Play video'}
						title={playing ? 'Pause video' : 'Play video'}
						onClick={(event) => { event.currentTarget.blur(); onMarkHovered(); togglePlay() }}
					>
						{playing ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
					</button>
					{reviewing && (
						<>
							<button type="button" aria-label="Set in point" title="Set in point (I)"
								onClick={() => setRangePoint(editor, shape, 'in', pauseHere())}>In</button>
							<button type="button" aria-label="Set out point" title="Set out point (O)"
								onClick={() => setRangePoint(editor, shape, 'out', pauseHere())}>Out</button>
						</>
					)}
					<div className="board-media-track"
						onPointerMove={event => {
							if (event.pointerType !== 'mouse' || event.buttons || !duration || playing) return
							const bounds = event.currentTarget.getBoundingClientRect()
							setPreviewPosition(Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)))
						}}
						onPointerLeave={() => setPreviewPosition(null)}>
						{previewPosition !== null && previewFrames.length > 0 && !barInteracting && !playing &&
							<div className="board-media-peek" style={{ left: `${previewPosition * 100}%` }} aria-hidden="true">
								<img src={previewFrames[Math.min(previewFrames.length - 1, Math.floor(previewPosition * previewFrames.length))]} alt="" />
								<span>{formatTimecode(previewPosition * duration, fpsRef.current)}</span>
							</div>}
						{(review.in !== null || review.out !== null) && duration > 0 && (
							<span className="board-media-range" style={{ left: pct(review.in ?? 0), right: `calc(100% - ${pct(review.out ?? duration)})` }} />
						)}
						<input
							type="range"
							min={0}
							max={Math.max(duration, 0.1)}
							step="any"
							value={Math.min(currentTime, Math.max(duration, 0.1))}
							aria-label="Scrub video frame by frame"
							onPointerDown={beginScrub}
							onChange={(e) => seek(Number(e.target.value))}
						/>
						{duration > 0 && review.notes.map((note, i) => (
							<button key={note.id} type="button" className="board-media-marker" data-done={note.done ? 'true' : undefined}
							style={{ left: pct(note.t) }} aria-label={`Note ${i + 1}: ${note.text || 'Drawing'}`} title={`${i + 1} · ${note.text || 'Drawing'}`}
								onClick={(e) => { e.currentTarget.blur(); jumpToMark(note) }} />
						))}
					</div>
					<span className="board-media-time is-video" title={`Frame ${Math.round(currentTime * fpsRef.current) + 1} · ${fpsRef.current} fps · ${formatPreciseTime(currentTime)}`}>
						{formatTimecode(currentTime, fpsRef.current)}/{formatTime(duration)}
					</span>
					{(review.in !== null || review.out !== null) && (
						<button type="button" className="is-active board-media-range-chip" aria-label="Clear loop range" title="Loop range · Shift+I clears"
							onClick={(e) => { e.currentTarget.blur(); clearRange(editor, shape) }}>
							<X size={12} />
						</button>
					)}
					<button type="button" aria-label="Add note on this frame" title="Note on this frame (M)"
						onClick={(e) => {
							e.currentTarget.blur()
							onMarkPlayed()
							noteTimeRef.current = pauseHere()
							setDraft('')
							setDrawing(false)
							setStrokes([])
							setComposing(true)
						}}>
						<MessageSquarePlus size={13} />
					</button>
					{bounds.width >= 420 && <input type="range" aria-label="Video volume" min={0} max={1} step={0.01}
						style={{ flex: '0 0 52px' }} value={muted ? 0 : volume}
						onPointerUp={(e) => e.currentTarget.blur()}
						onChange={event => {
							const video = getVideoElement(editor, shape)
							if (video) {
								video.volume = Number(event.target.value)
								video.muted = video.volume === 0
							}
						}} />}
					<button type="button" aria-label={muted ? 'Unmute video' : 'Mute video'} title={muted ? 'Unmute' : 'Mute'} onClick={(e) => { e.currentTarget.blur(); toggleMute() }}>
						{muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
					</button>
					<button type="button" className={loop ? 'is-active' : ''} aria-label="Toggle loop" title={loop ? 'Loop on' : 'Loop off'} onClick={(e) => { e.currentTarget.blur(); setLoop((l) => !l) }}>
						<Repeat size={13} />
					</button>
					<button
						type="button"
						aria-label="Grab still frame"
						title="Grab a still frame onto canvas"
						onClick={(e) => {
							e.currentTarget.blur()
							const video = getVideoElement(editor, shape)
							if (video) void grabVideoStillToCanvas(editor, shape, video, fpsRef.current)
						}}
					>
						<Camera size={13} />
					</button>
					<button type="button" aria-label="Open in Focus view" title="Focus view" onClick={(e) => { e.currentTarget.blur(); openInFocusView(shape.id) }}>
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
	const smartAuto = useValue('board smart autoplay', () => smartAutoplayAtom.get(), [])
	const showMediaLabels = useValue('board media labels', () => mediaLabelsAtom.get(), [])
	const croppingVideoId = useValue('board cropping video id', () => croppingVideoIdAtom.get(), [])
	const multiSelectedIds = useValue(
		'board media multi selection',
		() => {
			const ids = editor.getSelectedShapeIds()
			return ids.length > 1 ? new Set<string>(ids) : null
		},
		[editor],
	)
	const media = useValue('board media', () => editor.getCurrentPageShapes().filter((shape): shape is TLImageShape | TLVideoShape => {
		if (shape.type === 'video') return true
		return shape.type === 'image' && !!isAnimatedImage(editor, shape)
	}), [editor])
	const editingShapeId = useValue('editing media', () => editor.getEditingShapeId(), [editor])
	const camera = useValue('media overlay camera', () => editor.getCamera(), [editor])
	void camera
	const [playedIds, setPlayedIds] = useState<Set<string>>(() => new Set())
	const [hoveredId, setHoveredId] = useState<string | null>(null)
	const hoveredIdRef = useRef<string | null>(null)
	hoveredIdRef.current = hoveredId
	const boundsMapRef = useRef(new Map<string, MediaBounds>())

	const markPlayed = (id: string) => {
		setPlayedIds((prev) => {
			if (prev.has(id)) return prev
			const next = new Set(prev)
			next.add(id)
			return next
		})
	}

	useEffect(() => {
		const playingIds = media.filter((s) => s.props.playing).map((s) => s.id)
		if (!playingIds.length) return
		setPlayedIds((prev) => {
			let changed = false
			for (const id of playingIds) {
				if (!prev.has(id)) { changed = true; break }
			}
			if (!changed) return prev
			const next = new Set(prev)
			for (const id of playingIds) next.add(id)
			return next
		})
	}, [media])

	useEffect(() => {
		if (playedIds.size === 0) {
			setHoveredId(null)
			return
		}
		const container = editor.getContainer()
		const onMove = (event: PointerEvent) => {
			const rect = container.getBoundingClientRect()
			const pt = { x: event.clientX - rect.left, y: event.clientY - rect.top }
			const currentHovered = hoveredIdRef.current
			let nextHovered: string | null = null
			// Check the currently hovered item first so its extended scrub bar zone stays sticky while moving over it.
			if (currentHovered && playedIds.has(currentHovered)) {
				const b = boundsMapRef.current.get(currentHovered)
				if (b && isPointerOverMedia(pt, b, true)) nextHovered = currentHovered
			}
			if (!nextHovered) {
				for (const id of playedIds) {
					const b = boundsMapRef.current.get(id)
					if (b && isPointerOverMedia(pt, b, false)) {
						nextHovered = id
						break
					}
				}
			}
			setHoveredId((prev) => (prev === nextHovered ? prev : nextHovered))
		}
		const onLeave = () => setHoveredId(null)
		window.addEventListener('pointermove', onMove, { passive: true })
		container.addEventListener('pointerleave', onLeave)
		window.addEventListener('blur', onLeave)
		return () => {
			window.removeEventListener('pointermove', onMove)
			container.removeEventListener('pointerleave', onLeave)
			window.removeEventListener('blur', onLeave)
		}
	}, [editor, playedIds])

	// Durable invariant: GIF and MP4 arrive paused on open/refresh (preserving their saved paused frames).
	useLayoutEffect(() => {
		const changes = media.flatMap((shape) => {
			if (initializedMedia.current.has(shape.id)) return []
			initializedMedia.current.add(shape.id)
			return [{ id: shape.id, type: shape.type, props: shape.type === 'video' ? { playing: false, autoplay: false } : { playing: false } }]
		})
		if (changes.length) {
			editor.run(() => {
				editor.updateShapes(changes as never)
			}, { history: 'ignore' })
		}
	}, [editor, media])

	// Persist current video positions if the user refreshes or leaves the tab mid-playback.
	useEffect(() => {
		const flushAllVideos = () => {
			for (const shape of media) {
				if (shape.type !== 'video') continue
				const video = getVideoElement(editor, shape)
				if (video && video.readyState >= 1 && (shape.props.playing || video.currentTime > 0.01)) {
					persistVideoTime(editor, shape.id, video.currentTime)
				}
			}
		}
		const onVis = () => {
			if (document.visibilityState === 'hidden') flushAllVideos()
		}
		document.addEventListener('visibilitychange', onVis)
		window.addEventListener('pagehide', flushAllVideos)
		return () => {
			document.removeEventListener('visibilitychange', onVis)
			window.removeEventListener('pagehide', flushAllVideos)
		}
	}, [editor, media])

	const wasSmartAutoRef = useRef(false)
	const manualPausedIdsRef = useRef(new Set<string>())
	const mediaRef = useRef(media)
	mediaRef.current = media

	const cameraKey = `${Math.round(camera.x / 8)},${Math.round(camera.y / 8)},${Math.round(camera.z * 100)}`

	// Smart Autoplay (opt-in toggle): plays all visible videos & GIFs on screen (muted, up to 24
	// closest to center to stay smooth when zoomed far out), pauses offscreen items, and pauses
	// everything cleanly (preserving paused frames) when toggled OFF.
	useEffect(() => {
		const turnedOff = wasSmartAutoRef.current && !smartAuto
		const turnedOn = !wasSmartAutoRef.current && smartAuto
		wasSmartAutoRef.current = smartAuto

		if (turnedOff) {
			manualPausedIdsRef.current.clear()
			pauseAllBoardMedia(editor)
			return
		}

		if (!smartAuto) return

		const runAutoplay = () => {
			const currentMedia = mediaRef.current
			if (!currentMedia.length) return
			const vp = editor.getViewportPageBounds()
			const center = vp.center
			const zoom = editor.getZoomLevel()

			const visible: Array<{ id: TLShapeId; dist: number }> = []
			const visibleSet = new Set<TLShapeId>()
			for (const shape of currentMedia) {
				const b = editor.getShapePageBounds(shape)
				if (!b || !vp.collides(b)) {
					// Once a manually paused item scrolls offscreen, allow it to autoplay again when panned back.
					manualPausedIdsRef.current.delete(shape.id)
					continue
				}
				if (b.w * zoom < 40 || b.h * zoom < 28) continue
				visible.push({ id: shape.id, dist: Math.hypot(b.center.x - center.x, b.center.y - center.y) })
			}
			visible.sort((a, b) => a.dist - b.dist)
			for (const entry of visible.slice(0, 24)) visibleSet.add(entry.id)

			const updates: Array<Record<string, unknown>> = []
			for (const shape of currentMedia) {
				const shouldPlay = visibleSet.has(shape.id) && !manualPausedIdsRef.current.has(shape.id)
				if (shape.type === 'video') {
					const video = getVideoElement(editor, shape)
					if (shouldPlay) {
						if (video) {
							video.controls = false
							video.muted = true
							video.loop = true
							if (video.paused && video.readyState >= 1) {
								void video.play().catch(() => undefined)
							}
						}
						if (!shape.props.playing) {
							updates.push({ id: shape.id, type: 'video', props: { playing: true, autoplay: false } })
						}
					} else {
						if (video && !video.paused) {
							video.pause()
							if (video.readyState >= 1) persistVideoTime(editor, shape.id, video.currentTime)
						}
						if (shape.props.playing && shape.id !== editingShapeId) {
							updates.push({ id: shape.id, type: 'video', props: { playing: false } })
						}
					}
				} else if (shape.type === 'image') {
					if (shouldPlay !== shape.props.playing) {
						updates.push({ id: shape.id, type: 'image', props: { playing: shouldPlay } })
					}
				}
			}

			if (updates.length) {
				editor.run(() => { editor.updateShapes(updates as never) }, { history: 'ignore' })
			}
		}

		if (turnedOn) {
			manualPausedIdsRef.current.clear()
			runAutoplay()
			return
		}
		const timer = window.setTimeout(runAutoplay, 110)
		return () => window.clearTimeout(timer)
	}, [editor, smartAuto, cameraKey, media.length, editingShapeId])

	const playVideo = (shape: TLVideoShape) => {
		manualPausedIdsRef.current.delete(shape.id)
		const video = getVideoElement(editor, shape)
		if (video) {
			video.controls = false
			void video.play().catch(() => undefined)
		}
		editor.run(() => {
			editor.updateShape({ id: shape.id, type: 'video', props: { playing: true, autoplay: false } })
		}, { history: 'ignore' })
		editor.select(shape.id)
	}

	const visibleEntries: Array<{ shape: TLImageShape | TLVideoShape; bounds: MediaBounds }> = []
	boundsMapRef.current.clear()
	for (const shape of media) {
		const bounds = getBounds(editor, shape)
		if (!bounds) continue
		boundsMapRef.current.set(shape.id, bounds)
		visibleEntries.push({ shape, bounds })
	}

	return (
		<div className="board-media-overlays" aria-label="Media controls">
			{visibleEntries.map(({ shape, bounds }) => {
				if (shape.type === 'image') {
					return (
						<GifControl
							key={shape.id}
							editor={editor}
							shape={shape}
							bounds={bounds}
							hasPlayed={playedIds.has(shape.id)}
							isHovered={hoveredId === shape.id}
							isMultiSelected={Boolean(multiSelectedIds?.has(shape.id))}
							showMediaLabels={showMediaLabels}
							onMarkPlayed={() => markPlayed(shape.id)}
							onMarkHovered={() => setHoveredId(shape.id)}
							onManualToggle={() => {
								if (shape.props.playing) manualPausedIdsRef.current.add(shape.id)
								else manualPausedIdsRef.current.delete(shape.id)
							}}
						/>
					)
				}
				if (shape.type === 'video' && shape.id === croppingVideoId) return null
				return (
					<VideoControl
						key={shape.id}
						editor={editor}
						shape={shape}
						bounds={bounds}
						isEditing={shape.id === editingShapeId}
						hasPlayed={playedIds.has(shape.id)}
						isHovered={hoveredId === shape.id}
						isMultiSelected={Boolean(multiSelectedIds?.has(shape.id))}
						showMediaLabels={showMediaLabels}
						onMarkPlayed={() => markPlayed(shape.id)}
						onMarkHovered={() => setHoveredId(shape.id)}
						onManualToggle={() => {
							if (shape.props.playing) manualPausedIdsRef.current.add(shape.id)
							else manualPausedIdsRef.current.delete(shape.id)
						}}
						onPlay={() => playVideo(shape)}
					/>
				)
			})}
		</div>
	)
}
