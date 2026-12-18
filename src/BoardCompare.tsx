import { useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Film, Pause, Play, Star, X } from 'lucide-react'
import type { Editor, TLImageShape, TLVideoShape } from 'tldraw'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { BoardSelect } from './components/BoardSelect'
import { getShapeSearchLabel } from './boardDelight'
import { getFlag, type BoardFlag } from './boardFlags'
import { formatTimecode } from './boardVideoReview'
import { useFilmstrip } from './BoardVideoReviewWorkspace'

export type CompareItem = TLImageShape | TLVideoShape
export type MediaReview = { kind: 'compare' | 'cull'; items: CompareItem[] }
const cullLayouts = ['One at a time', 'Side by side', 'Grid'] as const
type CullLayout = (typeof cullLayouts)[number]
type Layout = 'Side by side' | 'Wipe' | 'Overlay' | 'Difference'

function useMediaSource(editor: Editor, item: CompareItem | undefined, original = true) {
	const assetId = item?.props.assetId
	const [result, setResult] = useState<{ assetId: typeof assetId; url: string | null }>()
	useEffect(() => {
		if (!assetId) return
		let active = true
		editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: original }).then(url => {
			if (active) setResult({ assetId, url })
		}, () => {
			if (active) setResult({ assetId, url: null })
		})
		return () => { active = false }
	}, [assetId, editor, original])
	return result?.assetId === assetId ? result?.url : undefined
}

function CullThumb({ editor, item, active, onSelect, index }: {
	editor: Editor; item: CompareItem; active: boolean; onSelect: () => void; index: number
}) {
	const url = useMediaSource(editor, item.type === 'image' ? item : undefined, false)
	const current = editor.getShape(item.id)
	const flag = getFlag(current)
	return <button type="button" aria-label={`Review item ${index + 1}`} aria-current={active} data-flag={flag ?? undefined}
		onClick={onSelect}>
		{url ? <img src={url} alt="" /> : <Film size={16} />}
		{flag === 'pick' && <Check size={12} className="board-cull-thumb-flag" aria-label="Picked" />}
		{flag === 'reject' && <X size={12} className="board-cull-thumb-flag" aria-label="Rejected" />}
	</button>
}

export function BoardCompare({ editor, review, onClose }: { editor: Editor; review: MediaReview; onClose: () => void }) {
	const cull = review.kind === 'cull'
	const [index, setIndex] = useState(0)
	const [challenger, setChallenger] = useState(1)
	const [cullLayout, setCullLayout] = useState<CullLayout>('One at a time')
	const [layout, setLayout] = useState<Layout>('Side by side')
	const [amount, setAmount] = useState(50)
	const [offset, setOffset] = useState(0)
	const [fps, setFps] = useState(30)
	const [time, setTime] = useState(0)
	const [duration, setDuration] = useState(0)
	const [durationB, setDurationB] = useState(0)
	const [playing, setPlaying] = useState(false)
	const [flag, setFlag] = useState(() => getFlag(review.items[0]))
	const [processed, setProcessed] = useState(false)
	const primary = useRef<HTMLVideoElement>(null)
	const secondary = useRef<HTMLVideoElement>(null)
	const a = review.items[index]
	const b = cull ? undefined : review.items[challenger]
	const neighbour = review.items[index + 1] ?? review.items[index - 1]
	const cullPair = cull && cullLayout === 'Side by side' && !!neighbour
	const neighbourUrl = useMediaSource(editor, cullPair ? neighbour : undefined, false)
	const aUrl = useMediaSource(editor, a)
	const bUrl = useMediaSource(editor, b)
	const [rating, setRating] = useState(() => Number(editor.getShape(a.id)?.meta.boardRating) || 0)
	const stripStart = Math.max(0, Math.min(index - 3, review.items.length - 7))
	const takes = a.type === 'video' && b?.type === 'video'
	const aFrames = useFilmstrip(takes ? aUrl ?? null : null, duration)
	const bFrames = useFilmstrip(takes ? bUrl ?? null : null, durationB)
	const layouts: Layout[] = takes ? ['Side by side', 'Wipe', 'Overlay'] : ['Side by side', 'Wipe', 'Overlay', 'Difference']

	function visit(next: number) {
		const target = review.items[next]
		if (!target) return
		setIndex(next)
		setFlag(getFlag(editor.getShape(target.id)))
		setRating(Number(editor.getShape(target.id)?.meta.boardRating) || 0)
		setProcessed(false)
	}

	function rate(value: number) {
		const shape = editor.getShape(a.id)
		if (!shape || editor.getIsReadonly() || editor.isShapeOrAncestorLocked(shape)) return
		editor.markHistoryStoppingPoint('Rate media')
		editor.updateShape({ id: shape.id, type: shape.type, meta: { boardRating: value } })
		setRating(value)
	}

	function mark(next: BoardFlag | null) {
		const shape = editor.getShape(a.id)
		if (!shape || editor.getIsReadonly() || editor.isShapeOrAncestorLocked(shape)) return
		if (getFlag(shape) !== next) {
			editor.markHistoryStoppingPoint(next === 'pick' ? 'Pick' : next === 'reject' ? 'Reject' : 'Clear flag')
			editor.updateShape({ id: shape.id, type: shape.type, meta: { boardFlag: next } })
		}
		if (index < review.items.length - 1) visit(index + 1)
		else {
			setFlag(next)
			setProcessed(true)
		}
	}

	function keep(item: CompareItem) {
		if (editor.getIsReadonly() || !b) return
		const targets = [a, b].map(candidate => editor.getShape(candidate.id))
		if (targets.some(target => !target || editor.isShapeOrAncestorLocked(target))) return
		editor.markHistoryStoppingPoint('Keep comparison pick')
		editor.updateShapes(targets.flatMap(target => target
			? [{ id: target.id, type: target.type, meta: { boardFlag: target.id === item.id ? 'pick' : 'reject' } }]
			: []))
		if (challenger < review.items.length - 1) {
			if (item.id === b.id) setIndex(challenger)
			setChallenger(current => current + 1)
		} else onClose()
	}

	function syncSecondary(force = false) {
		if (!takes) return
		const first = primary.current
		const second = secondary.current
		if (!first || !second || second.readyState < 1) return
		const target = first.currentTime - offset / fps
		const bounded = Math.max(0, Math.min(second.duration, target))
		if (force || Math.abs(second.currentTime - bounded) > Math.max(0.04, 1.5 / fps)) second.currentTime = bounded
		if (!first.paused && target >= 0 && target < second.duration) {
			if (second.paused) void second.play().catch(() => {})
		} else second.pause()
	}

	function seek(target: number) {
		const first = primary.current
		if (!first || first.readyState < 1) return
		first.currentTime = Math.max(0, Math.min(first.duration, target))
		setTime(first.currentTime)
		syncSecondary(true)
	}

	useEffect(() => {
		if (!takes) return
		syncSecondary(true)
		if (!playing) return
		let frame = 0
		const tick = () => {
			syncSecondary()
			frame = requestAnimationFrame(tick)
		}
		frame = requestAnimationFrame(tick)
		return () => cancelAnimationFrame(frame)
	}, [offset, fps, takes, playing])

	const title = cull ? 'Cull' : takes ? 'Compare takes' : 'Compare images'
	return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
		<DialogContent className="board-media-review" data-review={cull ? "cull" : takes ? "takes" : "compare"} onCloseAutoFocus={event => { event.preventDefault(); editor.focus() }}
			onKeyDown={event => {
				if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
					event.target instanceof HTMLElement && event.target.matches('input, select, textarea')) return
				if (!cull) {
					if (!takes && b && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
						event.preventDefault()
						event.stopPropagation()
						keep(event.key === 'ArrowLeft' ? a : b)
					}
					return
				}
				const key = event.key.toLowerCase()
				if (!['arrowleft', 'arrowright', 'p', 'x', 'u'].includes(key) && !/^[0-5]$/.test(key)) return
				event.preventDefault()
				event.stopPropagation()
				if (key === 'arrowleft' || key === 'arrowright') visit(index + (key === 'arrowleft' ? -1 : 1))
				else if (/^[0-5]$/.test(key)) rate(Number(key))
				else mark(key === 'p' ? 'pick' : key === 'x' ? 'reject' : null)
			}}>
			<header className="board-review-header">
				<div><DialogTitle>{title}</DialogTitle><DialogDescription>{cull ? `${index + 1} / ${review.items.length}`
					: review.items.length > 2 ? `Round ${challenger} / ${review.items.length - 1}` : 'A and B'}</DialogDescription></div>
				{cull ? <div className="board-review-modes" role="group" aria-label="Cull layout">
					{cullLayouts.map(mode => <button key={mode} type="button" aria-pressed={mode === cullLayout}
						disabled={mode === 'Side by side' && !neighbour} onClick={() => setCullLayout(mode)}>{mode}</button>)}
				</div> : <div className="board-review-modes" role="group" aria-label="Comparison layout">
					{layouts.map(mode => <button key={mode} type="button" aria-pressed={mode === layout} onClick={() => setLayout(mode)}>{mode}</button>)}
				</div>}
			</header>
			<div className="board-review-stage" data-layout={cull ? cullLayout : layout} data-cull={cull}>
				{cull && cullLayout === 'Grid' ? <div className="board-cull-grid" aria-label="Review grid">
					{review.items.map((item, i) => <CullThumb key={item.id} editor={editor} item={item} index={i}
						active={index === i} onSelect={() => { visit(i); setCullLayout('One at a time') }} />)}
				</div> : (b ? [a, b] : cullPair ? [a, neighbour] : [a]).map((item, i) => {
					const url = i === 0 ? aUrl : cullPair ? neighbourUrl : bUrl
					return <figure key={item.id} className="board-review-media" style={i === 1 && layout === 'Wipe'
						? { clipPath: `inset(0 0 0 ${amount}%)` }
						: i === 1 && layout === 'Overlay' ? { opacity: amount / 100 } : undefined}>
						{url ? item.type === 'image'
							? <img src={url} alt={getShapeSearchLabel(editor, item)} draggable={false} />
							: <video src={url} ref={i === 0 ? primary : secondary} muted playsInline controls={cull}
								onLoadedMetadata={() => {
									if (i === 0) setDuration(primary.current?.duration || 0)
									else setDurationB(secondary.current?.duration || 0)
									syncSecondary(true)
								}}
								onTimeUpdate={i === 0 ? () => { setTime(primary.current?.currentTime ?? 0); syncSecondary() } : undefined}
								onPlay={i === 0 ? () => { setPlaying(true); syncSecondary() } : undefined}
								onPause={i === 0 ? () => { setPlaying(false); syncSecondary() } : undefined} />
							: <span role="status">{url === null || !item.props.assetId ? 'Media unavailable' : 'Loading media…'}</span>}
						<figcaption>{cull ? '' : i === 0 ? 'A · ' : 'B · '}{getShapeSearchLabel(editor, item)}</figcaption>
					</figure>
				})}
				{!cull && layout === 'Wipe' && <>
					<span className="board-review-wipe" style={{ left: `${amount}%` }} aria-hidden="true"><span><ChevronLeft size={15} /><ChevronRight size={15} /></span></span>
					<input className="board-review-wipe-input" aria-label="Wipe position" type="range" min={0} max={100}
						value={amount} onChange={event => setAmount(event.target.valueAsNumber)} />
				</>}
			</div>
			<footer className="board-review-footer">
				{cull && <>
					<div className="board-cull-strip" aria-label="Selected media">
						{review.items.slice(stripStart, stripStart + 7).map((item, i) => <CullThumb key={item.id} editor={editor} item={item}
							index={stripStart + i} active={index === stripStart + i} onSelect={() => visit(stripStart + i)} />)}
					</div>
					<button type="button" aria-label="Previous item" disabled={index === 0} onClick={() => visit(index - 1)}><ChevronLeft size={16} /></button>
					{([['pick', 'Pick'], ['reject', 'Reject'], [null, 'Clear flag']] as const).map(([value, label]) =>
						<button key={label} type="button" aria-pressed={flag === value} disabled={editor.isShapeOrAncestorLocked(a)} onClick={() => mark(value)}>{label}</button>
					)}
					<button type="button" aria-label="Next item" disabled={index === review.items.length - 1} onClick={() => visit(index + 1)}><ChevronRight size={16} /></button>
					<div role="group" className="board-review-modes" aria-label="Rating">
						{[1, 2, 3, 4, 5].map(value => <button key={value} type="button" aria-label={`Rate ${value} of 5`} aria-pressed={rating === value}
							onClick={() => rate(rating === value ? 0 : value)}><Star size={14} fill={rating >= value ? 'currentColor' : 'none'} /></button>)}
					</div>
					{processed && <span role="status">Last item reviewed</span>}
				</>}
				{(!cull && layout === 'Overlay') && <label>{layout}<input type="range" min={0} max={100} value={amount} onChange={event => setAmount(event.target.valueAsNumber)} /></label>}
				{b && !editor.getIsReadonly() && <div className="board-review-modes" role="group" aria-label="Keep a comparison item">
					<button type="button" onClick={() => keep(a)}>Keep A</button>
					<button type="button" onClick={() => keep(b)}>Keep B</button>
				</div>}
				{takes && <>
					<div className="board-take-tracks" aria-label="Take timelines">
						{([['A', aFrames, duration, 0], ['B', bFrames, durationB, offset / fps]] as const).map(([label, frames, length, start]) =>
							<div key={label}><b>{label}</b><div className="board-take-track">
								<div className="board-video-review-filmstrip" aria-hidden="true">{frames.map((frame, index) => <img key={index} src={frame} alt="" />)}</div>
								<span className="board-video-review-playhead" aria-hidden="true" style={{ left: `${length ? 100 * Math.max(0, Math.min(1, (time - start) / length)) : 0}%` }} />
								<input type="range" aria-label={`Scrub take ${label}`} min={0} max={length || 0} step="any"
									value={Math.max(0, Math.min(length, time - start))} onChange={event => seek(event.target.valueAsNumber + start)} />
							</div></div>)}
					</div>
					<button type="button" aria-label="Previous frame" onClick={() => { primary.current?.pause(); seek(time - 1 / fps) }}><ChevronLeft size={16} /></button>
					<button type="button" aria-label={playing ? 'Pause takes' : 'Play takes'} onClick={() => {
						const video = primary.current
						if (video?.paused) void video.play().catch(() => {})
						else video?.pause()
					}}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
					<button type="button" aria-label="Next frame" onClick={() => { primary.current?.pause(); seek(time + 1 / fps) }}><ChevronRight size={16} /></button>
					<label className="board-review-timeline">{formatTimecode(time, fps)}<input aria-label="Timeline" type="range" min={0} max={duration || 0} step="any" value={Math.min(time, duration)} onChange={event => seek(event.target.valueAsNumber)} /></label>
					<label>B offset (frames)<input aria-label="B offset in frames" type="number" min={-1000} max={1000} value={offset} onChange={event => setOffset(Math.max(-1000, Math.min(1000, Math.trunc(event.target.valueAsNumber || 0))))} /></label>
					<div className="board-review-fps"><span>FPS</span><BoardSelect
						ariaLabel="Frames per second"
						value={fps}
						align="end"
						contentClassName="is-dark-menu"
						onChange={setFps}
						options={[24, 25, 30, 50, 60].map(rate => ({ value: rate, label: String(rate) }))}
					/></div>
				</>}
			</footer>
		</DialogContent>
	</Dialog>
}
