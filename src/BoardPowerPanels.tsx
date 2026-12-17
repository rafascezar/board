// Side drawer combining Phase 4 Layers panel and Phase 5 Search, Tags, Auto-tagging, Similar & Duplicates.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getIndexAbove, getIndexBelow, getIndexBetween, useValue, type Editor, type IndexKey, type TLImageShape, type TLShape, type TLShapeId } from 'tldraw'
import {
	ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, CopyCheck, Film, Frame, GripVertical, Group, Highlighter, Image, Layers, Link2, Lock,
	Minus, MoveUpRight, PenLine, Search, Shapes, Sparkles, StickyNote, Tag, Type, Unlock, X,
} from 'lucide-react'
import {
	addTagToShapes, autoTagShapesOffline, findDuplicateImages, findSimilarImages,
	getShapeSearchLabel, getShapeTags, removeTagFromShapes, searchBoardShapes,
	type DuplicateGroup, type SimilarMatch,
} from './boardDelight'
import { getViewpointIds, goToViewpoint, MAX_VIEWPOINTS } from './boardViewpoints'

export type SidePanelTab = 'outline' | 'layers' | 'search' | 'similar'
const LAYER_FILTERS = ['image', 'video', 'board-link', 'frame', 'note'] as const

function ShapeIcon({ type }: { type: string }) {
	if (type === 'image') return <Image size={14} />
	if (type === 'video') return <Film size={14} />
	if (type === 'frame') return <Frame size={14} />
	if (type === 'board-link') return <Link2 size={14} />
	if (type === 'note') return <StickyNote size={14} />
	if (type === 'text') return <Type size={14} />
	if (type === 'geo') return <Shapes size={14} />
	if (type === 'arrow') return <MoveUpRight size={14} />
	if (type === 'line') return <Minus size={14} />
	if (type === 'draw') return <PenLine size={14} />
	if (type === 'highlight') return <Highlighter size={14} />
	if (type === 'group') return <Group size={14} />
	if (type === 'bookmark' || type === 'embed') return <Link2 size={14} />
	return <Layers size={14} />
}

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
	const [layerFilter, setLayerFilter] = useState<'all' | 'image' | 'video' | 'board-link' | 'frame' | 'note'>('all')
	const [query, setQuery] = useState('')
	const [activeTag, setActiveTag] = useState<string | null>(null)
	const [tagInput, setTagInput] = useState('')
	const [autoTagStatus, setAutoTagStatus] = useState('')
	const [busy, setBusy] = useState(false)
	const [duplicates, setDuplicates] = useState<DuplicateGroup[] | null>(null)
	const [similar, setSimilar] = useState<SimilarMatch[] | null>(null)
	const [dragState, setDragState] = useState<{
		id: TLShapeId
		fromIndex: number
		toIndex: number
		rowStep: number
	} | null>(null)
	const layerListRef = useRef<HTMLUListElement>(null)
	const prevTopsRef = useRef(new Map<string, number>())
	const justDraggedRef = useRef(false)
	const isDraggingRef = useRef(false)
	const settleSnapRef = useRef<{ id: TLShapeId; offsetY: number } | null>(null)

	const shapes = useValue('side panel shapes', () => [...editor.getCurrentPageShapesSorted()].reverse(), [editor])
	const selectedIds = useValue('side panel selected', () => editor.getSelectedShapeIds(), [editor])
	const readOnly = useValue('side panel read only', () => editor.getIsReadonly(), [editor])
	const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
	const sectionIds = useMemo(() => tab === 'outline' ? getViewpointIds(editor, Infinity) : [], [editor, shapes, tab])

	const allTags = useMemo(() => {
		const counts = new Map<string, number>()
		for (const s of shapes) {
			for (const t of getShapeTags(s)) counts.set(t, (counts.get(t) ?? 0) + 1)
		}
		return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
	}, [shapes])

	// Only offer filters for kinds that are on the page, so the row stays short.
	const presentFilters = useMemo(() => {
		const types = new Set(shapes.map((s) => s.type))
		return LAYER_FILTERS.filter((f) => types.has(f))
	}, [shapes])
	const activeFilter = layerFilter !== 'all' && presentFilters.includes(layerFilter) ? layerFilter : 'all'
	const filteredLayers = useMemo(
		() => (activeFilter === 'all' ? shapes : shapes.filter((s) => s.type === activeFilter)),
		[shapes, activeFilter],
	)
	const visibleLayers = useMemo(() => filteredLayers.slice(0, 300), [filteredLayers])
	const orderSignature = useMemo(() => visibleLayers.map((s) => s.id).join(','), [visibleLayers])

	// Smooth FLIP reorder animation when layers move via Front/Up/Down/Back, Undo, or drop settle.
	useLayoutEffect(() => {
		const list = layerListRef.current
		if (tab !== 'layers' || !list || isDraggingRef.current) return
		const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
		const items = Array.from(list.querySelectorAll<HTMLLIElement>(':scope > li[data-layer-id]'))
		const nextTops = new Map<string, number>()
		for (const el of items) {
			const id = el.dataset.layerId
			if (id) nextTops.set(id, el.getBoundingClientRect().top)
		}

		const settle = settleSnapRef.current
		settleSnapRef.current = null
		const prevTops = prevTopsRef.current
		prevTopsRef.current = nextTops

		if (reduced) return

		if (settle) {
			// After pointer drag release, siblings are already in place — only settle the dropped row cleanly.
			const dropped = items.find((el) => el.dataset.layerId === settle.id)
			if (dropped && Math.abs(settle.offsetY) > 0.5) {
				dropped.style.transition = 'none'
				dropped.style.transform = `translate3d(0, ${Math.round(settle.offsetY)}px, 0)`
				void dropped.offsetHeight
				dropped.style.transition = 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
				dropped.style.transform = ''
				const cleanup = () => {
					dropped.style.transition = ''
				}
				dropped.addEventListener('transitionend', cleanup, { once: true })
			}
			return
		}

		if (prevTops.size === 0) return
		const animated: HTMLLIElement[] = []
		for (const el of items) {
			const id = el.dataset.layerId
			if (!id) continue
			const oldTop = prevTops.get(id)
			const newTop = nextTops.get(id)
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
	}, [tab, orderSignature])

	useEffect(() => {
		if (tab !== 'layers') prevTopsRef.current.clear()
	}, [tab, activeFilter])

	const reorderLayerToVisualIndex = (moved: TLShape, toIndex: number) => {
		if (readOnly) return
		const remaining = visibleLayers.filter((s) => s.id !== moved.id)
		let aboveSameParent: TLShape | undefined
		for (let i = Math.min(toIndex - 1, remaining.length - 1); i >= 0; i--) {
			if (remaining[i].parentId === moved.parentId) {
				aboveSameParent = remaining[i]
				break
			}
		}
		let belowSameParent: TLShape | undefined
		for (let i = Math.max(0, toIndex); i < remaining.length; i++) {
			if (remaining[i].parentId === moved.parentId) {
				belowSameParent = remaining[i]
				break
			}
		}
		let nextIndex: IndexKey | null = null
		try {
			if (belowSameParent && aboveSameParent) {
				// Visual list is front-to-back, so `below` has lower tldraw index than `above`.
				nextIndex = getIndexBetween(belowSameParent.index, aboveSameParent.index)
			} else if (aboveSameParent) {
				nextIndex = getIndexBelow(aboveSameParent.index)
			} else if (belowSameParent) {
				nextIndex = getIndexAbove(belowSameParent.index)
			}
		} catch {
			nextIndex = null
		}
		if (!nextIndex || nextIndex === moved.index) return
		editor.markHistoryStoppingPoint('Reorder layer')
		editor.updateShape({ id: moved.id, type: moved.type, index: nextIndex })
	}

	const startLayerDrag = (event: React.PointerEvent<HTMLLIElement>, shape: TLShape, fromIndex: number) => {
		if (readOnly || event.button !== 0 || visibleLayers.length < 2) return
		if ((event.target as Element).closest('.board-layer-lock')) return
		const rowEl = event.currentTarget
		const listEl = layerListRef.current
		const scrollContainer = rowEl.closest('.board-side-body')
		const rect = rowEl.getBoundingClientRect()
		const nextSibling = rowEl.nextElementSibling as HTMLElement | null
		const prevSibling = rowEl.previousElementSibling as HTMLElement | null
		const rowStep = nextSibling
			? Math.max(24, nextSibling.getBoundingClientRect().top - rect.top)
			: prevSibling
				? Math.max(24, rect.top - prevSibling.getBoundingClientRect().top)
				: Math.max(28, rect.height + 3)

		const startY = event.clientY
		const startScrollTop = scrollContainer?.scrollTop ?? 0
		let active = false
		let currentTo = fromIndex
		let currentDeltaY = 0
		let autoScrollRaf = 0
		let lastClientY = startY

		const updateFromPointer = (clientY: number) => {
			lastClientY = clientY
			const scrollDelta = (scrollContainer?.scrollTop ?? 0) - startScrollTop
			const rawDelta = clientY - startY + scrollDelta
			if (!active && Math.abs(rawDelta) < 4) return
			if (!active) {
				active = true
				isDraggingRef.current = true
				justDraggedRef.current = true
				document.body.style.userSelect = 'none'
				if (listEl) listEl.classList.add('is-reordering')
				setDragState({ id: shape.id, fromIndex, toIndex: currentTo, rowStep })
			}
			const minDelta = -fromIndex * rowStep
			const maxDelta = (visibleLayers.length - 1 - fromIndex) * rowStep
			currentDeltaY = Math.max(minDelta - 6, Math.min(maxDelta + 6, rawDelta))
			// Move the dragged row directly on the DOM for 1:1 zero-jank tracking without React re-renders.
			rowEl.style.transform = `translate3d(0, ${Math.round(currentDeltaY)}px, 0)`

			// Hysteresis around slot midpoints prevents 1px pointer tremor from wiggling adjacent rows.
			const floatIdx = fromIndex + currentDeltaY / rowStep
			let nextTo = currentTo
			while (nextTo < visibleLayers.length - 1 && floatIdx > nextTo + 0.58) nextTo++
			while (nextTo > 0 && floatIdx < nextTo - 0.58) nextTo--
			if (nextTo !== currentTo) {
				currentTo = nextTo
				setDragState({ id: shape.id, fromIndex, toIndex: currentTo, rowStep })
			}
		}

		const tickAutoScroll = () => {
			if (active && scrollContainer) {
				const sRect = scrollContainer.getBoundingClientRect()
				const edge = 36
				let speed = 0
				if (lastClientY < sRect.top + edge) speed = -Math.ceil(((sRect.top + edge - lastClientY) / edge) * 9)
				else if (lastClientY > sRect.bottom - edge) speed = Math.ceil(((lastClientY - (sRect.bottom - edge)) / edge) * 9)
				if (speed !== 0) {
					const before = scrollContainer.scrollTop
					scrollContainer.scrollTop += speed
					if (scrollContainer.scrollTop !== before) updateFromPointer(lastClientY)
				}
			}
			autoScrollRaf = requestAnimationFrame(tickAutoScroll)
		}
		autoScrollRaf = requestAnimationFrame(tickAutoScroll)

		const onMove = (moveEvent: PointerEvent) => updateFromPointer(moveEvent.clientY)
		const finish = (cancelled: boolean) => {
			cancelAnimationFrame(autoScrollRaf)
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onCancel)
			document.body.style.userSelect = ''
			if (listEl) listEl.classList.remove('is-reordering')
			if (active) {
				isDraggingRef.current = false
				const targetIdx = cancelled ? fromIndex : currentTo
				const remainingOffset = currentDeltaY - (targetIdx - fromIndex) * rowStep
				rowEl.style.transform = ''
				if (!cancelled && targetIdx !== fromIndex) {
					settleSnapRef.current = { id: shape.id, offsetY: remainingOffset }
					setDragState(null)
					reorderLayerToVisualIndex(shape, targetIdx)
				} else {
					// Dropped back in its original slot: smoothly snap the row home from remainingOffset.
					setDragState(null)
					if (Math.abs(remainingOffset) > 0.5) {
						rowEl.style.transition = 'none'
						rowEl.style.transform = `translate3d(0, ${Math.round(remainingOffset)}px, 0)`
						void rowEl.offsetHeight
						rowEl.style.transition = 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
						rowEl.style.transform = ''
						rowEl.addEventListener('transitionend', () => { rowEl.style.transition = '' }, { once: true })
					}
				}
				window.setTimeout(() => { justDraggedRef.current = false }, 50)
			}
		}
		const onUp = () => finish(false)
		const onCancel = () => finish(true)
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onCancel)
	}

	const searchResults = useMemo(
		() => searchBoardShapes(editor, query, activeTag),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[editor, query, activeTag, shapes],
	)

	const selectedTags = useMemo(() => {
		const set = new Set<string>()
		for (const id of selectedIds) {
			const s = editor.getShape(id)
			if (s) getShapeTags(s).forEach((t) => set.add(t))
		}
		return Array.from(set).sort()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [editor, selectedIds, shapes])

	const focusShape = (id: TLShapeId) => {
		editor.select(id)
		const bounds = editor.getShapePageBounds(id)
		if (bounds) editor.zoomToBounds(bounds, { inset: 120, animation: { duration: 220 } })
		editor.focus()
	}

	const toggleLock = (shape: TLShape) => {
		editor.updateShape({ id: shape.id, type: shape.type, isLocked: !shape.isLocked })
	}

	const handleAutoTag = async (onlySelected: boolean) => {
		if (busy) return
		setBusy(true)
		setAutoTagStatus('Analyzing offline…')
		try {
			const target = onlySelected ? editor.getSelectedShapes() : editor.getCurrentPageShapes()
			const count = await autoTagShapesOffline(editor, target)
			setAutoTagStatus(`Auto-tagged ${count} item${count === 1 ? '' : 's'}`)
		} finally {
			setBusy(false)
		}
	}

	const handleFindDuplicates = async () => {
		if (busy) return
		setBusy(true)
		try {
			const found = await findDuplicateImages(editor)
			setDuplicates(found)
		} finally {
			setBusy(false)
		}
	}

	const handleFindSimilar = async () => {
		if (busy) return
		const target = editor.getSelectedShapes().find((s): s is TLImageShape => s.type === 'image')
		if (!target) return
		setBusy(true)
		try {
			const found = await findSimilarImages(editor, target)
			setSimilar(found)
		} finally {
			setBusy(false)
		}
	}

	return (
		<aside className="board-side-panel" aria-label="Board inspector">
			<header className="board-side-panel-header">
				<div className="board-side-tabs" role="tablist">
					<button type="button" role="tab" aria-selected={tab === 'outline'} onClick={() => onTabChange('outline')}>Outline</button>
					<button type="button" role="tab" aria-selected={tab === 'layers'} onClick={() => onTabChange('layers')}>
						<Layers size={15} /> Layers
					</button>
					<button type="button" role="tab" aria-selected={tab === 'search'} onClick={() => onTabChange('search')} title="Search & tags">
						<Search size={15} /> Search
					</button>
					<button type="button" role="tab" aria-selected={tab === 'similar'} onClick={() => onTabChange('similar')}>
						<CopyCheck size={15} /> Similar
					</button>
				</div>
				<button type="button" className="board-side-close" onClick={onClose} aria-label="Close panel">
					<X size={16} />
				</button>
			</header>

			{tab === 'outline' && <div className="board-side-body" role="tabpanel" aria-label="Outline">
				<ul className="board-layer-list board-outline-list">
					<li><button type="button" className="board-layer-item" onClick={() => goToViewpoint(editor, 'overview')}>
						<Layers size={14} /><span>Overview</span>
					</button></li>
					{sectionIds.map((id, index) => {
						const shape = shapes.find(item => item.id === id)
						if (shape?.type !== 'frame') return null
						const count = editor.getSortedChildIdsForParent(id).length
						return <li className={selectedSet.has(id) ? 'is-selected' : undefined} key={id}>
							<button type="button" className="board-layer-item" onClick={() => { editor.select(id); goToViewpoint(editor, id) }}>
								<Frame size={14} /><span>{shape.props.name.trim() || 'Frame'}<small>{count} {count === 1 ? 'item' : 'items'}</small></span>
								{index < MAX_VIEWPOINTS && <kbd>{index + 1}</kbd>}
							</button>
						</li>
					})}
					{sectionIds.length === 0 && <li className="board-side-empty">Add a frame to create a section.</li>}
				</ul>
			</div>}

			{tab === 'layers' && (
				<div className="board-side-body">
					<div className="board-layer-filters">
						{(['all', ...presentFilters] as const).map((f) => (
							<button key={f} type="button" className={activeFilter === f ? 'is-active' : ''} onClick={() => setLayerFilter(f)}>
								{f === 'board-link' ? 'Links' : f === 'all' ? `All (${shapes.length})` : f[0].toUpperCase() + f.slice(1) + 's'}
							</button>
						))}
					</div>
					{selectedIds.length > 0 && !readOnly && (
						<div className="board-layer-order-bar">
							<button type="button" onClick={() => { editor.markHistoryStoppingPoint('Bring to front'); editor.bringToFront(selectedIds); editor.focus() }} title="Bring to front">
								<ArrowUpToLine size={13} /> Front
							</button>
							<button type="button" onClick={() => { editor.markHistoryStoppingPoint('Bring forward'); editor.bringForward(selectedIds); editor.focus() }} title="Move up one layer">
								<ArrowUp size={13} /> Up
							</button>
							<button type="button" onClick={() => { editor.markHistoryStoppingPoint('Send backward'); editor.sendBackward(selectedIds); editor.focus() }} title="Move down one layer">
								<ArrowDown size={13} /> Down
							</button>
							<button type="button" onClick={() => { editor.markHistoryStoppingPoint('Send to back'); editor.sendToBack(selectedIds); editor.focus() }} title="Send to back">
								<ArrowDownToLine size={13} /> Back
							</button>
						</div>
					)}
					<ul ref={layerListRef} className="board-layer-list">
						{visibleLayers.map((shape, index) => {
							const isDragging = dragState?.id === shape.id
							let dragStyle: React.CSSProperties | undefined
							if (dragState && !isDragging) {
								if (dragState.fromIndex < dragState.toIndex && index > dragState.fromIndex && index <= dragState.toIndex) {
									dragStyle = { transform: `translate3d(0, ${-dragState.rowStep}px, 0)` }
								} else if (dragState.fromIndex > dragState.toIndex && index >= dragState.toIndex && index < dragState.fromIndex) {
									dragStyle = { transform: `translate3d(0, ${dragState.rowStep}px, 0)` }
								} else {
									dragStyle = { transform: 'translate3d(0, 0, 0)' }
								}
							}
							return (
								<li
									key={shape.id}
									data-layer-id={shape.id}
									className={`${selectedSet.has(shape.id) ? 'is-selected' : ''} ${isDragging ? 'is-dragging' : ''}`}
									style={dragStyle}
									onPointerDown={(e) => startLayerDrag(e, shape, index)}
								>
									{!readOnly && visibleLayers.length > 1 && (
										<span className="board-layer-grip" aria-hidden="true">
											<GripVertical size={12} />
										</span>
									)}
									<button
										type="button"
										className="board-layer-item"
										onClick={() => {
											if (justDraggedRef.current) return
											focusShape(shape.id)
										}}
									>
										<ShapeIcon type={shape.type} />
										<span>{getShapeSearchLabel(editor, shape)}</span>
									</button>
									<button
										type="button"
										className={`board-layer-lock${shape.isLocked ? ' is-locked' : ''}`}
										aria-label={shape.isLocked ? 'Unlock layer' : 'Lock layer'}
										title={shape.isLocked ? 'Unlock' : 'Lock'}
										onClick={() => toggleLock(shape)}
									>
										{shape.isLocked ? <Lock size={13} /> : <Unlock size={13} />}
									</button>
								</li>
							)
						})}
						{filteredLayers.length === 0 && <li className="board-side-empty">No matching items on this page.</li>}
					</ul>
				</div>
			)}

			{tab === 'search' && (
				<div className="board-side-body">
					<div className="board-search-box">
						<Search size={14} />
						<input
							type="search"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder="Search text, files, links, tags…"
							aria-label="Search board"
						/>
					</div>

					<div className="board-tag-editor">
						<div className="board-side-subheading">
							<strong>Selection tags ({selectedIds.length})</strong>
							<button type="button" disabled={busy} onClick={() => void handleAutoTag(selectedIds.length > 0)}>
								<Sparkles size={12} /> {selectedIds.length > 0 ? 'Auto-tag selection' : 'Auto-tag board'}
							</button>
						</div>
						{autoTagStatus && <p className="board-side-status">{autoTagStatus}</p>}
						{selectedIds.length > 0 && (
							<form
								className="board-tag-form"
								onSubmit={(e) => {
									e.preventDefault()
									addTagToShapes(editor, selectedIds, tagInput)
									setTagInput('')
								}}
							>
								<input
									value={tagInput}
									onChange={(e) => setTagInput(e.target.value)}
									placeholder="Add tag + Enter"
								/>
								<button type="submit">Add</button>
							</form>
						)}
						{selectedTags.length > 0 && (
							<div className="board-tag-pills">
								{selectedTags.map((t) => (
									<span key={t} className="board-tag-pill">
										<Tag size={11} /> {t}
										<button type="button" aria-label={`Remove ${t}`} onClick={() => removeTagFromShapes(editor, selectedIds, t)}>×</button>
									</span>
								))}
							</div>
						)}
					</div>

					{allTags.length > 0 && (
						<div className="board-tag-cloud">
							<button type="button" className={activeTag === null ? 'is-active' : ''} onClick={() => setActiveTag(null)}>
								All tags
							</button>
							{allTags.map(([tag, count]) => (
								<button key={tag} type="button" className={activeTag === tag ? 'is-active' : ''} onClick={() => setActiveTag(activeTag === tag ? null : tag)}>
									#{tag} <span>{count}</span>
								</button>
							))}
						</div>
					)}

					<div className="board-side-subheading">
						<strong>{searchResults.length} result{searchResults.length === 1 ? '' : 's'}</strong>
						{searchResults.length > 0 && (
							<button type="button" onClick={() => editor.select(...searchResults.map((r) => r.id))}>
								Select all
							</button>
						)}
					</div>
					<ul className="board-layer-list">
						{searchResults.slice(0, 200).map((item) => (
							<li key={item.id} className={selectedSet.has(item.id) ? 'is-selected' : ''}>
								<button type="button" className="board-layer-item" onClick={() => focusShape(item.id)}>
									<ShapeIcon type={item.type} />
									<span>{item.label}</span>
								</button>
							</li>
						))}
					</ul>
				</div>
			)}

			{tab === 'similar' && (
				<div className="board-side-body">
					<div className="board-similar-actions">
						<button type="button" disabled={busy} onClick={() => void handleFindDuplicates()}>
							{busy ? 'Scanning…' : 'Find duplicates on page'}
						</button>
						<button
							type="button"
							disabled={busy || !editor.getSelectedShapes().some((s) => s.type === 'image')}
							onClick={() => void handleFindSimilar()}
						>
							Find visually similar to selection
						</button>
					</div>

					{duplicates !== null && (
						<div className="board-similar-section">
							<strong>Duplicate groups ({duplicates.length})</strong>
							{duplicates.length === 0 ? (
								<p className="board-side-empty">No duplicate or near-duplicate images found.</p>
							) : (
								duplicates.map((group, idx) => (
									<div key={idx} className="board-dup-group">
										<div className="board-dup-header">
											<span>Group {idx + 1} · {group.ids.length} images {group.distance === 0 ? '(exact)' : '(near)'}</span>
											<button type="button" onClick={() => editor.select(...group.ids)}>Select</button>
										</div>
										<small>{group.labels.slice(0, 3).join(', ')}</small>
									</div>
								))
							)}
						</div>
					)}

					{similar !== null && (
						<div className="board-similar-section">
							<strong>Visually similar ({similar.length})</strong>
							{similar.length === 0 ? (
								<p className="board-side-empty">No visually similar images found on this page.</p>
							) : (
								<>
									<button type="button" className="board-select-similar-all" onClick={() => editor.select(...similar.map((m) => m.id))}>
										Select all {similar.length} matches
									</button>
									<ul className="board-layer-list">
										{similar.map((m) => (
											<li key={m.id}>
												<button type="button" className="board-layer-item" onClick={() => focusShape(m.id)}>
													<Image size={14} />
													<span>{m.label}</span>
													<small>{m.similarity}%</small>
												</button>
											</li>
										))}
									</ul>
								</>
							)}
						</div>
					)}
				</div>
			)}
		</aside>
	)
}
