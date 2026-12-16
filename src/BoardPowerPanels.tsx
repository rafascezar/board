// Side drawer combining Phase 4 Layers panel and Phase 5 Search, Tags, Auto-tagging, Similar & Duplicates.
import { useMemo, useState } from 'react'
import { useValue, type Editor, type TLImageShape, type TLShape, type TLShapeId } from 'tldraw'
import {
	ArrowDownToLine, ArrowUpToLine, CopyCheck, Film, Frame, Group, Highlighter, Image, Layers, Link2, Lock,
	Minus, MoveUpRight, PenLine, Search, Shapes, Sparkles, StickyNote, Tag, Type, Unlock, X,
} from 'lucide-react'
import {
	addTagToShapes, autoTagShapesOffline, findDuplicateImages, findSimilarImages,
	getShapeSearchLabel, getShapeTags, removeTagFromShapes, searchBoardShapes,
	type DuplicateGroup, type SimilarMatch,
} from './boardDelight'

export type SidePanelTab = 'layers' | 'search' | 'similar'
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

	const shapes = useValue('side panel shapes', () => [...editor.getCurrentPageShapesSorted()].reverse(), [editor])
	const selectedIds = useValue('side panel selected', () => editor.getSelectedShapeIds(), [editor])
	const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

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

			{tab === 'layers' && (
				<div className="board-side-body">
					<div className="board-layer-filters">
						{(['all', ...presentFilters] as const).map((f) => (
							<button key={f} type="button" className={activeFilter === f ? 'is-active' : ''} onClick={() => setLayerFilter(f)}>
								{f === 'board-link' ? 'Links' : f === 'all' ? `All (${shapes.length})` : f[0].toUpperCase() + f.slice(1) + 's'}
							</button>
						))}
					</div>
					{selectedIds.length > 0 && (
						<div className="board-layer-order-bar">
							<button type="button" onClick={() => editor.bringToFront(selectedIds)} title="Bring to front">
								<ArrowUpToLine size={13} /> Front
							</button>
							<button type="button" onClick={() => editor.sendToBack(selectedIds)} title="Send to back">
								<ArrowDownToLine size={13} /> Back
							</button>
						</div>
					)}
					<ul className="board-layer-list">
						{filteredLayers.slice(0, 300).map((shape) => (
							<li key={shape.id} className={selectedSet.has(shape.id) ? 'is-selected' : ''}>
								<button type="button" className="board-layer-item" onClick={() => focusShape(shape.id)}>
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
						))}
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
