import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { useValue, type Editor, type TLVideoShape } from 'tldraw'
import { BoardReviewDrawing } from './BoardReviewDrawing'
import { Dialog, DialogContent, DialogTitle } from './components/ui/dialog'
import { getShapeSearchLabel } from './boardDelight'
import { sanitizeDownloadFileName, stripFileExtension } from './boardNaming'
import { getSavedVideoTime, persistVideoTime, reviewingVideoAtom } from './boardMediaState'
import { grabVideoStillToCanvas } from './boardPowerTools'
import {
	addNote, clearRange, deleteNote, formatShortTimecode, formatSmpte, frameAt, getReview, setRange, setRangePoint, toggleNoteDone, updateNoteStrokes, updateNoteText,
	type ReviewNote, type ReviewStroke,
} from './boardVideoReview'
import { openMediaReview } from './BoardCompare'
import { useReviewFocus, useReviewStageTheme, ReviewDimToggle, ReviewIcon, ReviewKeys, ReviewRuler, ReviewSeg } from './BoardReviewChrome'
import { useFrameAccurateVideo } from './useFrameAccurateVideo'

/** Evenly spaced frames of a video, for timelines and scrub previews. */
export function useFilmstrip(url: string | null, duration: number, count = 12) {
	const [frames, setFrames] = useState<{ key: string; images: string[] }>()
	const key = `${url}|${count}`
	useEffect(() => {
		if (!url || duration <= 0) return
		const source = document.createElement('video')
		source.preload = 'auto'
		source.muted = true
		source.src = url
		const canvas = document.createElement('canvas')
		canvas.width = 144
		canvas.height = 82
		const context = canvas.getContext('2d')
		if (!context) return
		let index = 0
		const images: string[] = []
		const next = () => { source.currentTime = Math.min(duration * (index + 0.5) / count, duration - 0.001) }
		const capture = () => {
			try {
				context.drawImage(source, 0, 0, canvas.width, canvas.height)
				images.push(canvas.toDataURL('image/jpeg', 0.65))
			} catch { return }
			if (++index < count) next()
			else setFrames({ key: `${url}|${count}`, images })
		}
		source.addEventListener('loadeddata', next, { once: true })
		source.addEventListener('seeked', capture)
		return () => {
			source.removeEventListener('loadeddata', next)
			source.removeEventListener('seeked', capture)
			source.removeAttribute('src')
			source.load()
		}
	}, [url, duration, count])
	return frames?.key === key ? frames.images : []
}

/** Frame rate measured from presented frames while playing (requestVideoFrameCallback); 30 until known. */
export function useMeasuredFps(video: RefObject<HTMLVideoElement | null>, playing: boolean) {
	const [fps, setFps] = useState(30)
	useEffect(() => {
		const clip = video.current
		if (!clip || !playing || !clip.requestVideoFrameCallback) return
		let request = 0
		let previous = 0
		let previousFrame = 0
		const samples: number[] = []
		const tick: VideoFrameRequestCallback = (_now, frame) => {
			const delta = frame.mediaTime - previous
			const count = frame.presentedFrames - previousFrame
			if (previous && delta > 0 && delta < 0.2 && count > 0) {
				samples.push(delta / count)
				if (samples.length > 9) samples.shift()
				const sorted = [...samples].sort((a, b) => a - b)
				const measured = 1 / sorted[Math.floor(sorted.length / 2)]
				if (samples.length >= 5 && measured >= 10 && measured <= 120) setFps(Math.round(measured))
			}
			previous = frame.mediaTime
			previousFrame = frame.presentedFrames
			request = clip.requestVideoFrameCallback(tick)
		}
		request = clip.requestVideoFrameCallback(tick)
		return () => clip.cancelVideoFrameCallback(request)
	}, [video, playing])
	return fps
}

/** One small still per requested time (note thumbnails), captured off-screen in order. */
function useFrameThumbs(url: string | null, times: number[]) {
	const [thumbs, setThumbs] = useState<Record<string, string>>({})
	const wanted = times.map(t => t.toFixed(2)).filter((t, i, all) => all.indexOf(t) === i && !thumbs[t]).join(' ')
	useEffect(() => {
		if (!url || !wanted) return
		const queue = wanted.split(' ')
		const source = document.createElement('video')
		source.preload = 'auto'
		source.muted = true
		source.src = url
		const canvas = document.createElement('canvas')
		canvas.width = 128
		canvas.height = 72
		const context = canvas.getContext('2d')
		if (!context) return
		let current = ''
		const next = () => {
			current = queue.shift() ?? ''
			if (current) source.currentTime = Math.min(Number(current), Math.max(0, (source.duration || 0) - 0.001))
		}
		const capture = () => {
			try {
				const scale = Math.max(canvas.width / source.videoWidth, canvas.height / source.videoHeight)
				const w = source.videoWidth * scale
				const h = source.videoHeight * scale
				context.drawImage(source, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
				const image = canvas.toDataURL('image/jpeg', 0.7)
				const key = current
				setThumbs(values => ({ ...values, [key]: image }))
			} catch { return }
			next()
		}
		source.addEventListener('loadeddata', next, { once: true })
		source.addEventListener('seeked', capture)
		return () => {
			source.removeEventListener('loadeddata', next)
			source.removeEventListener('seeked', capture)
			source.removeAttribute('src')
			source.load()
		}
	}, [url, wanted])
	return thumbs
}

export function BoardVideoReviewWorkspace({ editor }: { editor: Editor }) {
	const target = useValue(reviewingVideoAtom)
	const shape = useValue('active video review workspace', () => target?.editor === editor ? editor.getShape(target.id) : undefined, [editor, target])
	return shape?.type === 'video' ? <VideoReview key={shape.id} editor={editor} shape={shape} /> : null
}

const speeds = [0.25, 0.5, 1, 2] as const
const speedLabel = (rate: number) => rate === 0.25 ? '¼×' : rate === 0.5 ? '½×' : `${rate}×`
const k = (...keys: string[]) => <>{keys.map((key, i) => <kbd key={i}>{key}</kbd>)}</>

/** Video review (Explo_04 sb-review): dark stage, transport, filmstrip timeline, notes, marks, drawing, In / Out loop. */
function VideoReview({ editor, shape }: { editor: Editor; shape: TLVideoShape }) {
	const reviewFocus = useReviewFocus(editor)
	const stageTheme = useReviewStageTheme()
	const video = useRef<HTMLVideoElement>(null)
	const scrubCanvas = useRef<HTMLCanvasElement>(null)
	const player = useRef<HTMLDivElement>(null)
	const timeline = useRef<HTMLDivElement>(null)
	const gifExport = useRef<AbortController | null>(null)
	const [exporting, setExporting] = useState(false)
	useEffect(() => () => gifExport.current?.abort(), [])
	const timeRef = useRef(getSavedVideoTime(shape))
	const assetId = shape.props.assetId
	const initialCanvasSnap = useMemo(() => {
		const el = document.querySelector(`[data-shape-id="${shape.id}"] video`) as HTMLVideoElement | null
		let poster: string | undefined
		if (el && el.readyState >= 2 && el.videoWidth && el.videoHeight) {
			try {
				const c = document.createElement('canvas')
				c.width = el.videoWidth
				c.height = el.videoHeight
				c.getContext('2d')?.drawImage(el, 0, 0, c.width, c.height)
				poster = c.toDataURL('image/jpeg', 0.85)
			} catch { /* cross-origin */ }
		}
		const assetSrc = assetId ? (editor.getAsset(assetId)?.props as { src?: string | null } | undefined)?.src : null
		const directSrc = el?.currentSrc || el?.src || (assetSrc && /^(blob:|data:|https?:|\/)/.test(assetSrc) ? assetSrc : null)
		return { poster, directSrc: directSrc || null, duration: el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0, size: el && el.videoWidth ? { w: el.videoWidth, h: el.videoHeight } : null }
	}, [editor, shape.id, assetId])
	const [url, setUrl] = useState<string | null>(initialCanvasSnap.directSrc)
	const [duration, setDuration] = useState(initialCanvasSnap.duration)
	const [size, setSize] = useState<{ w: number; h: number } | null>(initialCanvasSnap.size)
	const [time, setTime] = useState(timeRef.current)
	const [playing, setPlaying] = useState(false)
	const [unavailable, setUnavailable] = useState(false)
	const [onlyOpen, setOnlyOpen] = useState(false)
	const [draft, setDraft] = useState('')
	const [noteTime, setNoteTime] = useState<number | null>(null)
	const [drawing, setDrawing] = useState(false)
	const [strokes, setStrokes] = useState<ReviewStroke[]>([])
	const [status, setStatus] = useState('')
	const [loop, setLoop] = useState(true)
	const [rate, setRate] = useState(1)
	const [display, setDisplay] = useState<'TC' | 'Frames'>('TC')
	const [muted, setMuted] = useState(false)
	const [volume, setVolume] = useState(1)
	const [activeId, setActiveId] = useState<string | null>(null)
	const [dragRange, setDragRange] = useState<{ in: number; out: number } | null>(null)
	const [hoverTime, setHoverTime] = useState<number | null>(null)
	const [hoverNoteId, setHoverNoteId] = useState<string | null>(null)
	const [hud, setHud] = useState<{ label: string; n: number } | null>(null)
	const [editingId, setEditingId] = useState<string | null>(null)
	const [editDraft, setEditDraft] = useState('')
	const flashHud = (label: string) => setHud({ label, n: Date.now() })
	useEffect(() => {
		if (!hud) return
		const timer = window.setTimeout(() => setHud(null), 650)
		return () => window.clearTimeout(timer)
	}, [hud])
	const fps = useMeasuredFps(video, playing)
	const fpsRef = useRef(fps)
	fpsRef.current = fps
	const review = getReview(shape)
	const readOnly = editor.getIsReadonly() || editor.isShapeOrAncestorLocked(shape)
	const rangeIn = dragRange ? dragRange.in : review.in
	const rangeOut = dragRange ? dragRange.out : review.out
	const hasRange = rangeIn !== null || rangeOut !== null
	const spanIn = rangeIn ?? 0
	const spanOut = rangeOut ?? duration
	const within = (note: ReviewNote, t: number) => t >= note.t - 0.5 / fps && t <= (note.out ?? note.t) + 0.5 / fps
	const currentNote = noteTime === null
		? review.notes.find(note => note.id === activeId && within(note, time)) ?? (!playing ? review.notes.find(note => within(note, time)) : undefined)
		: undefined
	const filmstrip = useFilmstrip(url, duration, 18)
	const thumbs = useFrameThumbs(url, useMemo(() => review.notes.map(note => note.t), [review.notes]))
	const name = getShapeSearchLabel(editor, shape)
	const others = useValue('board other takes', () => editor.getCurrentPageShapes()
		.filter((other): other is TLVideoShape => other.type === 'video' && other.id !== shape.id), [editor, shape.id])

	useEffect(() => {
		let active = true
		if (assetId) {
			void editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: true }).then(source => {
				if (active) { setUrl(source); setUnavailable(!source) }
			}, () => { if (active) setUnavailable(true) })
		} else setUnavailable(true)
		return () => { active = false }
	}, [assetId, editor])
	useEffect(() => () => persistVideoTime(editor, shape.id, timeRef.current), [editor, shape.id])
	useEffect(() => { if (video.current) { video.current.playbackRate = rate; video.current.muted = muted; video.current.volume = volume } }, [rate, muted, volume, url])

	const { seek, stepFrames } = useFrameAccurateVideo({
		videoRef: video,
		canvasRef: scrubCanvas,
		url,
		duration,
		fps,
		playing,
		loop,
		rangeIn: review.in,
		rangeOut: review.out,
		onTime: (t) => {
			timeRef.current = t
			setTime(t)
		},
	})
	const togglePlay = () => {
		const clip = video.current
		if (!clip) return
		if (clip.paused) {
			if (loop && ((review.in !== null && clip.currentTime < review.in) || (review.out !== null && clip.currentTime >= review.out))) seek(review.in ?? 0)
			void clip.play().catch(() => setStatus('Could not play this video.'))
		} else clip.pause()
	}
	const step = (frames: number) => stepFrames(frames, timeRef.current)
	const beginNote = (draw = false) => {
		if (readOnly || !duration) return
		video.current?.pause()
		if (noteTime === null) setNoteTime(timeRef.current)
		if (draw) setDrawing(true)
	}
	const cancelNote = () => { setNoteTime(null); setDrawing(false); setDraft(''); setStrokes([]) }
	const close = () => { video.current?.pause(); reviewingVideoAtom.set(null) }
	const pct = (value: number) => duration ? Math.min(100, Math.max(0, 100 * value / duration)) : 0
	const notes = onlyOpen ? review.notes.filter(note => !note.done) : review.notes
	const openCount = review.notes.filter(note => !note.done).length
	const jumpNote = (direction: -1 | 1) => {
		if (!notes.length) return
		const sorted = [...notes].sort((a, b) => a.t - b.t)
		const idx = activeId ? sorted.findIndex(n => n.id === activeId) : -1
		const next = idx >= 0
			? sorted[(idx + direction + sorted.length) % sorted.length]
			: direction > 0
				? sorted.find(n => n.t > timeRef.current + 0.05) ?? sorted[0]
				: [...sorted].reverse().find(n => n.t < timeRef.current - 0.05) ?? sorted[sorted.length - 1]
		video.current?.pause()
		setActiveId(next.id)
		seek(next.t)
	}
	const short = (t: number) => display === 'Frames' ? `F ${frameAt(t, fps)}` : formatShortTimecode(t, fps)
	const spanFrames = (from: number, to: number) => Math.max(0, Math.round((to - from) * fps))
	// A note written inside the In / Out range spans it.
	const composeSpan = noteTime !== null && review.in !== null && review.out !== null && noteTime >= review.in - 0.5 / fps && noteTime <= review.out
		? { from: review.in, to: review.out } : null
	const noteNumber = (note: ReviewNote) => review.notes.indexOf(note) + 1

	const exportClip = async (from: number | null, to: number | null) => {
		if (!url || from === null || to === null || to <= from || gifExport.current) return
		const controller = new AbortController()
		gifExport.current = controller
		setExporting(true)
		setStatus('Exporting GIF…')
		try {
			const { encodeVideoClip } = await import('./boardGifExport')
			const blob = await encodeVideoClip(url, from, to, controller.signal)
			if (controller.signal.aborted) return
			const downloadUrl = URL.createObjectURL(blob)
			const link = document.createElement('a')
			link.href = downloadUrl
			link.download = `${sanitizeDownloadFileName(stripFileExtension(name)) || 'Clip'}.gif`
			link.click()
			window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 60_000)
			setStatus('GIF ready')
		} catch {
			if (!controller.signal.aborted) setStatus('Could not export this clip as a GIF')
		} finally {
			gifExport.current = null
			if (!controller.signal.aborted) setExporting(false)
		}
	}
	const grabStill = async (at?: number) => {
		const clip = video.current
		if (!clip || readOnly) return
		clip.pause()
		if (at !== undefined && Math.abs(clip.currentTime - at) > 0.001) {
			await new Promise<void>(resolve => { clip.addEventListener('seeked', () => resolve(), { once: true }); seek(at) })
		}
		const ok = await grabVideoStillToCanvas(editor, shape, clip, fpsRef.current)
		setStatus(ok ? 'Still added to the board' : 'Could not capture frame')
	}
	const compareTakes = () => {
		if (!others.length) return
		const base = stripFileExtension(name).toLowerCase()
		const score = (other: TLVideoShape) => {
			const label = stripFileExtension(getShapeSearchLabel(editor, other)).toLowerCase()
			let i = 0
			while (i < label.length && label[i] === base[i]) i++
			return i
		}
		const partner = [...others].sort((a, b) => score(b) - score(a))[0]
		video.current?.pause()
		reviewingVideoAtom.set(null)
		openMediaReview(editor, { kind: 'compare', items: [shape, partner] })
	}
	const fromPointer = (clientX: number) => {
		const rect = timeline.current!.getBoundingClientRect()
		const raw = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * duration
		const rate = Math.round(fpsRef.current) || 30
		return Math.min(duration, Math.round(raw * rate) / rate)
	}
	const dragHandle = (which: 'in' | 'out') => (event: ReactPointerEvent<HTMLSpanElement>) => {
		if (readOnly || event.button !== 0) return
		event.stopPropagation()
		const el = event.currentTarget
		el.setPointerCapture(event.pointerId)
		const baseIn = spanIn
		const baseOut = spanOut
		let last = which === 'in' ? baseIn : baseOut
		const onMove = (move: PointerEvent) => {
			const t = fromPointer(move.clientX)
			last = which === 'in' ? Math.min(t, baseOut - 1 / fps) : Math.max(t, baseIn + 1 / fps)
			setDragRange(which === 'in' ? { in: last, out: baseOut } : { in: baseIn, out: last })
			seek(last)
		}
		const onUp = () => {
			el.removeEventListener('pointermove', onMove)
			el.removeEventListener('pointerup', onUp)
			el.removeEventListener('pointercancel', onUp)
			setDragRange(null)
			setRangePoint(editor, shape, which, Math.max(0, Math.min(duration, last)))
		}
		el.addEventListener('pointermove', onMove)
		el.addEventListener('pointerup', onUp)
		el.addEventListener('pointercancel', onUp)
	}
	const dragWholeRange = (event: ReactPointerEvent<HTMLSpanElement>) => {
		if (readOnly || event.button !== 0 || !duration) return
		event.stopPropagation()
		const el = event.currentTarget
		el.setPointerCapture(event.pointerId)
		const startX = event.clientX
		const rect = timeline.current!.getBoundingClientRect()
		const startIn = spanIn
		const startOut = spanOut
		const len = startOut - startIn
		let curIn = startIn
		let curOut = startOut
		const onMove = (move: PointerEvent) => {
			const dt = ((move.clientX - startX) / rect.width) * duration
			curIn = Math.max(0, Math.min(duration - len, startIn + dt))
			curOut = curIn + len
			setDragRange({ in: curIn, out: curOut })
			seek(dt >= 0 ? curOut : curIn)
		}
		const onUp = () => {
			el.removeEventListener('pointermove', onMove)
			el.removeEventListener('pointerup', onUp)
			el.removeEventListener('pointercancel', onUp)
			setDragRange(null)
			setRange(editor, shape, curIn, curOut)
		}
		el.addEventListener('pointermove', onMove)
		el.addEventListener('pointerup', onUp)
		el.addEventListener('pointercancel', onUp)
	}
	const drawingNumber = noteTime !== null ? review.notes.filter(note => note.t <= noteTime).length + 1 : 0
	const totalFrames = frameAt(duration, fps)

	return <Dialog open onOpenChange={open => { if (!open) close() }}>
		<DialogContent className="x4r x4r-review" data-theme={stageTheme.theme} aria-describedby={undefined} {...reviewFocus}
			onEscapeKeyDown={event => {
				if (editingId) { event.preventDefault(); setEditingId(null); return }
				if (noteTime !== null || drawing) { event.preventDefault(); cancelNote() }
			}}
			onKeyDown={event => {
				if (event.ctrlKey || event.metaKey || event.altKey || (event.target instanceof Element && event.target.closest('input:not([type="range"]), textarea'))) return
				const key = event.key.toLowerCase()
				if (key === ' ' && event.target instanceof Element && event.target.closest('button')) return
				if (![' ', 'arrowleft', 'arrowright', 'i', 'o', 'j', 'k', 'l', 'm', 'd', '[', ']'].includes(key)) return
				event.preventDefault()
				if (key === ' ') { togglePlay(); flashHud(video.current?.paused ? 'Pause' : 'Play') }
				if (key === 'arrowleft' || key === 'arrowright') step((key === 'arrowleft' ? -1 : 1) * (event.shiftKey ? Math.round(fpsRef.current) : 1))
				if (key === 'i' || key === 'o') {
					if (!readOnly && duration) {
						if (event.shiftKey) { clearRange(editor, shape); flashHud('Range cleared') }
						else { setRangePoint(editor, shape, key === 'i' ? 'in' : 'out', timeRef.current); flashHud(key === 'i' ? 'In point' : 'Out point') }
					}
				}
				if (event.shiftKey) return
				if (key === '[') { jumpNote(-1); return }
				if (key === ']') { jumpNote(1); return }
				if (key === 'j') { video.current?.pause(); seek(timeRef.current - 1); flashHud('−1 s') }
				if (key === 'k') { video.current?.pause(); flashHud('Pause') }
				if (key === 'l') {
					const clip = video.current
					if (clip?.paused) { setRate(1); togglePlay(); flashHud('Play 1×') }
					else if (clip) {
						const nextRate = rate >= 2 ? 1 : rate * 2
						setRate(nextRate)
						flashHud(`Play ${speedLabel(nextRate)}`)
					}
				}
				if (key === 'm') beginNote()
				if (key === 'd') { if (drawing) setDrawing(false); else beginNote(true) }
			}}>
			<div className="x4r-cap x4r-hdr-l">
				<button type="button" className="x4r-ib" aria-label="Close review" title="Close (Esc)" onClick={close}><ReviewIcon name="x" size={17} /></button>
				<DialogTitle className="x4r-label">{name}{(size || duration > 0) && <small className="x4r-mono">
					{[size && `${size.w} × ${size.h}`, `${fps} fps`, formatSmpte(duration, fps)].filter(Boolean).join(' · ')}</small>}</DialogTitle>
			</div>
			<div className="x4r-cap x4r-review-mode">
				<div className="x4r-seg" role="group" aria-label="Review mode">
					<button type="button" aria-pressed>Review</button>
					<button type="button" aria-pressed={false} disabled={!others.length} title={others.length ? 'Compare this video with another take' : 'Add another video to the page to compare takes'}
						onClick={compareTakes}>Compare takes</button>
				</div>
			</div>
			<div className="x4r-cap x4r-hdr-r">
				<button type="button" className="x4r-tb" disabled={readOnly || !duration} onClick={() => void grabStill()} title="Add this frame to the board"><ReviewIcon name="camera" size={15} />Grab still</button>
				<button type="button" className="x4r-tb" disabled={exporting || !url || !duration}
					title={hasRange ? 'Export the In – Out range as a GIF' : 'Export clip as a GIF (or set I / O to export a range)'}
					onClick={() => void exportClip(spanIn, spanOut)}><ReviewIcon name="download" size={15} />{exporting ? 'Exporting…' : hasRange ? 'Export GIF' : 'Export GIF'}</button>
				<span className="x4r-vsep" />
				<ReviewDimToggle isDark={stageTheme.isDark} onToggle={stageTheme.toggle} />
			</div>

			<section className="x4r-review-main" aria-label="Video and timeline">
				<div className="x4r-player" ref={player} onClick={event => { if (!drawing && event.target === event.currentTarget.querySelector('video')) togglePlay() }}>
					{url ? <video ref={video} src={url} poster={initialCanvasSnap.poster} playsInline preload="auto"
						onLoadedMetadata={event => {
							const clip = event.currentTarget
							if (clip.videoWidth) setSize({ w: clip.videoWidth, h: clip.videoHeight })
							if (Number.isFinite(clip.duration)) {
								setDuration(clip.duration)
								clip.currentTime = Math.min(clip.duration, timeRef.current)
							}
						}}
						onTimeUpdate={event => {
							const clip = event.currentTarget
							if (loop && !clip.paused && review.out !== null && clip.currentTime >= review.out) { seek(review.in ?? 0); return }
							timeRef.current = clip.currentTime
							setTime(clip.currentTime)
						}}
						onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
						onError={() => setStatus('This video could not be loaded.')}
						onEnded={() => { if (loop) { seek(review.in ?? 0); void video.current?.play().catch(() => {}) } }} />
						: <span className="x4r-media-status" role="status">{unavailable ? 'Original video unavailable' : 'Loading video…'}</span>}
					<canvas ref={scrubCanvas} className="x4r-scrub-canvas" aria-hidden="true" />
					{hud && <span key={hud.n} className="x4r-hud" role="status">{hud.label}</span>}
					{(drawing || strokes.length > 0) && (
						<BoardReviewDrawing
							strokes={strokes}
							showToolbar={drawing}
							onDraw={drawing ? stroke => setStrokes(values => values.length < 50 ? [...values, stroke] : values) : undefined}
							onErase={drawing ? idx => setStrokes(values => values.filter((_, i) => i !== idx)) : undefined}
							onUndo={drawing ? () => setStrokes(values => values.slice(0, -1)) : undefined}
							onMoveStroke={!readOnly ? (idx, next) => setStrokes(values => values.map((s, i) => i === idx ? next : s)) : undefined}
							onClickEmpty={togglePlay}
						/>
					)}
					{currentNote?.strokes?.length ? (
						<BoardReviewDrawing
							strokes={currentNote.strokes}
							onMoveStroke={!readOnly ? (idx, next) => updateNoteStrokes(editor, shape, currentNote.id, (currentNote.strokes ?? []).map((s, i) => i === idx ? next : s)) : undefined}
							onClickEmpty={togglePlay}
						/>
					) : null}
					{drawing ? <span className="x4r-drawing"><ReviewIcon name="pen" size={13} />Drawing · note {drawingNumber}</span>
						: currentNote?.strokes?.length ? <span className="x4r-drawing"><ReviewIcon name="pen" size={13} />Note {noteNumber(currentNote)} drawing</span> : null}
					<span className="x4r-tc">{display === 'TC'
						? <>{formatSmpte(time, fps)}<span>F {frameAt(time, fps)} / {totalFrames}</span></>
						: <>F {frameAt(time, fps)}<span>/ {totalFrames} · {formatSmpte(time, fps)}</span></>}</span>
				</div>

				<div className="x4r-cap x4r-transport" role="toolbar" aria-label="Review transport">
					<div>
						<button type="button" className="x4r-ib" aria-label="Set In point (I)" title="In (I)" disabled={readOnly || !duration} onClick={() => setRangePoint(editor, shape, 'in', timeRef.current)}><ReviewIcon name="in-pt" size={17} /></button>
						<button type="button" className="x4r-ib" aria-label="Previous frame (←)" disabled={!duration || time <= 0.001} onClick={() => step(-1)}><ReviewIcon name="step-back" size={17} /></button>
						<button type="button" className="x4r-ib is-play" aria-label={playing ? 'Pause (Space)' : 'Play (Space)'} onClick={togglePlay}><ReviewIcon name={playing ? 'pause' : 'play'} size={16} /></button>
						<button type="button" className="x4r-ib" aria-label="Next frame (→)" disabled={!duration || time >= duration - 0.01} onClick={() => step(1)}><ReviewIcon name="step-forward" size={17} /></button>
						<button type="button" className="x4r-ib" aria-label="Set Out point (O)" title="Out (O)" disabled={readOnly || !duration} onClick={() => setRangePoint(editor, shape, 'out', timeRef.current)}><ReviewIcon name="out-pt" size={17} /></button>
						<span className="x4r-vsep" />
						<button type="button" className="x4r-ib" aria-label={hasRange ? 'Loop the In – Out range' : 'Loop video'} title={hasRange ? 'Loop range' : 'Loop video'} aria-pressed={loop} disabled={!duration} onClick={() => setLoop(value => !value)}><ReviewIcon name="repeat" size={17} /></button>
						{hasRange ? <span className="x4r-label is-quiet x4r-range-label">
							{loop ? 'Loop' : 'Range'} {short(spanIn)} – {short(spanOut)} <small className="x4r-mono">{spanFrames(spanIn, spanOut)} f</small>
							{!readOnly && <button type="button" className="x4r-ib is-24" aria-label="Clear range (Shift+I)" title="Clear range (⇧I)" onClick={() => clearRange(editor, shape)}><ReviewIcon name="x" size={13} /></button>}
						</span> : <span className="x4r-label is-quiet x4r-range-hint">Set <kbd>I</kbd> and <kbd>O</kbd> to loop a range</span>}
					</div>
					<div>
						<ReviewSeg label="Speed" value={String(rate)} onChange={value => setRate(Number(value))} options={speeds.map(speed => ({ value: String(speed), label: speedLabel(speed) }))} />
						<span className="x4r-vsep" />
						<ReviewSeg label="Time display" value={display} onChange={setDisplay} options={['TC', 'Frames'] as const} />
						<span className="x4r-vsep" />
						<button type="button" className="x4r-ib is-pen" aria-label="Draw on this frame (D)" title="Draw (D)" aria-pressed={drawing} disabled={readOnly || !duration}
							onClick={() => { if (drawing) setDrawing(false); else beginNote(true) }}><ReviewIcon name="pen" size={17} /></button>
						<div className="x4r-vol">
							<button type="button" className="x4r-ib" aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'} title={muted || volume === 0 ? 'Unmute' : 'Mute'}
								onClick={() => { if (muted || volume === 0) { setMuted(false); if (volume === 0) setVolume(1) } else setMuted(true) }}><ReviewIcon name={muted || volume === 0 ? 'mute' : 'volume'} size={17} /></button>
							<input type="range" className="x4r-vol-slider" aria-label="Volume" min={0} max={1} step={0.05} value={muted ? 0 : volume}
								onChange={event => { const v = event.target.valueAsNumber; setVolume(v); setMuted(v === 0) }} />
						</div>
						<button type="button" className="x4r-ib" aria-label="Full screen" title="Full screen" onClick={() => {
							if (document.fullscreenElement) void document.exitFullscreen()
							else void player.current?.requestFullscreen?.().catch(() => {})
						}}><ReviewIcon name="maximize" size={17} /></button>
					</div>
				</div>

				<div className="x4r-tl" ref={timeline}
					onPointerDown={event => {
						if (event.button !== 0 || !duration || (event.target as Element).closest('button, .x4r-range-h, .x4r-range-move')) return
						event.currentTarget.setPointerCapture(event.pointerId)
						video.current?.pause()
						seek(fromPointer(event.clientX))
					}}
					onPointerMove={event => {
						if (!duration) return
						const t = fromPointer(event.clientX)
						setHoverTime(t)
						if (event.currentTarget.hasPointerCapture(event.pointerId)) seek(t)
					}}
					onPointerLeave={() => { setHoverTime(null); setHoverNoteId(null) }}>
					<ReviewRuler from={0} to={Math.max(duration, 0.001)} fps={fps} />
					<div className="x4r-strip is-review">{filmstrip.map((frame, index) => <img key={index} src={frame} alt="" draggable={false} />)}</div>
					{hasRange && <span className="x4r-range" style={{ left: `${pct(spanIn)}%`, width: `${pct(spanOut) - pct(spanIn)}%` }}>
						{!readOnly && <>
							<span className="x4r-range-move is-top" onPointerDown={dragWholeRange} title="Drag to move In – Out range" />
							<span className="x4r-range-move is-bottom" onPointerDown={dragWholeRange} title="Drag to move In – Out range" />
						</>}
						<span className="x4r-range-h is-in" onPointerDown={dragHandle('in')} title="Drag In point" />
						<span className="x4r-range-h is-out" onPointerDown={dragHandle('out')} title="Drag Out point" />
					</span>}
					{hoverTime !== null && !hoverNoteId && Math.abs(pct(hoverTime) - pct(time)) > 1.8 && <>
						<span className="x4r-ghost-head" style={{ left: `${pct(hoverTime)}%` }} />
						<span className="x4r-ghost-label" style={{ left: `clamp(5.5em, ${pct(hoverTime)}%, 100% - 5.5em)` }}>{short(hoverTime)} · F{frameAt(hoverTime, fps)}</span>
					</>}
					<span className="x4r-head" style={{ left: `${pct(time)}%` }} />
					<span className="x4r-head-label" style={{ left: `clamp(6.5em, ${pct(time)}%, 100% - 6.5em)` }}>{short(time)}{display === 'TC' && ` · F${frameAt(time, fps)}`}</span>
					{review.notes.map(note => note.out !== undefined && !(note.t === review.in && note.out === review.out)
						? <span key={`r-${note.id}`} className="x4r-mkr" style={{ left: `${pct(note.t)}%`, width: `${pct(note.out) - pct(note.t)}%` }} /> : null)}
					{review.notes.map(note => <button key={note.id} type="button" className="x4r-mk" data-on={currentNote?.id === note.id} data-done={!!note.done}
						aria-label={`Note ${noteNumber(note)} at ${short(note.t)}`} style={{ left: `${pct(note.t)}%` }}
						onPointerEnter={() => setHoverNoteId(note.id)}
						onPointerLeave={() => setHoverNoteId(id => id === note.id ? null : id)}
						onClick={() => { video.current?.pause(); setActiveId(note.id); seek(note.t) }}>
						{noteNumber(note)}
						{hoverNoteId === note.id && <span className="x4r-mk-tip" role="tooltip">
							<b>{short(note.t)}</b>{note.text || 'Drawing'}
						</span>}
					</button>)}
				</div>
				{status && <p className="x4r-status" role="status">{status}</p>}
				<ReviewKeys keys={[[k('J', 'K', 'L'), 'shuttle'], [k('←', '→'), '1 frame'], [k('⇧', '←'), '1 s'], [k('I', 'O'), 'in / out'], [k('M'), 'note'], [k('D'), 'draw']]} />
			</section>

			<aside className="x4r-panel x4r-notes" aria-label="Video notes">
				<header className="x4r-notes-hd">
					<b>Notes</b><span className="x4r-n">{review.notes.length}</span>
					{notes.length > 1 && <span className="x4r-notes-nav" role="group" aria-label="Jump between notes">
						<button type="button" className="x4r-ib is-24" aria-label="Previous note ([)" title="Previous note ([)" onClick={() => jumpNote(-1)}><ReviewIcon name="chevron-left" size={14} /></button>
						<button type="button" className="x4r-ib is-24" aria-label="Next note (])" title="Next note (])" onClick={() => jumpNote(1)}><ReviewIcon name="chevron-right" size={14} /></button>
					</span>}
					<div className="x4r-seg" role="group" aria-label="Filter notes">
						<button type="button" aria-pressed={!onlyOpen} onClick={() => setOnlyOpen(false)}>All</button>
						<button type="button" aria-pressed={onlyOpen} onClick={() => setOnlyOpen(true)}>Open {openCount}</button>
					</div>
				</header>
				<ol className="x4r-notes-list">
					{notes.map(note => {
						const on = currentNote?.id === note.id
						const thumb = thumbs[note.t.toFixed(2)]
						return <li key={note.id} className="x4r-note" data-on={on} data-done={!!note.done}
							onClick={event => { if ((event.target as Element).closest('button')) return; video.current?.pause(); setActiveId(note.id); seek(note.t) }}>
							<span className="x4r-note-no">{noteNumber(note)}</span>
							<div className="x4r-note-body">
								<button type="button" className="x4r-note-t" aria-label={`Go to note ${noteNumber(note)}`} onClick={() => { video.current?.pause(); setActiveId(note.id); seek(note.t) }}>
									{note.out !== undefined ? <>{short(note.t)} → {short(note.out)} <span className="x4r-dim">{spanFrames(note.t, note.out)} f</span></> : display === 'TC' ? formatSmpte(note.t, fps) : short(note.t)}
									{note.done && <span className="x4r-done-badge"><ReviewIcon name="check" size={11} />Resolved</span>}
									{note.strokes?.length ? <ReviewIcon name="pen" size={12} /> : null}
								</button>
								{editingId === note.id ? <form className="x4r-note-edit" onSubmit={event => {
									event.preventDefault()
									updateNoteText(editor, shape, note.id, editDraft)
									setEditingId(null)
								}}>
									<textarea autoFocus rows={2} value={editDraft} onChange={event => setEditDraft(event.target.value)}
										onKeyDown={event => {
											if (event.key === 'Escape') { event.stopPropagation(); setEditingId(null) }
											else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit()
										}} />
									<div>
										<button type="button" className="x4r-btn is-xs is-ghost" onClick={() => setEditingId(null)}>Cancel</button>
										<button type="submit" className="x4r-btn is-xs is-primary" disabled={!editDraft.trim() && !note.strokes?.length}>Save</button>
									</div>
								</form> : <p onDoubleClick={() => { if (!readOnly) { setEditingId(note.id); setEditDraft(note.text) } }}>{note.text || 'Drawing'}</p>}
								{on && editingId !== note.id && <div className="x4r-note-acts">
									{!readOnly && <button type="button" className="x4r-chip" onClick={() => { setEditingId(note.id); setEditDraft(note.text) }}>Edit</button>}
									{!readOnly && <button type="button" className="x4r-chip" onClick={() => void grabStill(note.t)}><ReviewIcon name="camera" size={13} />Still</button>}
									{duration > 0 && <button type="button" className="x4r-chip" disabled={exporting}
										title={note.out !== undefined ? 'Export note range as GIF' : 'Export 2s GIF around this note'}
										onClick={() => {
											const from = note.out !== undefined ? note.t : Math.max(0, note.t - 0.5)
											const to = note.out !== undefined ? note.out : Math.min(duration, from + 2)
											void exportClip(from, to)
										}}><ReviewIcon name="film" size={13} />GIF</button>}
									{!readOnly && <button type="button" className={`x4r-chip${note.done ? '' : ' is-resolve'}`} onClick={() => toggleNoteDone(editor, shape, note.id)}><ReviewIcon name="check" size={13} />{note.done ? 'Reopen' : 'Resolve'}</button>}
									{!readOnly && <button type="button" className="x4r-ib is-24" aria-label="Delete note" title="Delete note" onClick={() => deleteNote(editor, shape, note.id)}><ReviewIcon name="trash" size={13} /></button>}
								</div>}
							</div>
							<span className="x4r-note-th" style={thumb ? { backgroundImage: `url(${thumb})` } : undefined} />
						</li>
					})}
					{!notes.length && <li className="x4r-notes-empty">{onlyOpen && review.notes.length ? 'Every note is resolved.' : 'No notes yet. Pause on a frame and press M.'}</li>}
				</ol>
				{!readOnly && (noteTime !== null
					? <form className="x4r-compose is-open" onSubmit={event => {
						event.preventDefault()
						addNote(editor, shape, composeSpan?.from ?? noteTime, draft, strokes, composeSpan?.to)
						cancelNote()
					}}>
						<textarea autoFocus aria-label="Note on this frame" placeholder={composeSpan ? `Note on ${short(composeSpan.from)} → ${short(composeSpan.to)}…` : `Note at ${short(noteTime)}…`}
							value={draft} onChange={event => setDraft(event.target.value)}
							onKeyDown={event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit() }} />
						<div>
							<button type="button" className="x4r-ib is-28 is-pen" aria-label="Draw" title="Draw (D)" aria-pressed={drawing} onClick={() => setDrawing(value => !value)}><ReviewIcon name="pen" size={15} /></button>
							{strokes.length > 0 && <button type="button" className="x4r-ib is-28" aria-label="Undo stroke" title="Undo stroke" onClick={() => setStrokes(values => values.slice(0, -1))}><ReviewIcon name="undo" size={15} /></button>}
							<span className="x4r-grow" />
							<button type="button" className="x4r-btn is-xs is-ghost" onClick={cancelNote}>Cancel</button>
							<button type="submit" className="x4r-btn is-xs is-primary" disabled={!draft.trim() && !strokes.length}>Save note</button>
						</div>
					</form>
					: <button type="button" className="x4r-compose" disabled={!duration} onClick={() => beginNote()}>
						<ReviewIcon name="plus" size={15} /><span>Note at {short(time)}…</span><kbd>M</kbd>
					</button>)}
			</aside>
		</DialogContent>
	</Dialog>
}
