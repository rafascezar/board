// Right side panel (Explo_04 layers.html + sb-outline.html): Outline · Layers · Similar tabs in a
// pill segment, Search as its own icon button, close. Layers is a tree (frames, groups and piles
// collapse with a count) of 36px rows with thumbnails and mono type tags, an eye (hide) and lock per
// row, drag to reorder with an ink drop line, and the order bar in the footer.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
	getIndexAbove, getIndexBelow, getIndexBetween, useValue,
	type Editor, type IndexKey, type TLAssetId, type TLImageShape, type TLParentId, type TLShape, type TLShapeId,
} from 'tldraw'
import {
	ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, ChevronDown, ChevronRight, Eye, EyeOff, Film, Frame, GripVertical, Group,
	Highlighter, Image, Layers, Link2, Lock, Minus, MoveUpRight, PenLine, Search, Shapes, Sparkles, StickyNote, Tag, Type, Unlock, X,
} from 'lucide-react'
import {
	addTagToShapes, autoTagShapesOffline, findDuplicateImages, findSimilarImages,
	getShapeSearchLabel, getShapeTags, removeTagFromShapes, searchBoardShapes,
	type DuplicateGroup, type SimilarMatch,
} from './boardDelight'
import { getViewpointIds, goToViewpoint, MAX_VIEWPOINTS, useActiveViewpoint, useViewpointIds } from './boardViewpoints'
import { getPile } from './boardPiles'

export type SidePanelTab = 'outline' | 'layers' | 'search' | 'similar'
type LayerFilter = 'all' | 'image' | 'video' | 'link' | 'frame' | 'note'
const LAYER_FILTERS: { id: Exclude<LayerFilter, 'all'>; label: string; match: (shape: TLShape) => boolean }[] = [
	{ id: 'image', label: 'Images', match: (s) => s.type === 'image' },
	{ id: 'video', label: 'Video', match: (s) => s.type === 'video' },
	{ id: 'link', label: 'Links', match: (s) => s.type === 'board-link' || s.type === 'bookmark' || s.type === 'embed' },
	{ id: 'frame', label: 'Frames', match: (s) => s.type === 'frame' },
	{ id: 'note', label: 'Notes', match: (s) => s.type === 'note' || s.type === 'text' },
]
const MAX_ROWS = 400
/** Opacity a hidden item keeps on the canvas, so it can still be found and shown again. */
const HIDDEN_OPACITY = 0.2

/* ---------- Row content ---------- */

function ShapeIcon({ shape }: { shape: TLShape }) {
	const size = 13
	switch (shape.type) {
		case 'image': return <Image size={size} />
		case 'video': return <Film size={size} />
		case 'frame': return <Frame size={size} />
		case 'board-link': case 'bookmark': case 'embed': return <Link2 size={size} />
		case 'note': return <StickyNote size={size} />
		case 'text': return <Type size={size} />
		case 'geo': return <Shapes size={size} />
		case 'arrow': return <MoveUpRight size={size} />
		case 'line': return <Minus size={size} />
		case 'draw': return <PenLine size={size} />
		case 'highlight': return <Highlighter size={size} />
		case 'group': return getPile(shape) ? <Layers size={size} /> : <Group size={size} />
		default: return <Layers size={size} />
	}
}

function typeTag(editor: Editor, shape: TLShape): string {
	switch (shape.type) {
		case 'image': {
			const assetId = (shape.props as { assetId?: TLAssetId | null }).assetId
			const asset = assetId ? editor.getAsset(assetId) : undefined
			const props = asset?.props as { mimeType?: string | null; isAnimated?: boolean } | undefined
			return props?.mimeType === 'image/gif' || props?.isAnimated ? 'GIF' : 'IMG'
		}
		case 'video': return 'VIDEO'
		case 'note': return 'NOTE'
		case 'text': return 'TEXT'
		case 'board-link': case 'bookmark': case 'embed': return 'LINK'
		case 'draw': case 'highlight': return 'DRAW'
		case 'arrow': return 'ARROW'
		case 'line': return 'LINE'
		case 'geo': return 'SHAPE'
		case 'frame': return 'FRAME'
		case 'group': return getPile(shape) ? 'PILE' : 'GROUP'
		default: return String((shape as { type: string }).type).slice(0, 5).toUpperCase()
	}
}

const thumbCache = new Map<string, Promise<string | null>>()
function useThumbUrl(editor: Editor, shape: TLShape | undefined) {
	const assetId = shape?.type === 'image' ? (shape.props as { assetId?: TLAssetId | null }).assetId ?? null : null
	const hydratedAt = useValue('layer thumb hydrated', () => {
		const asset = assetId ? editor.getAsset(assetId) : undefined
		return (asset?.meta as { boardHydratedAt?: number } | undefined)?.boardHydratedAt ?? 0
	}, [editor, assetId])
	const width = shape ? (shape.props as { w?: number }).w || 400 : 400
	const [url, setUrl] = useState<string | null>(null)
	useEffect(() => {
		if (!assetId) { setUrl(null); return }
		let live = true
		const cacheKey = `${assetId}:${hydratedAt}`
		let pending = thumbCache.get(cacheKey)
		if (!pending) {
			pending = editor.resolveAssetUrl(assetId, { screenScale: Math.min(1, 96 / width), dpr: 1 })
				.then((resolved) => {
					if (!resolved) thumbCache.delete(cacheKey)
					return resolved
				})
				.catch(() => {
					thumbCache.delete(cacheKey)
					return null
				})
			thumbCache.set(cacheKey, pending)
		}
		void pending.then((value) => { if (live) setUrl(value) })
		return () => { live = false }
	}, [editor, assetId, width, hydratedAt])
	return url
}

function Thumb({ editor, shape, className = 'o4-th' }: { editor: Editor; shape: TLShape; className?: string }) {
	const url = useThumbUrl(editor, shape)
	if (url) return <span className={className} style={{ backgroundImage: `url("${url}")` }} aria-hidden="true" />
	return <span className="o4-ic" aria-hidden="true"><ShapeIcon shape={shape} /></span>
}

const isHidden = (shape: TLShape) => typeof (shape.meta as { boardHidden?: unknown }).boardHidden === 'number'

/* ---------- Tree ---------- */

type Row = { shape: TLShape; depth: number; container: boolean; count: number; expanded: boolean }

const isContainer = (shape: TLShape) => shape.type === 'frame' || shape.type === 'group'

/** Front-to-back rows. Containers collapse; they open by default when they hold the selection. */
function buildRows(
	editor: Editor,
	filter: LayerFilter,
	overrides: Record<string, boolean>,
	selected: Set<TLShapeId>,
): Row[] {
	const rows: Row[] = []
	if (filter !== 'all') {
		const match = LAYER_FILTERS.find((f) => f.id === filter)!.match
		for (const shape of [...editor.getCurrentPageShapesSorted()].reverse()) {
			if (!match(shape)) continue
			rows.push({ shape, depth: 0, container: false, count: 0, expanded: false })
			if (rows.length >= MAX_ROWS) break
		}
		return rows
	}
	const holdsSelection = new Set<TLShapeId>()
	for (const id of selected) for (const ancestor of editor.getShapeAncestors(id)) holdsSelection.add(ancestor.id)
	const visit = (parentId: TLParentId, depth: number) => {
		const ids = editor.getSortedChildIdsForParent(parentId)
		for (let i = ids.length - 1; i >= 0 && rows.length < MAX_ROWS; i--) {
			const shape = editor.getShape(ids[i])
			if (!shape) continue
			const container = isContainer(shape)
			const count = container ? editor.getSortedChildIdsForParent(shape.id).length : 0
			const expanded = container && count > 0 && (overrides[shape.id] ?? holdsSelection.has(shape.id))
			rows.push({ shape, depth, container: container && count > 0, count, expanded })
			if (expanded) visit(shape.id, depth + 1)
		}
	}
	visit(editor.getCurrentPageId(), 0)
	return rows
}

/* ---------- Panel ---------- */

export function BoardSidePanel({
	editor,
	tab,
	onTabChange,
	onClose,
}: {
	editor: Editor
	tab: SidePanelTab
	onTabChange: (tab: SidePanelTab) => void
	onClose: () => void
}) {
	const tabs: [SidePanelTab, string][] = [['outline', 'Outline'], ['layers', 'Layers'], ['similar', 'Similar']]
	return (
		<aside className="board-side-panel o4-panel" data-tab={tab} aria-label="Board inspector">
			<header className="o4-panel-top">
				<div className="o4-seg" role="tablist" aria-label="Panel">
					{tabs.map(([id, label]) => (
						<button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => onTabChange(id)}>{label}</button>
					))}
				</div>
				<button type="button" className="o4-ib" aria-pressed={tab === 'search'} aria-label="Search & tags" title="Search & tags (Ctrl+K)"
					onClick={() => onTabChange(tab === 'search' ? 'layers' : 'search')}><Search size={16} /></button>
				<button type="button" className="o4-ib" onClick={onClose} aria-label="Close panel" title="Close"><X size={16} /></button>
			</header>
			{tab === 'outline' && <OutlineTab editor={editor} />}
			{tab === 'layers' && <LayersTab editor={editor} />}
			{tab === 'search' && <SearchTab editor={editor} />}
			{tab === 'similar' && <SimilarTab editor={editor} />}
		</aside>
	)
}

function useSelection(editor: Editor) {
	const selectedIds = useValue('side panel selected', () => editor.getSelectedShapeIds(), [editor])
	return { selectedIds, selectedSet: useMemo(() => new Set(selectedIds), [selectedIds]) }
}

function focusShape(editor: Editor, id: TLShapeId) {
	editor.select(id)
	const bounds = editor.getShapePageBounds(id)
	if (bounds) editor.zoomToBounds(bounds, { inset: 120, animation: { duration: 220 } })
	editor.focus()
}

/** Plain click selects and flies to it; Shift/⌘/Ctrl click adds or removes it from the selection. */
function clickRow(editor: Editor, id: TLShapeId, event: React.MouseEvent) {
	if (event.shiftKey || event.metaKey || event.ctrlKey) {
		const current = editor.getSelectedShapeIds()
		editor.setSelectedShapes(current.includes(id) ? current.filter((s) => s !== id) : [...current, id])
		editor.focus()
		return
	}
	focusShape(editor, id)
}

function toggleLock(editor: Editor, shape: TLShape) {
	editor.markHistoryStoppingPoint(shape.isLocked ? 'Unlock' : 'Lock')
	editor.updateShape({ id: shape.id, type: shape.type, isLocked: !shape.isLocked })
}

/** Hide dims an item to a ghost on the canvas (its own opacity is kept in meta and restored on show). */
function toggleHidden(editor: Editor, shape: TLShape) {
	const stored = (shape.meta as { boardHidden?: unknown }).boardHidden
	editor.markHistoryStoppingPoint(typeof stored === 'number' ? 'Show' : 'Hide')
	if (typeof stored === 'number') editor.updateShape({ id: shape.id, type: shape.type, opacity: stored, meta: { boardHidden: null } })
	else editor.updateShape({ id: shape.id, type: shape.type, opacity: HIDDEN_OPACITY, meta: { boardHidden: shape.opacity } })
}

function RowActions({ editor, shape, readOnly }: { editor: Editor; shape: TLShape; readOnly: boolean }) {
	const hidden = isHidden(shape)
	if (readOnly) return null
	return (
		<span className="o4-acts">
			<button type="button" className={hidden ? 'is-on' : undefined} aria-label={hidden ? 'Show' : 'Hide'} title={hidden ? 'Show' : 'Hide'}
				onClick={(event) => { event.stopPropagation(); toggleHidden(editor, shape) }}>{hidden ? <EyeOff size={14} /> : <Eye size={14} />}</button>
			<button type="button" className={shape.isLocked ? 'is-on' : undefined} aria-label={shape.isLocked ? 'Unlock' : 'Lock'} title={shape.isLocked ? 'Unlock' : 'Lock'}
				onClick={(event) => { event.stopPropagation(); toggleLock(editor, shape) }}>{shape.isLocked ? <Lock size={14} /> : <Unlock size={14} />}</button>
		</span>
	)
}

/* ---------- Layers ---------- */

function LayersTab({ editor }: { editor: Editor }) {
	const [filter, setFilter] = useState<LayerFilter>('all')
	const [overrides, setOverrides] = useState<Record<string, boolean>>({})
	const [drag, setDrag] = useState<{ id: TLShapeId; gap: number; top: number; depth: number } | null>(null)
	const listRef = useRef<HTMLUListElement>(null)
	const prevTopsRef = useRef(new Map<string, number>())
	const justDraggedRef = useRef(false)
	const isDraggingRef = useRef(false)
	const { selectedIds, selectedSet } = useSelection(editor)
	const readOnly = useValue('side panel read only', () => editor.getIsReadonly(), [editor])

	const counts = useValue('layer filter counts', () => {
		const shapes = editor.getCurrentPageShapes()
		return { all: shapes.length, ...Object.fromEntries(LAYER_FILTERS.map((f) => [f.id, shapes.filter(f.match).length])) } as Record<LayerFilter, number>
	}, [editor])
	const presentFilters = LAYER_FILTERS.filter((f) => counts[f.id] > 0)
	const activeFilter: LayerFilter = filter !== 'all' && counts[filter] > 0 ? filter : 'all'

	const rows = useValue('layer rows', () => buildRows(editor, activeFilter, overrides, selectedSet), [editor, activeFilter, overrides, selectedSet])
	const orderSignature = rows.map((r) => r.shape.id).join(',')

	// FLIP: rows glide to their new places after Front/Up/Down/Back, undo, or a drop.
	useLayoutEffect(() => {
		const list = listRef.current
		if (!list || isDraggingRef.current) return
		const items = Array.from(list.querySelectorAll<HTMLLIElement>(':scope > li[data-layer-id]'))
		const nextTops = new Map<string, number>()
		for (const el of items) nextTops.set(el.dataset.layerId!, el.getBoundingClientRect().top)
		const prevTops = prevTopsRef.current
		prevTopsRef.current = nextTops
		if (!prevTops.size || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
		const animated: HTMLLIElement[] = []
		for (const el of items) {
			const oldTop = prevTops.get(el.dataset.layerId!)
			const newTop = nextTops.get(el.dataset.layerId!)
			if (oldTop === undefined || newTop === undefined) continue
			const delta = oldTop - newTop
			if (Math.abs(delta) > 0.5 && Math.abs(delta) < 600) {
				el.style.transition = 'none'
				el.style.transform = `translate3d(0, ${Math.round(delta)}px, 0)`
				animated.push(el)
			}
		}
		if (!animated.length) return
		void list.offsetHeight
		for (const el of animated) {
			el.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)'
			el.style.transform = ''
			el.addEventListener('transitionend', () => { el.style.transition = '' }, { once: true })
		}
	}, [orderSignature])
	useEffect(() => { prevTopsRef.current.clear() }, [activeFilter])

	/** Move `moved` so it lands at gap `gap` of the visible list, among its own siblings. */
	const reorderToGap = (moved: TLShape, fromIndex: number, gap: number) => {
		if (readOnly) return
		const remaining = rows.map((r) => r.shape).filter((s) => s.id !== moved.id)
		const toIndex = gap > fromIndex ? gap - 1 : gap
		let above: TLShape | undefined
		for (let i = Math.min(toIndex - 1, remaining.length - 1); i >= 0; i--) {
			if (remaining[i].parentId === moved.parentId) { above = remaining[i]; break }
		}
		let below: TLShape | undefined
		for (let i = Math.max(0, toIndex); i < remaining.length; i++) {
			if (remaining[i].parentId === moved.parentId) { below = remaining[i]; break }
		}
		let nextIndex: IndexKey | null = null
		try {
			// The list runs front-to-back, so the row below has the lower tldraw index.
			if (below && above) nextIndex = getIndexBetween(below.index, above.index)
			else if (above) nextIndex = getIndexBelow(above.index)
			else if (below) nextIndex = getIndexAbove(below.index)
		} catch {
			nextIndex = null
		}
		if (!nextIndex || nextIndex === moved.index) return
		editor.markHistoryStoppingPoint('Reorder layer')
		editor.updateShape({ id: moved.id, type: moved.type, index: nextIndex })
	}

	const startDrag = (event: React.PointerEvent<HTMLLIElement>, row: Row, fromIndex: number) => {
		if (readOnly || event.button !== 0 || rows.length < 2 || activeFilter !== 'all') return
		if ((event.target as Element).closest('.o4-acts, .o4-tw')) return
		const rowEl = event.currentTarget
		const listEl = listRef.current
		if (!listEl) return
		const scroller = listEl.closest('.o4-scroll') as HTMLElement | null
		const listTop = () => listEl.getBoundingClientRect().top
		// Row midpoints in list space, measured once (rows don't move while dragging).
		const base = listTop()
		const slots = Array.from(listEl.querySelectorAll<HTMLLIElement>(':scope > li[data-layer-id]')).map((el) => {
			const r = el.getBoundingClientRect()
			return { top: r.top - base, bottom: r.bottom - base }
		})
		const startY = event.clientY
		const startScroll = scroller?.scrollTop ?? 0
		let active = false
		let shown = false
		let gap = fromIndex
		let raf = 0
		let lastY = startY

		const update = (clientY: number) => {
			lastY = clientY
			const scrollDelta = (scroller?.scrollTop ?? 0) - startScroll
			const dy = clientY - startY + scrollDelta
			if (!active && Math.abs(dy) < 4) return
			if (!active) {
				active = true
				isDraggingRef.current = true
				justDraggedRef.current = true
				document.body.style.userSelect = 'none'
				rowEl.classList.add('is-lift')
			}
			rowEl.style.transform = `translate3d(6px, ${Math.round(dy)}px, 0) rotate(-0.6deg)`
			const y = clientY - listTop()
			let next = slots.length
			for (let i = 0; i < slots.length; i++) {
				if (y < (slots[i].top + slots[i].bottom) / 2) { next = i; break }
			}
			if (next !== gap || !shown) {
				shown = true
				gap = next
				const top = gap < slots.length ? slots[gap].top : slots[slots.length - 1].bottom
				setDrag({ id: row.shape.id, gap, top, depth: row.depth })
			}
		}
		const tick = () => {
			if (active && scroller) {
				const r = scroller.getBoundingClientRect()
				const edge = 36
				const speed = lastY < r.top + edge ? -Math.ceil(((r.top + edge - lastY) / edge) * 9)
					: lastY > r.bottom - edge ? Math.ceil(((lastY - (r.bottom - edge)) / edge) * 9) : 0
				if (speed) { scroller.scrollTop += speed; update(lastY) }
			}
			raf = requestAnimationFrame(tick)
		}
		raf = requestAnimationFrame(tick)
		const onMove = (e: PointerEvent) => update(e.clientY)
		const finish = (cancelled: boolean) => {
			cancelAnimationFrame(raf)
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onCancel)
			document.body.style.userSelect = ''
			if (!active) return
			isDraggingRef.current = false
			rowEl.classList.remove('is-lift')
			rowEl.style.transform = ''
			setDrag(null)
			if (!cancelled && gap !== fromIndex && gap !== fromIndex + 1) reorderToGap(row.shape, fromIndex, gap)
			window.setTimeout(() => { justDraggedRef.current = false }, 50)
		}
		const onUp = () => finish(false)
		const onCancel = () => finish(true)
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onCancel)
	}

	const order = (label: string, run: (ids: TLShapeId[]) => void) => {
		editor.markHistoryStoppingPoint(label)
		run(selectedIds)
		editor.focus()
	}
	const canOrder = selectedIds.length > 0 && !readOnly

	return (
		<>
			<div className="o4-chips" role="toolbar" aria-label="Filter layers">
				{([{ id: 'all', label: 'All' } as const, ...presentFilters]).map((f) => (
					<button key={f.id} type="button" className="o4-chip" aria-pressed={activeFilter === f.id} onClick={() => setFilter(f.id)}>
						{f.label} <span className="o4-n">{counts[f.id]}</span>
					</button>
				))}
			</div>
			<div className="o4-scroll" role="tabpanel" aria-label="Layers">
				<ul ref={listRef} className="o4-tree">
					{rows.map((row, index) => {
						const { shape, depth } = row
						const selected = selectedSet.has(shape.id)
						const className = [
							'o4-lrow',
							row.container && 'is-group',
							selected && 'is-sel',
							isHidden(shape) && 'is-hidden',
							shape.isLocked && 'is-locked',
						].filter(Boolean).join(' ')
						return (
							<li key={shape.id} data-layer-id={shape.id} className={className} style={{ '--depth': depth } as CSSProperties}
								onPointerDown={(e) => startDrag(e, row, index)}
								onClick={(e) => { if (!justDraggedRef.current) clickRow(editor, shape.id, e) }}>
								{!readOnly && rows.length > 1 && activeFilter === 'all' && <span className="o4-grip" aria-hidden="true"><GripVertical size={12} /></span>}
								{row.container ? (
									<button type="button" className="o4-tw" aria-label={row.expanded ? 'Collapse' : 'Expand'} aria-expanded={row.expanded}
										onClick={(e) => { e.stopPropagation(); setOverrides((o) => ({ ...o, [shape.id]: !row.expanded })) }}>
										{row.expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
									</button>
								) : null}
								{row.container ? <span className="o4-gi" aria-hidden="true"><ShapeIcon shape={shape} /></span> : <Thumb editor={editor} shape={shape} />}
								<button type="button" className="o4-nm">{getShapeSearchLabel(editor, shape)}</button>
								{row.container ? <span className="o4-n">{row.count}</span> : <span className="o4-meta">{typeTag(editor, shape)}</span>}
								<RowActions editor={editor} shape={shape} readOnly={readOnly} />
							</li>
						)
					})}
					{drag && <li className="o4-drop-line" aria-hidden="true" style={{ top: drag.top, '--depth': drag.depth } as CSSProperties} />}
					{rows.length === 0 && <li className="o4-empty">No matching items on this page.</li>}
				</ul>
			</div>
			<footer className="o4-foot">
				<button type="button" disabled={!canOrder} title="Bring to front" onClick={() => order('Bring to front', (ids) => editor.bringToFront(ids))}><ArrowUpToLine size={14} />Front</button>
				<button type="button" disabled={!canOrder} title="Move up one layer" onClick={() => order('Bring forward', (ids) => editor.bringForward(ids))}><ArrowUp size={14} />Up</button>
				<button type="button" disabled={!canOrder} title="Move down one layer" onClick={() => order('Send backward', (ids) => editor.sendBackward(ids))}><ArrowDown size={14} />Down</button>
				<button type="button" disabled={!canOrder} title="Send to back" onClick={() => order('Send to back', (ids) => editor.sendToBack(ids))}><ArrowDownToLine size={14} />Back</button>
				<span className="o4-n">{selectedIds.length ? `${selectedIds.length} selected` : `${counts.all} items`}</span>
			</footer>
		</>
	)
}

/* ---------- Outline ---------- */

function frameDot(editor: Editor, shape: TLShape): string | undefined {
	if ((shape.meta as { boardFrameFill?: unknown }).boardFrameFill !== 'tint') return undefined
	const colors = editor.getCurrentTheme().colors[editor.getColorMode()] as unknown as Record<string, { solid?: string }>
	return colors[(shape.props as { color?: string }).color ?? '']?.solid
}

function OutlineTab({ editor }: { editor: Editor }) {
	const [overrides, setOverrides] = useState<Record<string, boolean>>({})
	const { selectedSet } = useSelection(editor)
	const readOnly = useValue('outline read only', () => editor.getIsReadonly(), [editor])
	const viewpoints = useViewpointIds(editor)
	const active = useActiveViewpoint(editor, viewpoints)
	const data = useValue('outline', () => {
		const sectionIds = getViewpointIds(editor, Infinity)
		const sectionSet = new Set<string>(sectionIds)
		const loose = editor.getSortedChildIdsForParent(editor.getCurrentPageId()).filter((id) => !sectionSet.has(id))
		const holds = new Set<TLShapeId>()
		for (const id of selectedSet) for (const a of editor.getShapeAncestors(id)) holds.add(a.id)
		const sections = sectionIds.map((id) => {
			const shape = editor.getShape(id)!
			const childIds = editor.getSortedChildIdsForParent(id)
			const expanded = overrides[id] ?? holds.has(id)
			const children = expanded ? [...childIds].reverse().map((cid) => editor.getShape(cid)!).filter(Boolean) : []
			return { shape, count: childIds.length, expanded, children, dot: frameDot(editor, shape) }
		})
		return { sections, loose }
	}, [editor, overrides, selectedSet])

	const childCount = (shape: TLShape) => (isContainer(shape) ? editor.getSortedChildIdsForParent(shape.id).length : 0)

	return (
		<div className="o4-scroll o4-outline" role="tabpanel" aria-label="Outline">
			<ul className="o4-tree">
				{data.sections.map(({ shape, count, expanded, children, dot }) => (
					<Fragment key={shape.id}>
						<li className={`o4-lrow${selectedSet.has(shape.id) ? ' is-sel' : ''}${isHidden(shape) ? ' is-hidden' : ''}${shape.isLocked ? ' is-locked' : ''}`}
							onClick={(e) => {
								if (e.shiftKey || e.metaKey || e.ctrlKey) return clickRow(editor, shape.id, e)
								editor.select(shape.id); goToViewpoint(editor, shape.id); editor.focus()
							}}>
							<button type="button" className="o4-tw" aria-label={expanded ? 'Collapse' : 'Expand'} aria-expanded={expanded}
								onClick={(e) => { e.stopPropagation(); setOverrides((o) => ({ ...o, [shape.id]: !expanded })) }}>
								{expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
							</button>
							<i className="o4-dot" style={dot ? { background: dot } : undefined} aria-hidden="true" />
							<button type="button" className="o4-nm">{(shape.props as { name?: string }).name?.trim() || 'Frame'}</button>
							<span className="o4-n">{count}</span>
							<RowActions editor={editor} shape={shape} readOnly={readOnly} />
						</li>
						{children.map((child) => (
							<li key={child.id} className={`o4-lrow${selectedSet.has(child.id) ? ' is-sel' : ''}${isHidden(child) ? ' is-hidden' : ''}${child.isLocked ? ' is-locked' : ''}`}
								style={{ '--depth': 1 } as CSSProperties} onClick={(e) => clickRow(editor, child.id, e)}>
								<Thumb editor={editor} shape={child} />
								<button type="button" className="o4-nm">{getShapeSearchLabel(editor, child)}</button>
								{isContainer(child) && <span className="o4-n">{childCount(child)}</span>}
								<RowActions editor={editor} shape={child} readOnly={readOnly} />
							</li>
						))}
					</Fragment>
				))}
				{data.loose.length > 0 && (
					<li className="o4-lrow is-loose" onClick={() => { editor.setSelectedShapes(data.loose.filter((id) => !editor.isShapeOrAncestorLocked(id))); editor.focus() }}
						title="Select everything that isn't in a frame">
						<span className="o4-tw" aria-hidden="true" />
						<span className="o4-ic" aria-hidden="true"><Image size={13} /></span>
						<button type="button" className="o4-nm">Loose on the board</button>
						<span className="o4-n">{data.loose.length}</span>
					</li>
				)}
				{data.sections.length === 0 && data.loose.length === 0 && <li className="o4-empty">This page is empty.</li>}
			</ul>

			<h5 className="o4-h5">Viewpoints <span><kbd>0</kbd><kbd>1</kbd>–<kbd>9</kbd> jump</span></h5>
			{viewpoints.length === 0 && <p className="o4-empty">Add a frame to make a viewpoint.</p>}
			{viewpoints.length > 0 && (
				<ul className="o4-tree">
					<li className={`o4-vrow${active === 'overview' ? ' is-active' : ''}`} onClick={() => { goToViewpoint(editor, 'overview'); editor.focus() }}>
						<OverviewThumb editor={editor} ids={viewpoints} />
						<button type="button" className="o4-nm">Overview</button><kbd>0</kbd>
					</li>
					{viewpoints.slice(0, MAX_VIEWPOINTS).map((id, i) => {
						const shape = editor.getShape(id)
						if (!shape) return null
						return (
							<li key={id} className={`o4-vrow${active === id ? ' is-active' : ''}`} onClick={() => { goToViewpoint(editor, id); editor.focus() }}>
								<ViewpointThumb editor={editor} frameId={id} />
								<button type="button" className="o4-nm">{(shape.props as { name?: string }).name?.trim() || 'Frame'}</button><kbd>{i + 1}</kbd>
							</li>
						)
					})}
				</ul>
			)}
		</div>
	)
}

function ViewpointThumb({ editor, frameId }: { editor: Editor; frameId: TLShapeId }) {
	const firstImage = useValue('viewpoint thumb', () => {
		const stack = [...editor.getSortedChildIdsForParent(frameId)]
		while (stack.length) {
			const shape = editor.getShape(stack.shift()!)
			if (shape?.type === 'image') return shape
			if (shape && isContainer(shape)) stack.push(...editor.getSortedChildIdsForParent(shape.id))
		}
		return undefined
	}, [editor, frameId])
	const url = useThumbUrl(editor, firstImage)
	return <span className="o4-vth" style={url ? { backgroundImage: `url("${url}")` } : undefined} aria-hidden="true" />
}

/** A tiny map of the page's frames, like Explo's overview tile. */
function OverviewThumb({ editor, ids }: { editor: Editor; ids: TLShapeId[] }) {
	const boxes = useValue('overview thumb', () => {
		const bounds = ids.map((id) => editor.getShapePageBounds(id)).filter(Boolean) as NonNullable<ReturnType<Editor['getShapePageBounds']>>[]
		if (!bounds.length) return []
		const minX = Math.min(...bounds.map((b) => b.minX)), minY = Math.min(...bounds.map((b) => b.minY))
		const maxX = Math.max(...bounds.map((b) => b.maxX)), maxY = Math.max(...bounds.map((b) => b.maxY))
		const scale = Math.min(38 / Math.max(1, maxX - minX), 22 / Math.max(1, maxY - minY))
		const ox = (46 - (maxX - minX) * scale) / 2, oy = (30 - (maxY - minY) * scale) / 2
		return bounds.map((b) => ({
			left: ox + (b.minX - minX) * scale, top: oy + (b.minY - minY) * scale,
			width: Math.max(2, b.w * scale - 1), height: Math.max(2, b.h * scale - 1),
		}))
	}, [editor, ids])
	return <span className="o4-vth" aria-hidden="true">{boxes.map((style, i) => <b key={i} style={style} />)}</span>
}

/* ---------- Search ---------- */

function SearchTab({ editor }: { editor: Editor }) {
	const [query, setQuery] = useState('')
	const [activeTag, setActiveTag] = useState<string | null>(null)
	const [tagInput, setTagInput] = useState('')
	const [status, setStatus] = useState('')
	const [busy, setBusy] = useState(false)
	const { selectedIds, selectedSet } = useSelection(editor)
	const shapes = useValue('search shapes', () => editor.getCurrentPageShapes(), [editor])

	const allTags = useMemo(() => {
		const counts = new Map<string, number>()
		for (const s of shapes) for (const t of getShapeTags(s)) counts.set(t, (counts.get(t) ?? 0) + 1)
		return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
	}, [shapes])
	// eslint-disable-next-line react-hooks/exhaustive-deps
	const results = useMemo(() => searchBoardShapes(editor, query, activeTag), [editor, query, activeTag, shapes])
	const selectedTags = useMemo(() => {
		const set = new Set<string>()
		for (const id of selectedIds) { const s = editor.getShape(id); if (s) getShapeTags(s).forEach((t) => set.add(t)) }
		return Array.from(set).sort()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [editor, selectedIds, shapes])

	const autoTag = async () => {
		if (busy) return
		setBusy(true)
		setStatus('Analysing offline…')
		try {
			const target = selectedIds.length ? editor.getSelectedShapes() : editor.getCurrentPageShapes()
			const count = await autoTagShapesOffline(editor, target)
			setStatus(`Auto-tagged ${count} item${count === 1 ? '' : 's'}`)
		} finally {
			setBusy(false)
		}
	}

	return (
		<div className="o4-scroll o4-search" role="tabpanel" aria-label="Search">
			<label className="o4-field">
				<Search size={15} />
				<input type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search text, files, links, tags…" aria-label="Search board" />
			</label>
			{allTags.length > 0 && (
				<div className="o4-chips is-wrap">
					<button type="button" className="o4-chip" aria-pressed={activeTag === null} onClick={() => setActiveTag(null)}>All tags</button>
					{allTags.map(([tag, count]) => (
						<button key={tag} type="button" className="o4-chip" aria-pressed={activeTag === tag} onClick={() => setActiveTag(activeTag === tag ? null : tag)}>
							#{tag} <span className="o4-n">{count}</span>
						</button>
					))}
				</div>
			)}
			<h5 className="o4-h5">Selection tags · {selectedIds.length}
				<button type="button" className="o4-tb" disabled={busy} onClick={() => void autoTag()}><Sparkles size={13} />{selectedIds.length ? 'Auto-tag selection' : 'Auto-tag board'}</button>
			</h5>
			{status && <p className="o4-status">{status}</p>}
			{selectedIds.length > 0 && (
				<form className="o4-tagform" onSubmit={(e) => { e.preventDefault(); addTagToShapes(editor, selectedIds, tagInput); setTagInput('') }}>
					<input className="o4-field" value={tagInput} onChange={(e) => setTagInput(e.target.value)} placeholder="Add a tag, press Enter" />
				</form>
			)}
			{selectedTags.length > 0 && (
				<div className="o4-chips is-wrap">
					{selectedTags.map((t) => (
						<span key={t} className="o4-chip is-token"><Tag size={11} />{t}
							<button type="button" aria-label={`Remove ${t}`} onClick={() => removeTagFromShapes(editor, selectedIds, t)}><X size={11} /></button>
						</span>
					))}
				</div>
			)}
			<h5 className="o4-h5">{results.length} result{results.length === 1 ? '' : 's'}
				{results.length > 0 && <button type="button" className="o4-tb" onClick={() => { editor.select(...results.map((r) => r.id)); editor.focus() }}>Select all</button>}
			</h5>
			<ul className="o4-tree">
				{results.slice(0, 200).map((item) => {
					const shape = editor.getShape(item.id)
					if (!shape) return null
					return (
						<li key={item.id} className={`o4-lrow${selectedSet.has(item.id) ? ' is-sel' : ''}`} onClick={(e) => clickRow(editor, item.id, e)}>
							<Thumb editor={editor} shape={shape} />
							<button type="button" className="o4-nm">{item.label}</button>
							<span className="o4-meta">{typeTag(editor, shape)}</span>
						</li>
					)
				})}
			</ul>
		</div>
	)
}

/* ---------- Similar ---------- */

function SimilarTab({ editor }: { editor: Editor }) {
	const [busy, setBusy] = useState(false)
	const [duplicates, setDuplicates] = useState<DuplicateGroup[] | null>(null)
	const [similar, setSimilar] = useState<SimilarMatch[] | null>(null)
	const { selectedSet } = useSelection(editor)
	const hasImage = useValue('similar has image', () => editor.getSelectedShapes().some((s) => s.type === 'image'), [editor])

	const run = async (job: () => Promise<void>) => {
		if (busy) return
		setBusy(true)
		try { await job() } finally { setBusy(false) }
	}

	return (
		<div className="o4-scroll o4-similar" role="tabpanel" aria-label="Similar">
			<div className="o4-actions">
				<button type="button" className="o4-btn" disabled={busy} onClick={() => void run(async () => setDuplicates(await findDuplicateImages(editor)))}>
					{busy ? 'Scanning…' : 'Find duplicates on this page'}
				</button>
				<button type="button" className="o4-btn" disabled={busy || !hasImage} onClick={() => void run(async () => {
					const target = editor.getSelectedShapes().find((s): s is TLImageShape => s.type === 'image')
					if (target) setSimilar(await findSimilarImages(editor, target))
				})}>Find images like the selection</button>
			</div>

			{duplicates !== null && <>
				<h5 className="o4-h5">Duplicates · {duplicates.length}</h5>
				{duplicates.length === 0 && <p className="o4-empty">No duplicate or near-duplicate images.</p>}
				<ul className="o4-tree">
					{duplicates.map((group, idx) => {
						const first = editor.getShape(group.ids[0])
						return (
							<li key={idx} className="o4-lrow" onClick={() => { editor.select(...group.ids); editor.focus() }} title="Select this set">
								{first ? <Thumb editor={editor} shape={first} /> : <span className="o4-ic" />}
								<button type="button" className="o4-nm">{group.labels.slice(0, 2).join(', ')}</button>
								<span className="o4-meta">{group.distance === 0 ? 'EXACT' : 'NEAR'} · {group.ids.length}</span>
							</li>
						)
					})}
				</ul>
			</>}

			{similar !== null && <>
				<h5 className="o4-h5">Looks similar · {similar.length}
					{similar.length > 0 && <button type="button" className="o4-tb" onClick={() => { editor.select(...similar.map((m) => m.id)); editor.focus() }}>Select all</button>}
				</h5>
				{similar.length === 0 && <p className="o4-empty">Nothing similar on this page.</p>}
				<ul className="o4-tree">
					{similar.map((m) => {
						const shape = editor.getShape(m.id)
						return (
							<li key={m.id} className={`o4-lrow${selectedSet.has(m.id) ? ' is-sel' : ''}`} onClick={(e) => clickRow(editor, m.id, e)}>
								{shape ? <Thumb editor={editor} shape={shape} /> : <span className="o4-ic" />}
								<button type="button" className="o4-nm">{m.label}</button>
								<span className="o4-meta">{m.similarity}%</span>
							</li>
						)
					})}
				</ul>
			</>}
		</div>
	)
}
