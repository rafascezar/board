import { useEffect, useRef, useState } from 'react'
import { Camera, Check, ChevronLeft, ChevronRight, Film, MessageSquarePlus, Pause, Pencil, Play, Repeat, Trash2, Undo2 } from 'lucide-react'
import { useValue, type Editor, type TLVideoShape } from 'tldraw'
import { BoardReviewDrawing } from './BoardReviewDrawing'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { getShapeSearchLabel } from './boardDelight'
import { sanitizeDownloadFileName, stripFileExtension } from './boardNaming'
import { getSavedVideoTime, persistVideoTime, reviewingVideoAtom } from './boardMediaState'
import { grabVideoStillToCanvas } from './boardPowerTools'
import { addNote, clearRange, deleteNote, formatTimecode, getReview, setRangePoint, toggleNoteDone, type ReviewStroke } from './boardVideoReview'

export function useFilmstrip(url: string | null, duration: number) {
	const [frames, setFrames] = useState<{ source: string; images: string[] }>()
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
		const next = () => { source.currentTime = Math.min(duration * (index + 0.5) / 12, duration - 0.001) }
		const capture = () => {
			try {
				context.drawImage(source, 0, 0, canvas.width, canvas.height)
				images.push(canvas.toDataURL('image/jpeg', 0.65))
			} catch { return }
			if (++index < 12) next()
			else setFrames({ source: url, images })
		}
		source.addEventListener('loadeddata', next, { once: true })
		source.addEventListener('seeked', capture)
		return () => {
			source.removeEventListener('loadeddata', next)
			source.removeEventListener('seeked', capture)
			source.removeAttribute('src')
			source.load()
		}
	}, [url, duration])
	return frames?.source === url ? frames.images : []
}

export function BoardVideoReviewWorkspace({ editor }: { editor: Editor }) {
	const target = useValue(reviewingVideoAtom)
	const shape = useValue('active video review workspace', () => target?.editor === editor ? editor.getShape(target.id) : undefined, [editor, target])
	return shape?.type === 'video' ? <VideoReview key={shape.id} editor={editor} shape={shape} /> : null
}

function VideoReview({ editor, shape }: { editor: Editor; shape: TLVideoShape }) {
	const video = useRef<HTMLVideoElement>(null)
	const gifExport = useRef<AbortController | null>(null)
	const [exporting, setExporting] = useState(false)
	useEffect(() => () => gifExport.current?.abort(), [])
	const timeRef = useRef(getSavedVideoTime(shape))
	const fpsRef = useRef(30)
	const [url, setUrl] = useState<string | null>(null)
	const [duration, setDuration] = useState(0)
	const [time, setTime] = useState(timeRef.current)
	const [playing, setPlaying] = useState(false)
	const [unavailable, setUnavailable] = useState(false)
	const [onlyOpen, setOnlyOpen] = useState(false)
	const [draft, setDraft] = useState('')
	const [noteTime, setNoteTime] = useState<number | null>(null)
	const [drawing, setDrawing] = useState(false)
	const [strokes, setStrokes] = useState<ReviewStroke[]>([])
	const [status, setStatus] = useState('')
	const review = getReview(shape)
	const readOnly = editor.getIsReadonly() || editor.isShapeOrAncestorLocked(shape)
	const currentNote = !playing && noteTime === null ? review.notes.find(note => Math.abs(note.t - time) < 1 / fpsRef.current) : undefined
	const filmstrip = useFilmstrip(url, duration)
	const assetId = shape.props.assetId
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

	const seek = (value: number) => {
		const clip = video.current
		if (!clip || !duration) return
		clip.currentTime = Math.max(0, Math.min(duration, value))
		timeRef.current = clip.currentTime
		setTime(clip.currentTime)
	}
	const togglePlay = () => {
		const clip = video.current
		if (!clip) return
		if (clip.paused) {
			if ((review.in !== null && clip.currentTime < review.in) || (review.out !== null && clip.currentTime >= review.out)) seek(review.in ?? 0)
			void clip.play().catch(() => setStatus('Could not play this video.'))
		} else clip.pause()
	}
	const step = (direction: number) => {
		video.current?.pause()
		seek(timeRef.current + direction / fpsRef.current)
	}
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
	const timecode = formatTimecode(time, fpsRef.current)

	const exportGif = async () => {
		if (!url || review.in === null || review.out === null || review.out <= review.in || gifExport.current) return
		const controller = new AbortController()
		gifExport.current = controller
		setExporting(true)
		setStatus('Exporting GIF…')
		try {
			const { encodeVideoClip } = await import('./boardGifExport')
			const blob = await encodeVideoClip(url, review.in, review.out, controller.signal)
			if (controller.signal.aborted) return
			const downloadUrl = URL.createObjectURL(blob)
			const link = document.createElement('a')
			link.href = downloadUrl
			link.download = `${sanitizeDownloadFileName(stripFileExtension(getShapeSearchLabel(editor, shape))) || 'Clip'}.gif`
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
				if (samples.length >= 5 && measured >= 10 && measured <= 120) fpsRef.current = Math.round(measured)
			}
			previous = frame.mediaTime
			previousFrame = frame.presentedFrames
			request = clip.requestVideoFrameCallback(tick)
		}
		request = clip.requestVideoFrameCallback(tick)
		return () => clip.cancelVideoFrameCallback(request)
	}, [playing])

	return <Dialog open onOpenChange={open => { if (!open) close() }}>
		<DialogContent className="board-video-workspace" onCloseAutoFocus={event => { event.preventDefault(); editor.focus() }}
			onKeyDown={event => {
				if (event.ctrlKey || event.metaKey || event.altKey || (event.target instanceof Element && event.target.closest('input, textarea'))) return
				const key = event.key.toLowerCase()
				if (key === ' ' && event.target instanceof Element && event.target.closest('button')) return
				if (![' ', 'arrowleft', 'arrowright', 'i', 'o', 'j', 'k', 'l', 'm', 'd'].includes(key)) return
				event.preventDefault()
				if (key === ' ') togglePlay()
				if (key === 'arrowleft') step(-1)
				if (key === 'arrowright') step(1)
				if (key === 'i' || key === 'o') {
					if (!readOnly && duration) {
						if (event.shiftKey) clearRange(editor, shape)
						else setRangePoint(editor, shape, key === 'i' ? 'in' : 'out', timeRef.current)
					}
				}
				if (key === 'j') { video.current?.pause(); seek(timeRef.current - 1) }
				if (key === 'k') video.current?.pause()
				if (key === 'l') {
					const clip = video.current
					if (clip?.paused) { clip.playbackRate = 1; togglePlay() }
					else if (clip) clip.playbackRate = clip.playbackRate >= 4 ? 1 : clip.playbackRate * 2
				}
				if (key === 'm' || key === 'd') beginNote(key === 'd')
			}}>
			<header className="board-video-review-header">
				<DialogTitle>Video review</DialogTitle>
				<DialogDescription>{getShapeSearchLabel(editor, shape)}</DialogDescription>
				<button type="button" onClick={close}>Done</button>
			</header>
			<section className="board-video-review-main" aria-label="Video and timeline">
				<div className="board-video-review-stage">
					{url ? <video ref={video} src={url} playsInline preload="auto"
						onLoadedMetadata={event => {
							const clip = event.currentTarget
							if (Number.isFinite(clip.duration)) {
								setDuration(clip.duration)
								clip.currentTime = Math.min(clip.duration, timeRef.current)
							}
						}}
						onTimeUpdate={event => {
							const clip = event.currentTarget
							if (!clip.paused && review.out !== null && clip.currentTime >= review.out) { seek(review.in ?? 0); return }
							timeRef.current = clip.currentTime
							setTime(clip.currentTime)
						}}
						onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
						onError={() => setStatus('This video could not be loaded.')}
						onEnded={() => { if (review.in !== null || review.out !== null) { seek(review.in ?? 0); void video.current?.play().catch(() => {}) } }} />
						: <span role="status">{unavailable ? 'Original video unavailable' : 'Loading video…'}</span>}
					{(drawing || strokes.length > 0) && <BoardReviewDrawing strokes={strokes} onDraw={drawing ? stroke => setStrokes(values => values.length < 50 ? [...values, stroke] : values) : undefined} />}
					{currentNote?.strokes?.length ? <BoardReviewDrawing strokes={currentNote.strokes} /> : null}
					<div className="board-video-review-timecode">{timecode} <span>Frame {Math.round(time * fpsRef.current) + 1}</span></div>
				</div>
				<div className="board-video-review-transport" role="toolbar" aria-label="Review transport">
					<div>
						<button type="button" aria-label="Previous frame" disabled={!duration || time <= 0.001} onClick={() => step(-1)}><ChevronLeft size={17} /></button>
						<button type="button" className="is-solid" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
						<button type="button" aria-label="Next frame" disabled={!duration || time >= duration - 0.01} onClick={() => step(1)}><ChevronRight size={17} /></button>
					</div>
					<div>
						<button type="button" disabled={readOnly || !duration} onClick={() => setRangePoint(editor, shape, 'in', timeRef.current)}>In <kbd>I</kbd></button>
						<button type="button" disabled={readOnly || !duration} onClick={() => setRangePoint(editor, shape, 'out', timeRef.current)}>Out <kbd>O</kbd></button>
						<button type="button" aria-label="Clear loop range" title="Clear loop range" disabled={readOnly || (review.in === null && review.out === null)} onClick={() => clearRange(editor, shape)}><Repeat size={16} /></button>
					</div>
					<div>
						<button type="button" aria-label="Draw on this frame" disabled={readOnly || !duration} onClick={() => beginNote(true)}><Pencil size={16} /></button>
						<button type="button" aria-label="Grab still frame" disabled={readOnly || !duration} onClick={() => {
							if (video.current) void grabVideoStillToCanvas(editor, shape, video.current, fpsRef.current)
								.then(ok => setStatus(ok ? 'Still added to the board' : 'Could not capture frame'))
						}}><Camera size={16} /></button>
						<button type="button" disabled={exporting || !url || review.in === null || review.out === null || review.out <= review.in}
							title="Set an In and Out point to export" onClick={() => void exportGif()}><Film size={16} /> {exporting ? 'Exporting…' : 'Clip as GIF'}</button>
					</div>
				</div>
				<div className="board-video-review-timeline">
					<div className="board-video-review-ruler" aria-hidden="true" />
					<div className="board-video-review-filmstrip" aria-hidden="true">{filmstrip.map((frame, index) => <img key={index} src={frame} alt="" />)}</div>
					{(review.in !== null || review.out !== null) && <span className="board-video-review-range" style={{ left: `${pct(review.in ?? 0)}%`, right: `${100 - pct(review.out ?? duration)}%` }} />}
					<span className="board-video-review-playhead" aria-hidden="true" style={{ left: `${pct(time)}%` }} />
					<input aria-label="Video timeline" type="range" min={0} max={duration || 0} step="any" value={Math.min(time, duration)} onChange={event => seek(event.target.valueAsNumber)} />
					<div className="board-video-review-markers">{review.notes.map((note, i) => <button key={note.id} type="button"
						title={note.text || 'Drawing'} aria-label={`Jump to note ${i + 1}`} data-resolved={!!note.done}
						style={{ left: `${pct(note.t)}%` }} onClick={() => { video.current?.pause(); seek(note.t) }}>{i + 1}</button>)}</div>
				</div>
				{status && <p role="status">{status}</p>}
			</section>
			<aside className="board-video-review-notes" aria-label="Video notes">
				<header><strong>Notes <small>{review.notes.length}</small></strong><div role="group" aria-label="Filter notes">
					<button type="button" aria-pressed={!onlyOpen} onClick={() => setOnlyOpen(false)}>All</button>
					<button type="button" aria-pressed={onlyOpen} onClick={() => setOnlyOpen(true)}>Open {review.notes.filter(note => !note.done).length}</button>
				</div></header>
				<ol>{notes.map(note => <li key={note.id} data-resolved={!!note.done} data-current={currentNote?.id === note.id}>
					<button type="button" className="board-video-review-note-body" onClick={() => { video.current?.pause(); seek(note.t) }}>
						<b>{review.notes.indexOf(note) + 1}</b><span><time>{formatTimecode(note.t, fpsRef.current)}</time>{note.text || 'Drawing'}</span>
					</button>
					{!readOnly && <div><button type="button" aria-label={note.done ? 'Reopen note' : 'Resolve note'} onClick={() => toggleNoteDone(editor, shape, note.id)}><Check size={15} /></button>
						<button type="button" aria-label="Delete note" onClick={() => deleteNote(editor, shape, note.id)}><Trash2 size={15} /></button></div>}
				</li>)}</ol>
				{!readOnly && (noteTime !== null
					? <form onSubmit={event => { event.preventDefault(); addNote(editor, shape, noteTime, draft, strokes); cancelNote() }}>
						<textarea autoFocus aria-label="Note on this frame" placeholder={`Note at ${formatTimecode(noteTime, fpsRef.current)}`} value={draft} onChange={event => setDraft(event.target.value)} />
						<div><button type="button" aria-label="Draw" aria-pressed={drawing} onClick={() => setDrawing(value => !value)}><Pencil size={15} /></button>
							{strokes.length > 0 && <button type="button" aria-label="Undo stroke" onClick={() => setStrokes(values => values.slice(0, -1))}><Undo2 size={15} /></button>}
							<button type="button" onClick={cancelNote}>Cancel</button><button className="is-solid" type="submit" disabled={!draft.trim() && !strokes.length}>Save note</button></div>
					</form>
					: <button type="button" className="board-video-review-compose" disabled={!duration} onClick={() => beginNote()}><MessageSquarePlus size={16} /> Note at {timecode} <kbd>M</kbd></button>)}
			</aside>
		</DialogContent>
	</Dialog>
}
