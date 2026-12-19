import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { atom, useValue, type Editor, type TLFrameShape, type TLImageShape, type TLShapeId, type TLVideoShape } from 'tldraw'
import { Dialog, DialogContent, DialogTitle } from './components/ui/dialog'
import { getShapeSearchLabel } from './boardDelight'
import { stripFileExtension } from './boardNaming'
import { getFlag, type BoardFlag } from './boardFlags'
import { reviewingVideoAtom } from './boardMediaState'
import { grabVideoStillToCanvas } from './boardPowerTools'
import { formatShortTimecode, formatSmpte, frameAt, getReview } from './boardVideoReview'
import { useFilmstrip, useMeasuredFps } from './BoardVideoReviewWorkspace'
import { useReviewFocus, useReviewStageTheme, ReviewDimToggle, ReviewIcon, ReviewKeys, ReviewRuler as Ruler, ReviewSeg, ReviewSwitch, type ReviewIconName } from './BoardReviewChrome'
import { useFrameAccurateVideo } from './useFrameAccurateVideo'

/**
 * The image review stages (Explo_04 sb-cull, sb-compare, sb-takes): dark, full screen, capsule chrome.
 * Cull flags one item at a time; Compare runs a winner-stays-in tournament over images; Compare takes
 * plays two videos in sync with a frame offset. Flags and stars are item meta, so every decision is
 * one undo step on the board.
 */
export type CompareItem = TLImageShape | TLVideoShape
export type MediaReview = { kind: 'compare' | 'cull'; items: CompareItem[] }

/** The open review stage. Set from the selection bar or the video review's "Compare takes". */
export const mediaReviewAtom = atom<{ editor: Editor; review: MediaReview; n: number } | null>('board media review', null)
let openCount = 0
export function openMediaReview(editor: Editor, review: MediaReview) {
	mediaReviewAtom.set({ editor, review, n: ++openCount })
}

export function BoardMediaReviewHost({ editor }: { editor: Editor }) {
	const target = useValue(mediaReviewAtom)
	if (!target || target.editor !== editor || !target.review.items.length) return null
	return <BoardCompare key={target.n} editor={editor} review={target.review} onClose={() => mediaReviewAtom.set(null)} />
}

const AUTO_ADVANCE_KEY = 'board.cull.autoAdvance'
const cullLayouts = ['One at a time', 'Side by side', 'Grid'] as const
type CullLayout = (typeof cullLayouts)[number]
type Layout = 'Side by side' | 'Wipe' | 'Overlay' | 'Difference'
type Mark = { flag: BoardFlag | null; rating: number }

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

/** Flags and stars of the reviewed items, live (undo, other tabs). */
function useMarks(editor: Editor, items: CompareItem[]): Mark[] {
	const signature = useValue('board review marks', () => items.map(item => {
		const shape = editor.getShape(item.id)
		const rating = Math.max(0, Math.min(5, Math.round(Number(shape?.meta.boardRating) || 0)))
		return `${getFlag(shape)?.[0] ?? '-'}${rating}`
	}).join(','), [editor, items])
	return useMemo(() => signature.split(',').map(part => ({
		flag: part[0] === 'p' ? 'pick' as const : part[0] === 'r' ? 'reject' as const : null,
		rating: Number(part.slice(1)) || 0,
	})), [signature])
}

function editable(editor: Editor, item: CompareItem) {
	const shape = editor.getShape(item.id)
	return !!shape && !editor.getIsReadonly() && !editor.isShapeOrAncestorLocked(shape) ? shape : null
}

function writeFlags(editor: Editor, changes: [CompareItem, BoardFlag | null][], label: string) {
	const updates = changes.flatMap(([item, flag]) => {
		const shape = editable(editor, item)
		return shape && getFlag(shape) !== flag ? [{ id: shape.id, type: shape.type, meta: { boardFlag: flag } }] : []
	})
	if (!updates.length) return
	editor.markHistoryStoppingPoint(label)
	editor.updateShapes(updates)
}

function writeRating(editor: Editor, item: CompareItem, rating: number) {
	const shape = editable(editor, item)
	if (!shape || (Number(shape.meta.boardRating) || 0) === rating) return
	editor.markHistoryStoppingPoint(rating ? `Rate ${rating}` : 'Clear rating')
	editor.updateShape({ id: shape.id, type: shape.type, meta: { boardRating: rating } })
}

function displayName(editor: Editor, item: CompareItem) {
	return stripFileExtension(getShapeSearchLabel(editor, item)) || 'Untitled'
}

function mediaMeta(editor: Editor, item: CompareItem) {
	const asset = item.props.assetId ? editor.getAsset(item.props.assetId) : undefined
	const props = asset?.props as { w?: number; h?: number; mimeType?: string | null } | undefined
	const w = Math.round(props?.w || item.props.w)
	const h = Math.round(props?.h || item.props.h)
	const ext = (props?.mimeType?.split('/')[1] ?? '').replace(/^jpeg$/, 'jpg').replace(/^quicktime$/, 'mov').replace(/\+xml$/, '').toUpperCase()
	return { size: `${w} × ${h}`, ext }
}

/** The frame the items share, else the page: the subtitle of every review stage. */
function contextName(editor: Editor, items: CompareItem[]) {
	const parents = new Set(items.map(item => editor.getShape(item.id)?.parentId ?? item.parentId))
	if (parents.size === 1) {
		const parent = editor.getShape([...parents][0] as TLShapeId)
		if (parent?.type === 'frame') return (parent as TLFrameShape).props.name?.trim() || 'Frame'
	}
	return editor.getCurrentPage().name
}

const stopKeys = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
	event.preventDefault()
	event.stopPropagation()
}
const isField = (target: EventTarget | null) => target instanceof HTMLElement && !!target.closest('input:not([type="range"]), textarea, select, [contenteditable="true"]')

export function BoardCompare({ editor, review, onClose }: { editor: Editor; review: MediaReview; onClose: () => void }) {
	const reviewFocus = useReviewFocus(editor)
	const stageTheme = useReviewStageTheme()
	const { items } = review
	const takes = review.kind === 'compare' && items.length >= 2 && items.every(item => item.type === 'video')
	const kind = review.kind === 'cull' ? 'cull' : takes ? 'takes' : 'compare'
	return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
		<DialogContent className={`x4r x4r-${kind}`} data-review={kind} data-theme={stageTheme.theme} aria-describedby={undefined}
			{...reviewFocus}>
			{kind === 'cull' ? <Cull editor={editor} items={items} onClose={onClose} stageTheme={stageTheme} />
				: kind === 'takes' ? <Takes editor={editor} items={items as TLVideoShape[]} onClose={onClose} stageTheme={stageTheme} />
					: <Compare editor={editor} items={items} onClose={onClose} stageTheme={stageTheme} />}
		</DialogContent>
	</Dialog>
}

function CloseButton({ onClose, label }: { onClose: () => void; label: string }) {
	return <button type="button" className="x4r-ib" aria-label={label} title={`${label} (Esc)`} onClick={onClose}><ReviewIcon name="x" size={17} /></button>
}

const k = (...keys: string[]) => <>{keys.map((key, i) => <kbd key={i}>{key}</kbd>)}</>

/* ---------------------------------------------------------------- Media on the stages */

type View = { s: number; x: number; y: number }
const FIT: View = { s: 1, x: 0, y: 0 }

function StageMedia({ editor, item, actual, pan, view, className, style, children, side }: {
	editor: Editor
	item: CompareItem
	actual?: boolean
	pan?: { x: number; y: number }
	view?: View
	className?: string
	style?: CSSProperties
	children?: ReactNode
	side?: number
}) {
	const url = useMediaSource(editor, item)
	const transform = view && (view.s !== 1 || view.x || view.y) ? `translate(${view.x}px, ${view.y}px) scale(${view.s})` : undefined
	const mediaStyle: CSSProperties = actual ? { objectFit: 'none', objectPosition: `${pan?.x ?? 50}% ${pan?.y ?? 50}%` } : { transform }
	return <figure className={'x4r-media' + (className ? ` ${className}` : '')} style={style} data-side={side}>
		{url ? item.type === 'image'
			? <img src={url} alt={getShapeSearchLabel(editor, item)} draggable={false} style={mediaStyle} />
			: <video src={url} muted playsInline loop autoPlay controls={!view} style={mediaStyle} />
			: <span className="x4r-media-status" role="status">{url === null || !item.props.assetId ? 'Media unavailable' : 'Loading…'}</span>}
		{children}
	</figure>
}

function Thumb({ editor, item, mark, current, onSelect, index, stars = true }: {
	editor: Editor; item: CompareItem; mark: Mark; current: boolean; onSelect: () => void; index: number; stars?: boolean
}) {
	const url = useMediaSource(editor, item, item.type === 'video')
	return <button type="button" className="x4r-thumb" aria-label={`${displayName(editor, item)} (${index + 1})`} aria-current={current}
		data-flag={mark.flag ?? undefined} onClick={onSelect}>
		{url ? item.type === 'image' ? <img src={url} alt="" draggable={false} loading="lazy" />
			: <video src={`${url}#t=0.1`} muted playsInline preload="metadata" />
			: <ReviewIcon name="film" size={16} />}
		{mark.flag === 'pick' && <span className="x4r-flag is-pick" aria-label="Picked"><ReviewIcon name="check" size={11} /></span>}
		{stars && mark.rating > 0 && <span className="x4r-thumb-stars" aria-label={`${mark.rating} stars`}>{'★'.repeat(mark.rating)}</span>}
	</button>
}

/* ---------------------------------------------------------------- Cull */

type StageTheme = { theme: 'dark' | 'light'; isDark: boolean; toggle: () => void }

function Cull({ editor, items, onClose, stageTheme }: { editor: Editor; items: CompareItem[]; onClose: () => void; stageTheme: StageTheme }) {
	const [index, setIndex] = useState(0)
	const [layout, setLayout] = useState<CullLayout>('One at a time')
	const [auto, setAuto] = useState(() => { try { return localStorage.getItem(AUTO_ADVANCE_KEY) !== 'false' } catch { return true } })
	const [actual, setActual] = useState(false)
	const [pan, setPan] = useState({ x: 50, y: 50 })
	const [flash, setFlash] = useState<{ flag: BoardFlag | null; n: number } | null>(null)
	const [holding, setHolding] = useState(false)
	const [finished, setFinished] = useState(false)
	const lastPick = useRef<TLShapeId | null>(null)
	const pending = useRef<number | null>(null)
	const marks = useMarks(editor, items)
	const context = useMemo(() => contextName(editor, items), [editor, items])
	const item = items[index] ?? items[0]
	const mark = marks[index] ?? { flag: null, rating: 0 }
	const picks = marks.filter(m => m.flag === 'pick').length
	const rejects = marks.filter(m => m.flag === 'reject').length
	const readOnly = !editable(editor, item)

	useEffect(() => () => { if (pending.current) window.clearTimeout(pending.current) }, [])
	useEffect(() => {
		if (!flash) return
		const timer = window.setTimeout(() => setFlash(null), 720)
		return () => window.clearTimeout(timer)
	}, [flash])

	const flush = () => {
		if (pending.current === null) return false
		window.clearTimeout(pending.current)
		pending.current = null
		setIndex(i => Math.min(items.length - 1, i + 1))
		return true
	}
	const visit = (next: number) => {
		flush()
		setIndex(Math.max(0, Math.min(items.length - 1, next)))
		setActual(false)
		setFinished(false)
	}
	const move = (direction: -1 | 1) => {
		if (flush() && direction === 1) return
		setIndex(i => Math.max(0, Math.min(items.length - 1, i + direction)))
		setActual(false)
		setFinished(false)
	}
	const flagCurrent = (flag: BoardFlag | null) => {
		flush()
		if (!editable(editor, item)) return
		writeFlags(editor, [[item, flag]], flag === 'pick' ? 'Pick' : flag === 'reject' ? 'Reject' : 'Clear flag')
		if (flag === 'pick') lastPick.current = item.id
		setFlash({ flag, n: Date.now() })
		if (!auto) return
		if (index < items.length - 1) pending.current = window.setTimeout(() => { pending.current = null; setIndex(i => Math.min(items.length - 1, i + 1)); setActual(false) }, 260)
		else setFinished(true)
	}
	const rate = (rating: number) => { if (editable(editor, item)) writeRating(editor, item, rating) }

	// Space holds the last pick beside the current item.
	const comparePick = useMemo(() => {
		if (!holding) return -1
		const byId = lastPick.current ? items.findIndex(candidate => candidate.id === lastPick.current) : -1
		if (byId >= 0 && byId !== index) return byId
		for (let i = index - 1; i >= 0; i--) if (marks[i]?.flag === 'pick') return i
		for (let i = items.length - 1; i > index; i--) if (marks[i]?.flag === 'pick') return i
		return -1
	}, [holding, items, index, marks])
	const neighbour = index + 1 < items.length ? index + 1 : index - 1
	const shown = comparePick >= 0 ? [comparePick, index] : layout === 'Side by side' && neighbour >= 0 ? [index, neighbour] : [index]
	const stripStart = Math.max(0, Math.min(index - 6, items.length - 14))
	const meta = mediaMeta(editor, item)

	return <div className="x4r-screen" tabIndex={-1}
		onKeyDown={event => {
			if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isField(event.target)) return
			const key = event.key.toLowerCase()
			if (key === ' ') { stopKeys(event); if (!event.repeat) setHolding(true); return }
			if (event.shiftKey) return
			if (key === 'arrowleft' || key === 'arrowright') { stopKeys(event); move(key === 'arrowleft' ? -1 : 1) }
			else if (key === 'p' || key === 'x' || key === 'u') { stopKeys(event); flagCurrent(key === 'p' ? 'pick' : key === 'x' ? 'reject' : null) }
			else if (/^[0-5]$/.test(key)) { stopKeys(event); rate(Number(key)) }
			else if (key === 'z' && layout !== 'Grid') { stopKeys(event); setActual(value => !value) }
			else if (key === 'g') { stopKeys(event); setLayout(value => value === 'Grid' ? 'One at a time' : 'Grid') }
			else if (key === 'enter' && layout === 'Grid') { stopKeys(event); setLayout('One at a time') }
		}}
		onKeyUp={event => { if (event.key === ' ') { stopKeys(event); setHolding(false) } }}>
		<div className="x4r-cap x4r-hdr-l">
			<CloseButton onClose={onClose} label="Close cull" />
			<DialogTitle className="x4r-label">Cull <small>{context}</small></DialogTitle>
			<span className="x4r-vsep" />
			<span className="x4r-label is-quiet" aria-label={`Item ${index + 1} of ${items.length}`}><span className="x4r-num">{index + 1}</span><small>/ {items.length}</small></span>
		</div>
		<div className="x4r-cap x4r-hdr-c">
			<ReviewSeg label="Cull layout" value={layout} onChange={setLayout} options={cullLayouts.map(mode => ({
				value: mode, label: mode, disabled: mode === 'Side by side' && items.length < 2,
			}))} />
		</div>
		<div className="x4r-cap x4r-hdr-r">
			<span className="x4r-cnt"><ReviewIcon name="pick" size={15} />{picks}<span>picks</span></span>
			<span className="x4r-cnt"><ReviewIcon name="reject" size={15} />{rejects}<span>rejects</span></span>
			<span className="x4r-cnt">{items.length - picks - rejects}<span>left</span></span>
			<span className="x4r-vsep" />
			<ReviewSwitch label="Auto-advance" checked={auto} onChange={next => {
				setAuto(next)
				try { localStorage.setItem(AUTO_ADVANCE_KEY, String(next)) } catch { /* private mode */ }
			}} />
			<ReviewDimToggle isDark={stageTheme.isDark} onToggle={stageTheme.toggle} />
			<button type="button" className="x4r-btn is-sm is-primary" onClick={onClose}>Done</button>
		</div>

		<div className="x4r-cull-body" data-layout={layout}>
			{layout === 'Grid' ? <div className="x4r-cull-grid" role="list" aria-label="All items">
				{items.map((candidate, i) => <Thumb key={candidate.id} editor={editor} item={candidate} mark={marks[i]} index={i}
					current={i === index} onSelect={() => { visit(i); setLayout('One at a time') }} />)}
			</div> : <>
				<div className="x4r-cull-stagewrap">
					<button type="button" className="x4r-nav is-prev" aria-label="Previous (←)" disabled={index === 0} onClick={() => move(-1)}><ReviewIcon name="chevron-left" size={18} /></button>
					<div className="x4r-cull-stage" data-count={shown.length} data-actual={actual}
						onPointerMove={actual ? event => {
							const rect = event.currentTarget.getBoundingClientRect()
							setPan({ x: 100 * (event.clientX - rect.left) / rect.width, y: 100 * (event.clientY - rect.top) / rect.height })
						} : undefined}
						onDoubleClick={() => setActual(value => !value)}>
						{shown.map((i, position) => <StageMedia key={items[i].id} editor={editor} item={items[i]} actual={actual && i === index} pan={pan}>
							{shown.length > 1 && <figcaption className="x4r-tag" style={position ? { right: 14 } : { left: 14 }}>
								<b>{i === comparePick ? <ReviewIcon name="check" size={11} /> : i + 1}</b>{i === comparePick ? 'Last pick' : displayName(editor, items[i])}
							</figcaption>}
						</StageMedia>)}
						{flash && <div key={flash.n} className="x4r-picked" role="status">
							<ReviewIcon name={flash.flag === 'pick' ? 'pick' : flash.flag === 'reject' ? 'reject' : 'x'} size={22} />
							{flash.flag === 'pick' ? 'Pick' : flash.flag === 'reject' ? 'Reject' : 'Unflagged'}
						</div>}
						{finished && !flash && <div className="x4r-picked is-quiet" role="status">Last item · press Done</div>}
						{actual && <span className="x4r-zoomtag">100%</span>}
					</div>
					<button type="button" className="x4r-nav is-next" aria-label="Next (→)" disabled={index === items.length - 1} onClick={() => move(1)}><ReviewIcon name="chevron-right" size={18} /></button>
				</div>
				<div className="x4r-cull-meta">
					<span className="x4r-mono" title={getShapeSearchLabel(editor, item)}>{displayName(editor, item)}</span>
					<span className="x4r-rate" role="group" aria-label="Rating">
						{[1, 2, 3, 4, 5].map(value => <button key={value} type="button" aria-label={`${value} star${value > 1 ? 's' : ''}`}
							aria-pressed={mark.rating >= value} disabled={readOnly} onClick={() => rate(mark.rating === value ? 0 : value)}>★</button>)}
					</span>
					<span className="x4r-mono">{meta.size}{meta.ext && ` · ${meta.ext}`}</span>
				</div>
				<div className="x4r-cull-strip" aria-label="Items">
					{items.slice(stripStart, stripStart + 14).map((candidate, i) => <Thumb key={candidate.id} editor={editor} item={candidate}
						mark={marks[stripStart + i]} index={stripStart + i} current={stripStart + i === index} onSelect={() => visit(stripStart + i)} />)}
				</div>
			</>}
			<div className="x4r-cull-prog" role="img" aria-label={`${picks} picks, ${rejects} rejects of ${items.length}`}>
				<i style={{ width: `${100 * picks / items.length}%` }} />
				<i className="is-reject" style={{ width: `${100 * rejects / items.length}%` }} />
			</div>
		</div>

		<ReviewKeys keys={[
			[k('P'), 'pick'], [k('X'), 'reject'], [k('U'), 'clear'], [<>{k('1')}–{k('5')}</>, 'stars'],
			[k('←', '→'), 'move'], [k('Z'), '100%'], [k('Space'), 'compare with last pick'],
		]} />
	</div>
}

/* ---------------------------------------------------------------- Compare (images) */

const compareModes: { value: Layout; icon: ReviewIconName; key: string }[] = [
	{ value: 'Side by side', icon: 'columns', key: '' },
	{ value: 'Wipe', icon: 'wipe', key: 'W' },
	{ value: 'Overlay', icon: 'onion', key: 'O' },
	{ value: 'Difference', icon: 'diff', key: 'D' },
]

function zoomAt(view: View, factor: number, cx: number, cy: number): View {
	const s = Math.max(1, Math.min(16, view.s * factor))
	if (s === 1) return FIT
	const ratio = s / view.s
	return { s, x: cx - (cx - view.x) * ratio, y: cy - (cy - view.y) * ratio }
}

function Compare({ editor, items, onClose, stageTheme }: { editor: Editor; items: CompareItem[]; onClose: () => void; stageTheme: StageTheme }) {
	const [winner, setWinner] = useState(0)
	const [challenger, setChallenger] = useState(1)
	const [round, setRound] = useState(1)
	const [swapped, setSwapped] = useState(false)
	const [layout, setLayout] = useState<Layout>('Wipe')
	const [amount, setAmount] = useState(50)
	const [opacity, setOpacity] = useState(50)
	const [grey, setGrey] = useState(false)
	const [link, setLink] = useState(true)
	const [views, setViews] = useState<[View, View]>([FIT, FIT])
	const [flipToA, setFlipToA] = useState(false)
	const stage = useRef<HTMLDivElement>(null)
	const drag = useRef<{ id: number; side: number; x: number; y: number; start: [View, View] } | null>(null)
	const context = useMemo(() => contextName(editor, items), [editor, items])
	const marks = useMarks(editor, items)
	const allPicks = marks.every(mark => mark.flag === 'pick')
	const [left, right] = swapped ? [challenger, winner] : [winner, challenger]
	const a = items[left]
	const b = items[right]
	const stacked = layout !== 'Side by side'
	const shared = stacked || link
	const readOnly = editor.getIsReadonly()
	const rounds = items.length - 1

	useEffect(() => {
		const el = stage.current
		if (!el) return
		const onWheel = (event: WheelEvent) => {
			event.preventDefault()
			const figure = (event.target as Element).closest('[data-side]')
			const rect = (stacked ? el : figure ?? el).getBoundingClientRect()
			const side = Number((figure as HTMLElement | null)?.dataset.side ?? 0)
			const cx = event.clientX - (rect.left + rect.width / 2)
			const cy = event.clientY - (rect.top + rect.height / 2)
			const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0022))
			setViews(current => {
				const next = zoomAt(current[shared ? 0 : side], factor, cx, cy)
				return shared ? [next, next] : side ? [current[0], next] : [next, current[1]]
			})
		}
		el.addEventListener('wheel', onWheel, { passive: false })
		return () => el.removeEventListener('wheel', onWheel)
	}, [stacked, shared])

	const decide = (choice: 'a' | 'b' | 'both') => {
		if (readOnly) return
		const keepA = choice !== 'b'
		const keepB = choice !== 'a'
		writeFlags(editor, [[a, keepA ? 'pick' : 'reject'], [b, keepB ? 'pick' : 'reject']],
			choice === 'both' ? 'Keep both' : `Keep ${choice.toUpperCase()}`)
		const survivor = choice === 'b' ? right : left
		const next = Math.max(winner, challenger) + 1
		if (next >= items.length) { onClose(); return }
		setWinner(survivor)
		setChallenger(next)
		setSwapped(false)
		setRound(value => value + 1)
		setViews([FIT, FIT])
	}

	const zoom = views[0].s
	const sideView = (side: number) => views[shared ? 0 : side]
	const modeKey = (key: string) => compareModes.find(mode => mode.key === key)?.value

	return <div className="x4r-screen" tabIndex={-1} data-grey={grey}
		onKeyDown={event => {
			if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isField(event.target)) return
			const key = event.key.toLowerCase()
			if (key === ' ') { stopKeys(event); setFlipToA(true); return }
			if (event.shiftKey) return
			if (key === 'arrowleft') { stopKeys(event); decide('a') }
			else if (key === 'arrowright') { stopKeys(event); decide('b') }
			else if (key === 'arrowup') { stopKeys(event); decide('both') }
			else if (key === 's') { stopKeys(event); setSwapped(value => !value) }
			else if (key === 'g') { stopKeys(event); setGrey(value => !value) }
			else if (key === 'f' || key === '0') { stopKeys(event); setViews([FIT, FIT]) }
			else if (key === '=' || key === '+') { stopKeys(event); setViews(current => { const n = zoomAt(current[0], 1.35, 0, 0); return shared ? [n, n] : [n, zoomAt(current[1], 1.35, 0, 0)] }) }
			else if (key === '-') { stopKeys(event); setViews(current => { const n = zoomAt(current[0], 1 / 1.35, 0, 0); return shared ? [n, n] : [n, zoomAt(current[1], 1 / 1.35, 0, 0)] }) }
			else if (modeKey(key.toUpperCase())) { stopKeys(event); setLayout(modeKey(key.toUpperCase())!) }
		}}
		onKeyUp={event => { if (event.key === ' ') { stopKeys(event); setFlipToA(false) } }}>
		<div className="x4r-cap x4r-hdr-l">
			<CloseButton onClose={onClose} label="Close compare" />
			<DialogTitle className="x4r-label">Compare <small>{context}{allPicks ? ' · picks' : ''}</small></DialogTitle>
		</div>
		<div className="x4r-cap x4r-hdr-c">
			<ReviewSeg label="Comparison layout" value={layout} onChange={setLayout} options={compareModes.map(mode => ({
				value: mode.value, label: <><ReviewIcon name={mode.icon} size={14} />{mode.value}</>, title: mode.key ? `${mode.value} (${mode.key})` : mode.value,
			}))} />
		</div>
		<div className="x4r-cap x4r-hdr-r">
			<ReviewSwitch label="Link zoom & pan" checked={link} onChange={value => { setLink(value); if (value) setViews(current => [current[0], current[0]]) }} />
			<span className="x4r-vsep" />
			<button type="button" className="x4r-ib" aria-label="Swap A and B (S)" title="Swap A/B (S)" onClick={() => setSwapped(value => !value)}><ReviewIcon name="shuffle" size={17} /></button>
			<button type="button" className="x4r-ib" aria-label="Greyscale (G)" title="Greyscale (G)" aria-pressed={grey} onClick={() => setGrey(value => !value)}><ReviewIcon name="contrast" size={17} /></button>
			<span className="x4r-vsep" />
			<button type="button" className="x4r-zoomv" title="Fit (F)" aria-label="Zoom to fit" onClick={() => setViews([FIT, FIT])}>{zoom === 1 && sideView(1).s === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}</button>
			<span className="x4r-vsep" />
			<ReviewDimToggle isDark={stageTheme.isDark} onToggle={stageTheme.toggle} />
		</div>

		<div className="x4r-compare-body">
			<div ref={stage} className="x4r-compare-stage" data-layout={layout} data-zoomed={views[0].s > 1 || views[1].s > 1}
				onPointerDown={event => {
					if (event.button !== 0 || (event.target as Element).closest('.x4r-wipe, .x4r-overlay-ctl')) return
					const figure = (event.target as Element).closest('[data-side]') as HTMLElement | null
					event.currentTarget.setPointerCapture(event.pointerId)
					drag.current = { id: event.pointerId, side: Number(figure?.dataset.side ?? 0), x: event.clientX, y: event.clientY, start: views }
				}}
				onPointerMove={event => {
					const current = drag.current
					if (!current || current.id !== event.pointerId) return
					const dx = event.clientX - current.x
					const dy = event.clientY - current.y
					const moved = (view: View): View => view.s === 1 ? view : { ...view, x: view.x + dx, y: view.y + dy }
					setViews(shared ? [moved(current.start[0]), moved(current.start[0])]
						: current.side ? [current.start[0], moved(current.start[1])] : [moved(current.start[0]), current.start[1]])
				}}
				onDoubleClick={() => setViews([FIT, FIT])}
				onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
				<StageMedia editor={editor} item={a} view={sideView(0)} side={0} />
				<StageMedia editor={editor} item={b} view={sideView(1)} side={1} className="is-b" style={flipToA && stacked ? { visibility: 'hidden' }
					: layout === 'Wipe' ? { clipPath: `inset(0 0 0 ${amount}%)` }
						: layout === 'Overlay' ? { opacity: opacity / 100 } : undefined} />
				<span className="x4r-tag" style={{ left: 14 }}><b>A</b>{displayName(editor, a)}<span className="x4r-mono">{mediaMeta(editor, a).size}</span></span>
				{!(flipToA && stacked) && <span className="x4r-tag" style={{ right: 14 }}><b>B</b>{displayName(editor, b)}<span className="x4r-mono">{mediaMeta(editor, b).size}</span></span>}
				{layout === 'Wipe' && !flipToA && <div className="x4r-wipe" style={{ left: `${amount}%` }}
					onPointerDown={event => {
						event.stopPropagation()
						event.currentTarget.setPointerCapture(event.pointerId)
					}}
					onPointerMove={event => {
						if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
						const rect = stage.current!.getBoundingClientRect()
						setAmount(Math.max(0, Math.min(100, 100 * (event.clientX - rect.left) / rect.width)))
					}}>
					<i />
					<span className="x4r-knob"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 6 3 10l4 4M13 6l4 4-4 4" /></svg></span>
					<input type="range" className="x4r-sr" aria-label="Wipe position" min={0} max={100} value={Math.round(amount)} onChange={event => setAmount(event.target.valueAsNumber)} />
				</div>}
				{layout === 'Overlay' && <label className="x4r-overlay-ctl"><b>B</b><input type="range" min={0} max={100} value={opacity} aria-label="B opacity"
					onChange={event => setOpacity(event.target.valueAsNumber)} /><span className="x4r-mono">{opacity}%</span></label>}
				{flipToA && <span className="x4r-zoomtag">A</span>}
			</div>
			{!readOnly && <div className="x4r-decide" role="group" aria-label="Decide">
				<button type="button" className="x4r-btn is-decide" onClick={() => decide('a')}><kbd>←</kbd>Keep A</button>
				<button type="button" className="x4r-btn is-decide" onClick={() => decide('both')}>Keep both<kbd>↑</kbd></button>
				<button type="button" className="x4r-btn is-decide" onClick={() => decide('b')}>Keep B<kbd>→</kbd></button>
			</div>}
			<div className="x4r-round">
				{rounds > 1 ? <>
					<span>Round {round} of {rounds}</span>
					<span className="x4r-pips" aria-hidden="true">{Array.from({ length: rounds }, (_, i) => <i key={i} className={i + 1 < round ? 'is-done' : i + 1 === round ? 'is-cur' : undefined} />)}</span>
					<span>{items.length} candidates · winner stays in</span>
				</> : <span>Keep one, or keep both</span>}
			</div>
		</div>

		<ReviewKeys keys={[[k('W'), 'wipe'], [k('O'), 'overlay'], [k('S'), 'swap A/B'], [k('G'), 'greyscale'], [<>Hold {k('Space')}</>, 'flip to A']]} />
	</div>
}

/* ---------------------------------------------------------------- Compare takes (two videos) */

type TakeLayout = 'Side by side' | 'Wipe' | 'Overlay' | 'Difference'
const takeModes: { value: TakeLayout; icon: ReviewIconName }[] = [
	{ value: 'Side by side', icon: 'columns' }, { value: 'Wipe', icon: 'wipe' }, { value: 'Overlay', icon: 'onion' }, { value: 'Difference', icon: 'diff' },
]
const speeds = [0.25, 0.5, 1, 2] as const
const speedLabel = (rate: number) => rate === 0.25 ? '¼×' : rate === 0.5 ? '½×' : `${rate}×`

function Takes({ editor, items, onClose, stageTheme }: { editor: Editor; items: TLVideoShape[]; onClose: () => void; stageTheme: StageTheme }) {
	const [pair, setPair] = useState<[TLVideoShape, TLVideoShape]>([items[0], items[1]])
	const [a, b] = pair
	const aUrl = useMediaSource(editor, a)
	const bUrl = useMediaSource(editor, b)
	const va = useRef<HTMLVideoElement>(null)
	const vb = useRef<HTMLVideoElement>(null)
	const canvasA = useRef<HTMLCanvasElement>(null)
	const canvasB = useRef<HTMLCanvasElement>(null)
	const track = useRef<HTMLDivElement>(null)
	const [offset, setOffset] = useState(0)
	const [time, setTime] = useState(0)
	const [timeB, setTimeB] = useState(0)
	const [durA, setDurA] = useState(0)
	const [durB, setDurB] = useState(0)
	const [playing, setPlaying] = useState(false)
	const [linked, setLinked] = useState(true)
	const [loop, setLoop] = useState(true)
	const [layout, setLayout] = useState<TakeLayout>('Side by side')
	const [rate, setRate] = useState(1)
	const [muted, setMuted] = useState(true)
	const [solo, setSolo] = useState<'A' | 'B' | null>(null)
	const [amount, setAmount] = useState(50)
	const [hoverTime, setHoverTime] = useState<number | null>(null)
	const [status, setStatus] = useState('')
	const fps = useMeasuredFps(va, playing)
	const framesA = useFilmstrip(aUrl ?? null, durA, 16)
	const framesB = useFilmstrip(bUrl ?? null, durB, 16)
	const offsetSec = offset / fps
	const from = Math.min(0, offsetSec)
	const to = Math.max(durA, offsetSec + durB, 0.001)
	const pct = (t: number) => 100 * (t - from) / (to - from)
	const videos = useValue('board take candidates', () => editor.getCurrentPageShapes().filter((shape): shape is TLVideoShape => shape.type === 'video'), [editor])
	const baseName = (() => {
		const [na, nb] = [displayName(editor, a), displayName(editor, b)]
		let i = 0
		while (i < na.length && na[i] === nb[i]) i++
		const common = na.slice(0, i).replace(/[\s_\-.(]*(v|take)?\d*$/i, '').trim()
		return common.length >= 3 ? common : na
	})()
	const noteA = useMemo(() => {
		const notes = getReview(editor.getShape(a.id)).notes
		const i = notes.findIndex(note => time >= note.t - 0.35 && time <= (note.out ?? note.t) + 0.35)
		return i >= 0 ? { n: i + 1, text: notes[i].text || 'Drawing' } : null
	}, [editor, a.id, time])

	const sync = (force = false) => {
		const first = va.current
		const second = vb.current
		if (!linked || !first || !second || second.readyState < 1) return
		const target = first.currentTime - offset / fps
		const bounded = Math.max(0, Math.min(second.duration || 0, target))
		if (force || Math.abs(second.currentTime - bounded) > Math.max(0.04, 1.5 / fps)) second.currentTime = bounded
		if (!first.paused && target >= 0 && target < second.duration) { if (second.paused) void second.play().catch(() => {}) }
		else if (!second.paused) second.pause()
	}
	useEffect(() => {
		sync(true)
		if (!playing) return
		let frame = 0
		const tick = () => { sync(); frame = requestAnimationFrame(tick) }
		frame = requestAnimationFrame(tick)
		return () => cancelAnimationFrame(frame)
	}, [playing, linked, offset, fps, aUrl, bUrl])
	useEffect(() => {
		for (const video of [va.current, vb.current]) if (video) { video.playbackRate = rate; video.muted = muted }
	}, [rate, muted, aUrl, bUrl])

	const { seek: seekA, stepFrames: stepA } = useFrameAccurateVideo({
		videoRef: va,
		canvasRef: canvasA,
		url: aUrl ?? null,
		duration: durA,
		fps,
		playing,
		loop,
		rangeIn: null,
		rangeOut: null,
		onTime: (t) => setTime(t),
	})
	const { seek: seekB } = useFrameAccurateVideo({
		videoRef: vb,
		canvasRef: canvasB,
		url: bUrl ?? null,
		duration: durB,
		fps,
		playing,
		loop: false,
		rangeIn: null,
		rangeOut: null,
		onTime: (t) => setTimeB(t),
	})
	const seek = (t: number) => {
		seekA(t)
		if (linked) seekB(Math.max(0, t - offset / fps))
	}
	const step = (frames: number) => {
		stepA(frames, time)
		if (linked) {
			const rate = Math.round(fps) || 30
			const nextA = Math.max(0, Math.min(durA, (Math.round(time * rate) + frames + 0.001) / rate))
			seekB(Math.max(0, nextA - offset / fps))
		}
	}
	const toggle = () => {
		const video = va.current
		if (!video) return
		if (video.paused) void video.play().catch(() => setStatus('Could not play this take.'))
		else { video.pause(); vb.current?.pause() }
	}
	const keep = (which: 'A' | 'B') => {
		writeFlags(editor, [[a, which === 'A' ? 'pick' : 'reject'], [b, which === 'B' ? 'pick' : 'reject']], `Keep take ${which}`)
		onClose()
	}
	const fromPointer = (clientX: number) => {
		const rect = track.current!.getBoundingClientRect()
		return from + Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * (to - from)
	}
	const clamp = (value: number) => Math.max(-1000, Math.min(1000, value))
	const vid = (which: 'A' | 'B') => {
		const isA = which === 'A'
		const t = isA ? time : linked ? Math.max(0, time - offsetSec) : timeB
		const stacked = layout !== 'Side by side'
		return <div className={`x4r-vid is-${which.toLowerCase()}`}
			onClick={event => { if ((event.target as Element).tagName === 'VIDEO') toggle() }}
			style={!isA && layout === 'Wipe' ? { clipPath: `inset(0 0 0 ${amount}%)` }
				: !isA && layout === 'Overlay' ? { opacity: amount / 100 } : undefined}>
			{(isA ? aUrl : bUrl) ? <video ref={isA ? va : vb} src={(isA ? aUrl : bUrl)!} playsInline preload="auto" muted={muted}
				onLoadedMetadata={event => { const d = event.currentTarget.duration || 0; if (isA) setDurA(d); else setDurB(d); sync(true) }}
				onTimeUpdate={event => { if (isA) { setTime(event.currentTarget.currentTime); sync() } else setTimeB(event.currentTarget.currentTime) }}
				onEnded={isA ? () => { if (loop) { seek(0); void va.current?.play().catch(() => {}) } } : undefined}
				onPlay={isA ? () => { setPlaying(true); sync() } : undefined}
				onPause={isA ? () => { setPlaying(false); sync() } : undefined} />
				: <span className="x4r-media-status" role="status">{(isA ? aUrl : bUrl) === null ? 'Video unavailable' : 'Loading…'}</span>}
			<canvas ref={isA ? canvasA : canvasB} className="x4r-scrub-canvas" aria-hidden="true" />
			<span className="x4r-tc">{formatSmpte(t, fps)}<span>F {frameAt(t, fps)}</span></span>
			{isA && noteA && <span className={`x4r-note-chip${stacked ? ' is-stacked' : ''}`}><i>{noteA.n}</i>{noteA.text}</span>}
		</div>
	}

	const reviewTakeA = () => {
		onClose()
		editor.select(a.id)
		reviewingVideoAtom.set({ editor, id: a.id })
	}
	return <div className="x4r-screen" tabIndex={-1}
		onKeyDown={event => {
			if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isField(event.target)) return
			const key = event.key.toLowerCase()
			if (key === ' ') { if (event.target instanceof Element && event.target.closest('button')) return; stopKeys(event); toggle() }
			else if (key === 'arrowleft' || key === 'arrowright') { stopKeys(event); step((key === 'arrowleft' ? -1 : 1) * (event.shiftKey ? Math.round(fps) : 1)) }
			else if (key === '[' || key === ']') { stopKeys(event); setOffset(value => clamp(value + (key === '[' ? -1 : 1))) }
			else if (key === 'j') { stopKeys(event); va.current?.pause(); vb.current?.pause(); seek(time - 1) }
			else if (key === 'k') { stopKeys(event); va.current?.pause(); vb.current?.pause() }
			else if (key === 'l') {
				stopKeys(event)
				if (va.current?.paused) { setRate(1); toggle() }
				else setRate(value => value >= 2 ? 1 : value * 2)
			}
			else if (key === 'w') { stopKeys(event); setLayout(value => value === 'Wipe' ? 'Side by side' : 'Wipe') }
			else if (key === 'o') { stopKeys(event); setLayout(value => value === 'Overlay' ? 'Side by side' : 'Overlay') }
			else if (key === 'd') { stopKeys(event); setLayout(value => value === 'Difference' ? 'Side by side' : 'Difference') }
			else if ((key === 'a' || key === 'b') && !event.repeat) { stopKeys(event); setSolo(key === 'a' ? 'A' : 'B') }
		}}
		onKeyUp={event => { const key = event.key.toLowerCase(); if (key === 'a' || key === 'b') setSolo(null) }}>
		<div className="x4r-cap x4r-hdr-l">
			<CloseButton onClose={onClose} label="Close compare takes" />
			<DialogTitle className="x4r-label">{baseName} <small>2 takes</small></DialogTitle>
		</div>
		<div className="x4r-cap x4r-hdr-c">
			<div className="x4r-seg" role="group" aria-label="Review mode">
				<button type="button" aria-pressed={false} onClick={reviewTakeA}>Review</button>
				<button type="button" aria-pressed>Compare takes</button>
			</div>
		</div>
		<div className="x4r-cap x4r-hdr-r">
			<button type="button" className="x4r-tb" disabled={editor.getIsReadonly()} onClick={() => keep('A')}><ReviewIcon name="pick" size={15} />Keep A</button>
			<button type="button" className="x4r-tb" disabled={editor.getIsReadonly()} onClick={() => keep('B')}><ReviewIcon name="pick" size={15} />Keep B</button>
			<span className="x4r-vsep" />
			<ReviewDimToggle isDark={stageTheme.isDark} onToggle={stageTheme.toggle} />
		</div>

		<div className="x4r-takes-body">
			<div className="x4r-vlabs" data-layout={layout} data-solo={solo ?? undefined}>
				<div className="x4r-vlab"><b>A</b>Take 1<span className="x4r-mono">{getShapeSearchLabel(editor, a)}</span>
					{videos.length >= 2 && <Dropdown.Root modal={false}>
						<Dropdown.Trigger className="x4r-tb is-26">Change<ReviewIcon name="chevron-down" size={12} className="x4r-chev" /></Dropdown.Trigger>
						<Dropdown.Content className="board-control-menu is-dark-menu x4r-menu" align="start" sideOffset={6} collisionPadding={10}>
							{videos.map(video => <Dropdown.Item key={video.id} data-current={video.id === a.id}
								onSelect={() => {
									if (video.id === a.id) return
									setPair(video.id === b.id ? [b, a] : [video, b])
									setOffset(0); setDurA(0)
								}}>{getShapeSearchLabel(editor, video)}</Dropdown.Item>)}
						</Dropdown.Content>
					</Dropdown.Root>}
				</div>
				<div className="x4r-vlab"><b>B</b>Take 2<span className="x4r-mono">{getShapeSearchLabel(editor, b)}</span>
					{videos.length >= 2 && <Dropdown.Root modal={false}>
						<Dropdown.Trigger className="x4r-tb is-26">Change<ReviewIcon name="chevron-down" size={12} className="x4r-chev" /></Dropdown.Trigger>
						<Dropdown.Content className="board-control-menu is-dark-menu x4r-menu" align="start" sideOffset={6} collisionPadding={10}>
							{videos.map(video => <Dropdown.Item key={video.id} data-current={video.id === b.id}
								onSelect={() => {
									if (video.id === b.id) return
									setPair(video.id === a.id ? [b, a] : [a, video])
									setOffset(0); setDurB(0)
								}}>{getShapeSearchLabel(editor, video)}</Dropdown.Item>)}
						</Dropdown.Content>
					</Dropdown.Root>}
				</div>
			</div>
			<div className="x4r-vids" data-layout={layout} data-solo={solo ?? undefined}>
				{vid('A')}
				{vid('B')}
				{layout !== 'Side by side' && !solo && <>
					<span className="x4r-tag" style={{ left: 12 }}><b>A</b>{displayName(editor, a)}</span>
					<span className="x4r-tag" style={{ right: 12 }}><b>B</b>{displayName(editor, b)}</span>
				</>}
				{solo && <span className="x4r-tag" style={{ left: 12 }}><b>{solo}</b>Solo</span>}
				{layout === 'Wipe' && !solo && <div className="x4r-wipe" style={{ left: `${amount}%` }}
					onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
					onPointerMove={event => {
						if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
						const rect = event.currentTarget.parentElement!.getBoundingClientRect()
						setAmount(Math.max(0, Math.min(100, 100 * (event.clientX - rect.left) / rect.width)))
					}}>
					<i /><span className="x4r-knob"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 6 3 10l4 4M13 6l4 4-4 4" /></svg></span>
				</div>}
				{layout === 'Overlay' && !solo && <label className="x4r-overlay-ctl"><b>B</b><input type="range" min={0} max={100} value={amount} aria-label="B opacity"
					onChange={event => setAmount(event.target.valueAsNumber)} /><span className="x4r-mono">{amount}%</span></label>}
			</div>

			<div className="x4r-cap x4r-transport" role="toolbar" aria-label="Takes transport">
				<div>
					<button type="button" className="x4r-ib" aria-label="Previous frame (←)" onClick={() => step(-1)}><ReviewIcon name="step-back" size={17} /></button>
					<button type="button" className="x4r-ib is-play" aria-label={playing ? 'Pause both (Space)' : 'Play both (Space)'} onClick={toggle}><ReviewIcon name={playing ? 'pause' : 'play'} size={16} /></button>
					<button type="button" className="x4r-ib" aria-label="Next frame (→)" onClick={() => step(1)}><ReviewIcon name="step-forward" size={17} /></button>
					<span className="x4r-vsep" />
					<button type="button" className="x4r-ib" aria-label="Loop playback" title="Loop" aria-pressed={loop} onClick={() => setLoop(value => !value)}><ReviewIcon name="repeat" size={17} /></button>
					<button type="button" className="x4r-ib" aria-label="Play in sync" title="Link playback" aria-pressed={linked} onClick={() => { setLinked(value => !value) }}><ReviewIcon name="link" size={17} /></button>
					<span className="x4r-label is-quiet">{!linked ? 'Takes unlinked' : playing ? 'Playing in sync' : 'In sync'}</span>
				</div>
				<div>
					<ReviewSeg label="Takes layout" value={layout} onChange={setLayout} options={takeModes.map(mode => ({ value: mode.value, label: <><ReviewIcon name={mode.icon} size={14} />{mode.value}</> }))} />
					<span className="x4r-vsep" />
					<ReviewSeg label="Speed" value={String(rate)} onChange={value => setRate(Number(value))} options={speeds.map(speed => ({ value: String(speed), label: speedLabel(speed) }))} />
					<span className="x4r-vsep" />
					<button type="button" className="x4r-ib" aria-label="Notes and drawing on take A" title="Review take A" onClick={reviewTakeA}><ReviewIcon name="pen" size={17} /></button>
					<button type="button" className="x4r-ib" aria-label="Grab still of take A" title="Grab still to board" disabled={editor.getIsReadonly()} onClick={() => {
						if (va.current) void grabVideoStillToCanvas(editor, a, va.current, fps).then(ok => setStatus(ok ? 'Still added to the board' : 'Could not capture frame'))
					}}><ReviewIcon name="camera" size={17} /></button>
					<button type="button" className="x4r-ib" aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={!muted} onClick={() => setMuted(value => !value)}><ReviewIcon name={muted ? 'mute' : 'volume'} size={17} /></button>
				</div>
			</div>

			<div className="x4r-takes-tl">
				<div className="x4r-takes-scale" ref={track}
					onPointerDown={event => {
						if (event.button !== 0 || (event.target as Element).closest('.x4r-strip.is-b')) return
						event.currentTarget.setPointerCapture(event.pointerId)
						va.current?.pause()
						seek(fromPointer(event.clientX))
					}}
					onPointerMove={event => {
						const t = fromPointer(event.clientX)
						setHoverTime(t)
						if (event.currentTarget.hasPointerCapture(event.pointerId)) seek(t)
					}}
					onPointerLeave={() => setHoverTime(null)}>
					<Ruler from={from} to={to} fps={fps} />
					{(['A', 'B'] as const).map(which => {
						const isA = which === 'A'
						const start = isA ? 0 : offsetSec
						const length = isA ? durA : durB
						const frames = isA ? framesA : framesB
						return <div key={which} className={`x4r-strip is-${which.toLowerCase()}`} style={{ left: `${pct(start)}%`, width: `${100 * length / (to - from)}%` }}
							title={isA ? undefined : 'Drag to line up B'}
							onPointerDown={isA ? undefined : event => {
								if (event.button !== 0) return
								event.stopPropagation()
								const rect = track.current!.getBoundingClientRect()
								const startX = event.clientX
								const startOffset = offset
								const secondsPerPx = (to - from) / rect.width
								const el = event.currentTarget
								el.setPointerCapture(event.pointerId)
								const onMove = (move: PointerEvent) => setOffset(clamp(Math.round(startOffset + (move.clientX - startX) * secondsPerPx * fps)))
								const onUp = () => { el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp); sync(true) }
								el.addEventListener('pointermove', onMove)
								el.addEventListener('pointerup', onUp)
								el.addEventListener('pointercancel', onUp)
							}}>
							{frames.map((frame, i) => <img key={i} src={frame} alt="" draggable={false} />)}
						</div>
					})}
					{hoverTime !== null && Math.abs(pct(hoverTime) - pct(time)) > 1.8 && <>
						<span className="x4r-ghost-head" style={{ left: `${pct(hoverTime)}%` }} />
						<span className="x4r-ghost-label" style={{ left: `clamp(5.5em, ${pct(hoverTime)}%, 100% - 5.5em)` }}>{formatShortTimecode(Math.max(0, hoverTime), fps)} · F{frameAt(Math.max(0, hoverTime), fps)}</span>
					</>}
					<span className="x4r-head" style={{ left: `${pct(time)}%` }} />
					<span className="x4r-head-label" style={{ left: `clamp(6.5em, ${pct(time)}%, 100% - 6.5em)` }}>{formatShortTimecode(time, fps)} · F{frameAt(time, fps)}</span>
				</div>
				<span className="x4r-tn is-a" aria-hidden="true"><b>A</b></span>
				<span className="x4r-tn is-b" aria-hidden="true"><b>B</b></span>
				<div className="x4r-offset">
					B starts
					<span className="x4r-stepper">
						<button type="button" aria-label="Nudge B earlier ([)" onClick={() => setOffset(value => clamp(value - 1))}><ReviewIcon name="minus" size={12} /></button>
						<span>{offset >= 0 ? '+' : '−'}{Math.abs(offset)} f</span>
						<button type="button" aria-label="Nudge B later (])" onClick={() => setOffset(value => clamp(value + 1))}><ReviewIcon name="plus" size={12} /></button>
					</span>
					after A · drag the B strip to line up a beat
					{status && <span className="x4r-status" role="status">{status}</span>}
				</div>
			</div>
		</div>

		<ReviewKeys keys={[[k('Space'), 'play both'], [k('←', '→'), '1 frame'], [k('[', ']'), 'nudge B'], [k('W'), 'wipe'], [<>Hold {k('A')} or {k('B')}</>, 'solo']]} />
	</div>
}
