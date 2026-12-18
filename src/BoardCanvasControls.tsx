import { Fragment, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { withInferredMediaType } from './folderImport'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { BoardConfirmDialog, BoardPromptDialog } from './components/BoardActionDialog'
import { BoardSelect } from './components/BoardSelect'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import {
	ArrowDown, ArrowUp, ArrowUpRight, Check, ChevronDown, Copy, Crop, Download, Eraser, FolderUp, Frame, Hand,
	ImagePlus, Link2, Map, Maximize, Maximize2, Minus, MousePointer2, Pencil, Play, PlayCircle, Plus, Redo2, GripVertical, CloudDownload,
	Square, StickyNote, TextCursorInput, Trash2, Type, Undo2, Group, Ungroup, Scan, SquareDashed, Layers2, Expand, Film,
	Columns2, Flag, Highlighter, Lasso, PenLine, CornerUpRight, Spline,
	AlignEndHorizontal, AlignCenterHorizontal, AlignStartHorizontal, AlignEndVertical, AlignCenterVertical, AlignStartVertical,
	ChevronRight, Grid2X2, ListFilter, SlidersHorizontal, StretchHorizontal, StretchVertical,
	ArrowDownWideNarrow, BringToFront, Rows3, SendToBack,
} from 'lucide-react'
import { DefaultColorStyle, DefaultSizeStyle, PageRecordType, fitFrameToContent, getIndexAbove, getIndexBelow, getIndexBetween, react, removeFrame, useValue, type Editor, type TLPage, type TLShape } from 'tldraw'
import {
	applyCropPreset, autoLayoutBoard, downloadSelectedOriginals, getArrangeShapes, matchSelectionSize, pushAlignSelection, sortSelection,
	type CropPreset, type MatchSizeMode, type SortMode,
} from './boardPowerTools'
import { openInFocusView } from './BoardMediaOverlay'
import { Keys } from './BoardKeys'
import { croppingVideoIdAtom, reviewingVideoAtom, setSmartAutoplayEnabled, smartAutoplayAtom } from './boardMediaState'
import { StyleMenu } from './BoardStyleMenu'
import { getPile, pileSelection, spreadGroup } from './boardPiles'
import { getFrameGrid, getFrameTitleScale, layoutFrameGrid } from './BoardFrameShape'
import { frameSelection, getFrameableSelection } from './boardFrameSelection'
import { smoothResetZoom, smoothStepZoom, smoothZoomToBounds, smoothZoomToFit } from './boardCamera'
import { isAnimatedImage } from './BoardImageShape'
import { BoardRenamePopover } from './BoardNameOverlay'
import { handleEnhancedBoardPaste, handleEnhancedMediaCopy } from './boardClipboard'
import type { NamingConfig } from './boardNaming'
import { applyFlag } from './boardFlags'
import { BoardViewpoints, goToViewpointNumber } from './boardViewpoints'
import { BoardCompare, type CompareItem, type MediaReview } from './BoardCompare'
import { BoardImageTools } from './BoardImageTools'
import { BoardLasso } from './BoardLasso'

// The bottom dock, in groups: navigate | organise | make. A divider is drawn between groups.
const tools = [
	{ id: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2, group: 0 },
	{ id: 'hand', label: 'Pan', shortcut: 'H', icon: Hand, group: 0 },
	{ id: 'frame', label: 'Frame', shortcut: 'F', icon: Frame, group: 1 },
	{ id: 'draw', label: 'Pen', shortcut: 'D', icon: Pencil, group: 2 },
	{ id: 'note', label: 'Sticky', shortcut: 'N', icon: StickyNote, group: 2 },
	{ id: 'text', label: 'Text', shortcut: 'T', icon: Type, group: 2 },
	{ id: 'geo', label: 'Shape', shortcut: 'R', icon: Square, group: 2 },
	{ id: 'arrow', label: 'Arrow', shortcut: 'A', icon: ArrowUpRight, group: 2 },
]

export function BoardPages({ editor }: { editor: Editor }) {
	const pages = useValue('board pages', () => editor.getPages(), [editor])
	const current = useValue('board current page', () => editor.getCurrentPage(), [editor])
	const readOnly = useValue('board read only', () => editor.getIsReadonly(), [editor])
	const currentIndex = pages.findIndex(page => page.id === current.id)
	const counts = useValue('page item counts', () => pages.map(page => editor.getPageShapeIds(page.id).size), [editor, pages])
	const addPage = () => {
		const id = PageRecordType.createId()
		editor.createPage({ id, name: 'New page' })
		if (editor.getPage(id)) editor.setCurrentPage(id)
	}
	const movePage = (direction: -1 | 1) => {
		const target = currentIndex + direction
		if (target < 0 || target >= pages.length) return
		const before = pages[target - (direction === -1 ? 1 : 0)]?.index
		const after = pages[target + (direction === 1 ? 1 : 0)]?.index
		const index = before && after ? getIndexBetween(before, after) : before ? getIndexAbove(before) : getIndexBelow(after!)
		editor.updatePage({ id: current.id, index })
	}
	const [pageDialog, setPageDialog] = useState<{ kind: 'rename' | 'delete'; page: TLPage } | null>(null)
	const rename = (page: TLPage) => {
		setPageDialog({ kind: 'rename', page })
	}

	return <><Dropdown.Root modal={false}>
		<Dropdown.Trigger className="board-page-trigger" aria-label={`Pages: ${current.name}`}>
			<span>{current.name}</span><ChevronDown size={13} />
		</Dropdown.Trigger>
		<Dropdown.Portal>
			<Dropdown.Content className="board-control-menu board-page-shelf" sideOffset={10} align="start" collisionPadding={10}>
				<Dropdown.Label>Pages</Dropdown.Label>
				{pages.map((page, index) => (
					<Dropdown.Item key={page.id} className="board-page-row" data-current={page.id === current.id} onSelect={() => editor.setCurrentPage(page.id)}>
						<GripVertical size={13} /><span>{page.name}</span><small>{counts[index]}</small>
						{page.id === current.id && <Check size={16} aria-label="Current page" />}
					</Dropdown.Item>
				))}
				{!readOnly && <>
					<Dropdown.Separator />
					<Dropdown.Item disabled={pages.length >= editor.options.maxPages} onSelect={addPage}><Plus size={16} /> New page</Dropdown.Item>
					<Dropdown.Item onSelect={() => rename(current)}><Pencil size={16} /> Rename current page</Dropdown.Item>
					<Dropdown.Item disabled={pages.length >= editor.options.maxPages} onSelect={() => editor.duplicatePage(current.id)}><Copy size={16} /> Duplicate current page</Dropdown.Item>
					<Dropdown.Item disabled={currentIndex <= 0} onSelect={() => movePage(-1)}><ArrowUp size={16} /> Move page up</Dropdown.Item>
					<Dropdown.Item disabled={currentIndex >= pages.length - 1} onSelect={() => movePage(1)}><ArrowDown size={16} /> Move page down</Dropdown.Item>
					<Dropdown.Item disabled={pages.length <= 1} onSelect={() => setPageDialog({ kind: 'delete', page: current })}><Trash2 size={16} /> Delete current page</Dropdown.Item>
				</>}
			</Dropdown.Content>
		</Dropdown.Portal>
	</Dropdown.Root>
	<BoardPromptDialog
		open={pageDialog?.kind === 'rename'}
		onOpenChange={(open) => { if (!open) setPageDialog(null) }}
		icon={<Pencil size={18} />}
		title="Rename page"
		label="Page name"
		placeholder="Enter page name"
		initialValue={pageDialog?.kind === 'rename' ? pageDialog.page.name : ''}
		submitLabel="Save name"
		onSubmit={(name) => {
			if (pageDialog?.kind === 'rename') editor.updatePage({ id: pageDialog.page.id, name })
		}}
		onCloseFocus={() => editor.focus()}
	/>
	<BoardConfirmDialog
		open={pageDialog?.kind === 'delete'}
		onOpenChange={(open) => { if (!open) setPageDialog(null) }}
		icon={<Trash2 size={18} />}
		title={pageDialog?.kind === 'delete' ? `Delete “${pageDialog.page.name}”?` : 'Delete page?'}
		description="All items on this page will be removed. You can undo this action immediately after."
		confirmLabel="Delete page"
		danger
		onConfirm={() => {
			if (pageDialog?.kind === 'delete') editor.deletePage(pageDialog.page.id)
		}}
		onCloseFocus={() => editor.focus()}
	/></>
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)
const modKey = isMac ? '⌘' : 'Ctrl+'
const shiftKey = isMac ? '⇧' : 'Shift+'

const alignments = [
	['left', 'Left', `${modKey}←`], ['center-horizontal', 'Horizontal center', ''], ['right', 'Right', `${modKey}→`],
	['top', 'Top', `${modKey}↑`], ['center-vertical', 'Vertical center', ''], ['bottom', 'Bottom', `${modKey}↓`],
] as const

type GridSettings = { columns: number; gap: number; fit: 'original' | 'compact' | 'width'; layout?: 'grid' | 'rows' | 'masonry' | 'stack' }
const defaultGrid: GridSettings = { columns: 0, gap: 24, fit: 'original' }

function getTidyPlan(editor: Editor, settings: GridSettings, targets: TLShape[] = getArrangeShapes(editor)) {
	const shapes = targets.filter(shape => !editor.isShapeOrAncestorLocked(shape))
	if (shapes.length < 2 || editor.getIsReadonly()) return []
	const items = shapes.map(shape => ({ shape, bounds: editor.getShapePageBounds(shape)! }))
	items.sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x)
	const columns = Math.min(settings.columns || Math.ceil(Math.sqrt(items.length)), items.length)
	const { gap, fit } = settings
	const left = Math.min(...items.map(item => item.bounds.x))
	const width = Math.max(...items.map(item => item.bounds.w))
	const height = Math.max(...items.map(item => item.bounds.h))
	const top = items[0].bounds.y
	const widths = Array(columns).fill(0) as number[]
	const heights = Array(Math.ceil(items.length / columns)).fill(0) as number[]
	const cells = items.map(({ shape, bounds }, index) => {
		const column = index % columns
		const row = Math.floor(index / columns)
		const resize = fit === 'width' && editor.isShapeOfType(shape, 'image') &&
			editor.getShapePageTransform(shape).rotation() === 0 && bounds.w > 0
		const scale = resize ? width / bounds.w : 1
		widths[column] = Math.max(widths[column], fit === 'compact' ? bounds.w : width)
		heights[row] = Math.max(heights[row], fit === 'original' ? height : bounds.h * scale)
		return { shape, bounds, column, row, scale }
	})
	function offsets(sizes: number[], origin: number) {
		let offset = origin
		return sizes.map(size => {
			const position = offset
			offset += size + gap
			return position
		})
	}
	const x = offsets(widths, left)
	const y = offsets(heights, top)
	const lanes = Array(columns).fill(top) as number[]
	return cells.map(({ shape, bounds, column, row, scale }, index) => {
		let cellX = x[column]
		let cellY = y[row]
		if (settings.layout === 'masonry') {
			const lane = lanes.indexOf(Math.min(...lanes))
			cellX = left + lane * (width + gap)
			cellY = lanes[lane]
			lanes[lane] += bounds.h * scale + gap
		} else if (settings.layout === 'stack') {
			cellX = left + index * gap
			cellY = top + index * gap
		}
		const start = editor.getPointInParentSpace(shape, bounds)
		const end = editor.getPointInParentSpace(shape, {
			x: cellX,
			y: cellY,
		})
		const position = { x: shape.x + end.x - start.x, y: shape.y + end.y - start.y }
		const update = scale !== 1 && editor.isShapeOfType(shape, 'image')
			? { id: shape.id, type: shape.type, ...position, props: { w: bounds.w * scale, h: bounds.h * scale } }
			: { id: shape.id, type: shape.type, ...position }
		return { update, x: cellX, y: cellY, w: bounds.w * scale, h: bounds.h * scale }
	})
}

function tidyGrid(editor: Editor, settings: GridSettings, targets: TLShape[] = getArrangeShapes(editor)) {
	const plan = getTidyPlan(editor, settings, targets)
	if (!plan.length) return
	editor.markHistoryStoppingPoint('Tidy selection')
	editor.updateShapes(plan.map(item => item.update))
}

function ArrangeMenu({ editor, grid, setGrid }: { editor: Editor; grid: GridSettings; setGrid: (next: GridSettings) => void }) {
	// A lone selected group arranges its contents (see getArrangeShapes); the group stays intact.
	const ids = useValue('arrange targets', () => getArrangeShapes(editor).map(s => s.id), [editor])
	const selectedIds = useValue('arrange selection', () => editor.getSelectedShapeIds(), [editor])
	const frameable = useValue('frameable selection', () => getFrameableSelection(editor) !== null && !editor.getIsReadonly(), [editor])
	const multiple = ids.length > 1
	const [open, setOpen] = useState(false)

	function action(label: string, run: () => void, enabled = multiple, shortcut = '', icon?: React.ReactNode) {
		return <Dropdown.Item key={label} disabled={!enabled} onSelect={() => {
			editor.markHistoryStoppingPoint(label)
			run()
		}}>{icon}{label}{shortcut && <Keys keys={[shortcut]} />}</Dropdown.Item>
	}

	return <><Dropdown.Root modal={false}>
		<Dropdown.Trigger className="board-arrange" aria-label="Arrange">Arrange <ChevronDown className="board-arrange-chev" size={12} /></Dropdown.Trigger>
		<Dropdown.Portal>
			<Dropdown.Content className="board-control-menu board-arrange-menu board-arrange-explo" align="center" sideOffset={8}
				collisionPadding={10} onCloseAutoFocus={event => { event.preventDefault(); editor.focus() }}>
				<Dropdown.Label>Align &amp; distribute</Dropdown.Label>
				<Dropdown.Group className="board-arrange-icon-grid">
					{alignments.map(([direction, name], index) => {
						const Icon = [AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal][index]
						return <Dropdown.Item key={direction} disabled={!multiple} aria-label={`Align ${name.toLowerCase()}`} title={`Align ${name.toLowerCase()}`}
							onSelect={() => {
								if (direction === 'center-horizontal' || direction === 'center-vertical') {
									editor.markHistoryStoppingPoint('Align selection')
									editor.alignShapes(ids, direction)
								} else pushAlignSelection(editor, direction, grid.gap)
							}}><Icon size={15} /></Dropdown.Item>
					}).flatMap((item, index) => index === 3 ? [<i key="sep" className="board-arrange-vsep" aria-hidden="true" />, item] : [item])}
					<i className="board-arrange-break" aria-hidden="true" />
					{(['horizontal', 'vertical'] as const).map(axis => {
						const Icon = axis === 'horizontal' ? StretchHorizontal : StretchVertical
						return <Dropdown.Item key={axis} disabled={ids.length < 3} aria-label={`Distribute ${axis}ly`} title={`Distribute ${axis}ly`}
							onSelect={() => { editor.markHistoryStoppingPoint('Distribute selection'); editor.distributeShapes(ids, axis) }}><Icon size={15} /></Dropdown.Item>
					})}
				</Dropdown.Group>
				<Dropdown.Separator />
				<Dropdown.Item className="board-arrange-primary" disabled={!multiple} onSelect={() => tidyGrid(editor, grid)}><Grid2X2 size={15} /> Tidy into grid <Keys keys={['Y']} /></Dropdown.Item>
				<Dropdown.Item disabled={!multiple} onSelect={() => setOpen(true)}><SlidersHorizontal size={15} /> Grid settings…</Dropdown.Item>
				{(['Match size', 'Sort by', 'Stack'] as const).map(label => <Dropdown.Sub key={label}>
					<Dropdown.SubTrigger disabled={!multiple}>{label === 'Match size' ? <Columns2 size={15} /> : label === 'Sort by' ? <ArrowDownWideNarrow size={15} /> : <Rows3 size={15} />} {label}<ChevronRight className="board-arrange-sub-arrow" size={14} /></Dropdown.SubTrigger>
					<Dropdown.Portal><Dropdown.SubContent className="board-control-menu board-arrange-sub" sideOffset={6} collisionPadding={10}>
						{label === 'Match size' && (['width', 'height', 'both'] as MatchSizeMode[]).map(mode =>
							<Dropdown.Item key={mode} onSelect={() => matchSelectionSize(editor, mode)}>Match {mode}</Dropdown.Item>)}
						{label === 'Sort by' && ([['name', 'Name'], ['area', 'Size'], ['aspect', 'Aspect ratio'], ['color', 'Colour'], ['date', 'Import date']] as [SortMode, string][]).map(([mode, name]) =>
							<Dropdown.Item key={mode} onSelect={() => void sortSelection(editor, mode, grid.gap)}>{name}</Dropdown.Item>)}
						{label === 'Stack' && (['horizontal', 'vertical'] as const).map(axis =>
							action(axis === 'horizontal' ? 'Horizontally' : 'Vertically', () => editor.stackShapes(ids, axis, grid.gap)))}
					</Dropdown.SubContent></Dropdown.Portal>
				</Dropdown.Sub>)}
				<Dropdown.Separator />
				{action('Group', () => editor.groupShapes(selectedIds), selectedIds.length > 1, 'G', <Group size={15} />)}
				<Dropdown.Item disabled={ids.length < 2} onSelect={() => pileSelection(editor)}><Copy size={15} /> Pile up <Keys keys={['⇧', 'P']} /></Dropdown.Item>
				<Dropdown.Item disabled={!frameable} onSelect={() => frameSelection(editor)}><Frame size={15} /> Frame selection <Keys keys={['⇧', 'F']} /></Dropdown.Item>
				<Dropdown.Separator />
				{action('Bring to front', () => editor.bringToFront(selectedIds), selectedIds.length > 0, ']', <BringToFront size={15} />)}
				{action('Send to back', () => editor.sendToBack(selectedIds), selectedIds.length > 0, '[', <SendToBack size={15} />)}
			</Dropdown.Content>
		</Dropdown.Portal>
	</Dropdown.Root>
	<Dialog open={open} onOpenChange={setOpen}>
		{open && <TidyPanel editor={editor} grid={grid} count={ids.length} onClose={() => setOpen(false)}
			onApply={next => { setGrid(next); tidyGrid(editor, next); setOpen(false) }} />}
	</Dialog></>
}

function TidyPanel({ editor, grid, count, onClose, onApply }: {
	editor: Editor; grid: GridSettings; count: number; onClose: () => void; onApply: (settings: GridSettings) => void
}) {
	const [draft, setDraft] = useState<GridSettings>(grid)
	const plan = getTidyPlan(editor, draft)
	const zoom = editor.getZoomLevel()
	return <DialogContent className="board-grid-dialog board-tidy-panel" onCloseAutoFocus={event => { event.preventDefault(); editor.focus() }}>
		{createPortal(<div className="board-tidy-preview" aria-hidden="true">{plan.slice(0, 300).map(item => {
			const point = editor.pageToScreen({ x: item.x, y: item.y })
			return <div key={item.update.id} style={{ left: point.x, top: point.y, width: item.w * zoom, height: item.h * zoom }} />
		})}</div>, document.body)}
		<DialogTitle>Tidy <small>{count} items</small></DialogTitle>
		<DialogDescription className="sr-only">Preview a layout before applying it to the selection.</DialogDescription>
		<form onSubmit={event => { event.preventDefault(); onApply(draft) }}>
			<div className="board-tidy-layouts" role="group" aria-label="Layout">
				{([['grid', 'Grid', Grid2X2], ['rows', 'Rows', ListFilter], ['masonry', 'Masonry', Columns2], ['stack', 'Stack', Layers2]] as const).map(([layout, label, Icon]) =>
					<button key={layout} type="button" aria-pressed={(draft.layout ?? 'grid') === layout}
						onClick={() => setDraft(current => ({ ...current, layout, fit: layout === 'rows' ? 'compact' : current.fit }))}><Icon size={24} />{label}</button>)}
			</div>
			<label>Columns<input aria-label="Columns" type="number" min={1} max={count} placeholder="Auto" value={draft.columns || ''}
				onChange={event => setDraft(current => ({ ...current, columns: event.target.valueAsNumber || 0 }))} /></label>
			<label>Gap (px)<input aria-label="Gap (px)" type="number" min={0} max={10000} required value={draft.gap}
				onChange={event => setDraft(current => ({ ...current, gap: event.target.valueAsNumber || 0 }))} /></label>
			<div className="board-tidy-field"><span>Fit</span><BoardSelect
				ariaLabel="Fit"
				value={draft.fit}
				align="end"
				onChange={(fit) => setDraft(current => ({ ...current, fit }))}
				options={[
					{ value: 'original', label: 'Equal cells' },
					{ value: 'compact', label: 'Original size' },
					{ value: 'width', label: 'Match width' },
				]}
			/></div>
			<footer><button type="button" onClick={onClose}>Cancel</button><button type="submit">Apply <kbd>↵</kbd></button></footer>
		</form>
	</DialogContent>
}

function CropMaskMenu({ editor }: { editor: Editor }) {
	const hasMedia = useValue(
		'selected croppable media',
		() => getArrangeShapes(editor).some((s) => s.type === 'image' || s.type === 'video'),
		[editor],
	)
	const loneCroppable = useValue(
		'lone croppable media',
		() => {
			const only = editor.getOnlySelectedShape()
			return only && (only.type === 'image' || only.type === 'video') && !editor.isShapeOrAncestorLocked(only)
				? only
				: null
		},
		[editor],
	)
	if (!hasMedia) return null
	const presets: Array<[CropPreset, string]> = [
		['circle', 'Toggle circle mask'],
		['square', 'Crop 1:1 square'],
		['16:9', 'Crop 16:9 wide'],
		['4:3', 'Crop 4:3 classic'],
		['4:5', 'Crop 4:5 portrait'],
		['reset', 'Reset crop & mask'],
	]
	const enterFreeformCrop = () => {
		if (!loneCroppable) return
		if (loneCroppable.type === 'video') {
			croppingVideoIdAtom.set(loneCroppable.id)
		} else {
			editor.setCroppingShape(loneCroppable.id)
			editor.setCurrentTool('select.crop.idle')
		}
	}
	return (
		<Dropdown.Root modal={false}>
			<Dropdown.Trigger className="board-arrange" title="Crop and mask"><Crop size={14} /> Crop</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Content className="board-control-menu" align="end" sideOffset={10} collisionPadding={10}>
					<Dropdown.Label>Crop & Mask</Dropdown.Label>
					{loneCroppable && (
						<>
							<Dropdown.Item onSelect={enterFreeformCrop}>Freeform crop (double-click)</Dropdown.Item>
							<Dropdown.Separator />
						</>
					)}
					{presets.map(([preset, label]) => (
						<Dropdown.Item key={preset} onSelect={() => applyCropPreset(editor, preset)}>{label}</Dropdown.Item>
					))}
				</Dropdown.Content>
			</Dropdown.Portal>
		</Dropdown.Root>
	)
}

const SELECTION_BAR_GAP = 12
const SELECTION_BAR_MARGIN = 8
/** Clearance below a video/GIF so a bottom-flipped selection bar sits underneath the media player bar. */
const MEDIA_PLAYER_CLEARANCE = 42
/** Screen height of a frame's title (tldraw's 24 px heading plus its offset), kept clear by the bar. */
const FRAME_TITLE_SCREEN_H = 30

/**
 * Keeps the selection bar floating just above the selection, like tldraw's contextual
 * toolbars: centred on it, flipped below when the top chrome is in the way, clamped to
 * the free canvas area, and hidden while shapes are being dragged, resized or edited.
 * Position is written straight to the DOM so camera moves don't re-render React.
 */
function useFloatingSelectionBar(editor: Editor, ref: RefObject<HTMLDivElement | null>) {
	useLayoutEffect(() => {
		const el = ref.current
		if (!el) return
		const place = () => {
			const bounds = editor.getSelectionScreenBounds()
			const idle = editor.isInAny('select.idle', 'select.pointing_selection', 'select.pointing_shape',
				'select.pointing_canvas') && !editor.getEditingShapeId()
			if (!bounds || !idle) {
				el.dataset.visible = 'false'
				return
			}
			const view = el.closest('.board-view')?.getBoundingClientRect() ?? editor.getViewportScreenBounds()
			const header = el.closest('.board-view')?.querySelector('.board-header-left')?.getBoundingClientRect()
			const footer = el.closest('.board-view')?.querySelector('.board-view-controls')?.getBoundingClientRect()
			const panel = el.closest('.board-view')?.querySelector('.board-side-panel')?.getBoundingClientRect()
			const top = (header ? header.bottom : view.top) + SELECTION_BAR_MARGIN
			const bottom = (footer ? footer.top : view.bottom) - SELECTION_BAR_MARGIN
			const { offsetWidth: w, offsetHeight: h } = el
			const rightEdge = panel && panel.left - view.left > w + SELECTION_BAR_MARGIN * 2 ? panel.left : view.right
			const minX = view.left + SELECTION_BAR_MARGIN
			const maxX = Math.max(minX, rightEdge - w - SELECTION_BAR_MARGIN)
			const x = Math.min(Math.max(bounds.midX - w / 2, minX), maxX)
			// A lone frame's title sits above its top edge; float the bar above the title, not on it.
			const only = editor.getOnlySelectedShape()
			const titleH = only?.type === 'frame' && editor.getShapePageTransform(only).rotation() === 0 ? FRAME_TITLE_SCREEN_H * getFrameTitleScale(only) : 0
			const hasPlayableMedia = editor.getSelectedShapes().some(
				(s) => s.type === 'video' || (s.type === 'image' && isAnimatedImage(editor, s)),
			)
			let y = bounds.minY - titleH - h - SELECTION_BAR_GAP
			if (y < top) y = bounds.maxY + SELECTION_BAR_GAP + (hasPlayableMedia ? MEDIA_PLAYER_CLEARANCE : 0)
			if (y + h > bottom) y = Math.max(top, Math.min(bounds.minY + SELECTION_BAR_GAP, bottom - h))
			el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
			el.dataset.visible = 'true'
		}
		const stop = react('Board selection bar position', place)
		// The bar changes width with its contents (count, Crop, Download), so re-centre then too.
		const observer = new ResizeObserver(place)
		observer.observe(el)
		window.addEventListener('resize', place)
		return () => {
			stop()
			observer.disconnect()
			window.removeEventListener('resize', place)
		}
	}, [editor, ref])
}

function SelectionBar({
	editor,
	grid,
	setGrid,
	onRename,
}: {
	editor: Editor
	grid: GridSettings
	setGrid: (next: GridSettings) => void
	onRename: () => void
}) {
	const bar = useRef<HTMLDivElement>(null)
	const selection = useValue('Board selection', () => editor.getSelectedShapeIds(), [editor])
	const [mediaReview, setMediaReview] = useState<MediaReview | null>(null)
	const selectedMedia = useValue(
		'Board selected media',
		() => editor.getSelectedShapes().filter((s) => s.type === 'image' || s.type === 'video' || s.type === 'board-link'),
		[editor],
	)
	const hasDownloadable = useValue('Board downloadable media',
		() => getArrangeShapes(editor).some((s) => s.type === 'image' || s.type === 'video'), [editor])
	const reviewItems = useValue('board review selection', () => getArrangeShapes(editor)
		.filter((shape): shape is CompareItem => shape.type === 'image' || shape.type === 'video'), [editor])
	const canCompare = reviewItems.length >= 2 && (reviewItems.every(item => item.type === 'image')
		|| (reviewItems.length === 2 && reviewItems.every(item => item.type === 'video')))
	const selectedImages = reviewItems.filter(item => item.type === 'image')
	const readOnly = useValue('Board read only', () => editor.getIsReadonly(), [editor])
	const video = selection.length === 1 && selectedMedia[0]?.type === 'video' ? selectedMedia[0] : null
	const reviewTarget = useValue(reviewingVideoAtom)
	const reviewing = reviewTarget?.editor === editor && reviewTarget.id === video?.id
	useEffect(() => {
		if (reviewTarget?.editor === editor && reviewTarget.id !== video?.id) reviewingVideoAtom.set(null)
	}, [editor, reviewTarget, video?.id])
	const grouped = useValue('Board selected group', () => editor.getSelectedShapes().some((s) => s.type === 'group'), [editor])
	const frame = useValue('Board selected frame', () => {
		const only = editor.getOnlySelectedShape()
		return only?.type === 'frame' ? { id: only.id, empty: editor.getSortedChildIdsForParent(only.id).length === 0, autoGrid: getFrameGrid(only) } : null
	}, [editor])
	const frameable = useValue('Board frameable selection', () => getFrameableSelection(editor) !== null, [editor])
	// 'spread': a lone pile; 'pile': a lone (unpiled) group or several loose items.
	const pileAction = useValue('Board pile action', () => {
		const only = editor.getOnlySelectedShape()
		if (only) return getPile(only) ? { kind: 'spread' as const, id: only.id } : only.type === 'group' ? { kind: 'pile' as const } : null
		return editor.getSelectedShapeIds().length > 1 ? { kind: 'pile' as const } : null
	}, [editor])
	const summary = useValue('Board selection summary', () => {
		const only = editor.getOnlySelectedShape()
		if (only && (editor.isShapeOfType(only, 'group') || editor.isShapeOfType(only, 'frame'))) {
			const count = editor.getSortedChildIdsForParent(only.id).length
			const kind = getPile(only) ? 'Pile' : only.type === 'group' ? 'Group' : 'Frame'
			return count ? `${kind} · ${count} ${count === 1 ? 'item' : 'items'}` : `${kind} · empty`
		}
		const count = editor.getSelectedShapeIds().length
		return editor.getFocusedGroup() ? `${count} selected · in group` : `${count} selected`
	}, [editor])
	const selectionKind = useValue('selection kind', () => editor.getOnlySelectedShape()?.type, [editor])
	const arrow = useValue('selected arrow', () => {
		const shape = editor.getOnlySelectedShape()
		return shape?.type === 'arrow' && !editor.isShapeOrAncestorLocked(shape) ? shape : null
	}, [editor])
	const attachable = useValue('attachable drawing selection', () => {
		const shapes = editor.getSelectedShapes()
		return shapes.length > 1 && shapes.filter(shape => shape.type === 'image').length === 1
			&& shapes.every(shape => ['image', 'draw', 'highlight'].includes(shape.type) && !editor.isShapeOrAncestorLocked(shape))
	}, [editor])
	useFloatingSelectionBar(editor, bar)
	const run = (label: string, fn: () => void) => {
		editor.markHistoryStoppingPoint(label)
		fn()
		editor.focus()
	}
	return <div ref={bar} className="board-selection-controls" role="group" aria-label="Selection actions" data-visible="false">
		<span>{summary}</span>
		<StyleMenu editor={editor} />
		{arrow && !readOnly && <div className="board-arrow-routes" role="group" aria-label="Arrow route">
			{([['Straight', 'arc', 0, Minus], ['Elbow', 'elbow', 0, CornerUpRight], ['Curve', 'arc', arrow.props.bend || 40, Spline]] as const)
				.map(([label, kind, bend, Icon]) => <button key={label} type="button" aria-label={`${label} arrow`} title={label}
					aria-pressed={arrow.props.kind === kind && (kind === 'elbow' || arrow.props.bend === bend)}
					onClick={() => run(`${label} arrow`, () => editor.updateShape({ id: arrow.id, type: 'arrow', props: { kind, bend } }))}><Icon size={15} /></button>)}
			<button type="button" aria-label="Edit arrow label" title="Edit arrow label" onClick={() => { editor.setEditingShape(arrow.id); editor.focus() }}><Type size={15} /></button>
		</div>}
		{selectedImages.length > 0 && selectedImages.length === reviewItems.length && <BoardImageTools editor={editor} images={selectedImages} />}
		<ArrangeMenu editor={editor} grid={grid} setGrid={setGrid} />
		<CropMaskMenu editor={editor} />
		{selectionKind && <button type="button" title="Select items of the same type" aria-label="Select items of the same type"
			onClick={() => {
				const ids = editor.getSortedChildIdsForParent(editor.getFocusedGroupId())
					.filter(id => editor.getShape(id)?.type === selectionKind && !editor.isShapeOrAncestorLocked(id))
				editor.setSelectedShapes(ids)
				editor.focus()
			}}><Scan size={16} /></button>}
		{canCompare && <button type="button" aria-label="Compare media" title="Compare"
			onClick={() => setMediaReview({ kind: 'compare', items: reviewItems })}><Columns2 size={16} /></button>}
		{reviewItems.length > 0 && !readOnly && <button type="button" aria-label="Cull media" title="Cull"
			onClick={() => setMediaReview({ kind: 'cull', items: reviewItems })}><Flag size={16} /></button>}
		{mediaReview && <BoardCompare editor={editor} review={mediaReview} onClose={() => setMediaReview(null)} />}
		{video && !readOnly && (
			<button type="button" title="Video review" aria-label="Video review" aria-pressed={reviewing}
				onClick={() => {
					if (video.props.playing) {
						editor.run(() => editor.updateShape({ id: video.id, type: 'video', props: { playing: false } }), { history: 'ignore' })
					}
					reviewingVideoAtom.set(reviewing ? null : { editor, id: video.id })
				}}>
				<Film size={16} />
			</button>
		)}
		{selectedMedia.length > 0 && (
			<button type="button" title="Focus view (Space)" aria-label="Focus view" onClick={() => openInFocusView(selectedMedia[0].id)}>
				<Maximize2 size={16} />
			</button>
		)}
		{!readOnly && (
			<button type="button" title="Name selection (Tab / F2)" aria-label="Name selection" onClick={onRename}>
				<TextCursorInput size={16} />
			</button>
		)}
		{hasDownloadable && (
			<button type="button" title="Download original file(s)" aria-label="Download originals" onClick={() => void downloadSelectedOriginals(editor)}>
				<Download size={16} />
			</button>
		)}
		{!readOnly && frame && <>
			<button type="button" aria-label="Auto grid" title="Auto grid for this frame" aria-pressed={!!frame.autoGrid}
				onClick={() => {
					const shape = editor.getShape(frame.id)
					if (shape?.type !== 'frame' || editor.isShapeOrAncestorLocked(shape)) return
					const next = frame.autoGrid ? null : { columns: grid.columns, gap: grid.gap }
					run(next ? 'Enable frame auto grid' : 'Disable frame auto grid', () => {
						editor.updateShape({ id: frame.id, type: 'frame', meta: { boardFrameGrid: next } })
						if (next) editor.updateShapes(layoutFrameGrid(editor, shape, next))
					})
				}}><Layers2 size={16} /></button>
			<button type="button" title="Rename frame" aria-label="Rename frame" onClick={() => {
				editor.select(frame.id)
				editor.setEditingShape(frame.id)
				editor.setCurrentTool('select.editing_shape')
			}}><Pencil size={16} /></button>
			<button type="button" title="Fit frame to contents" aria-label="Fit frame to contents" disabled={frame.empty}
				onClick={() => run('Fit frame to contents', () => fitFrameToContent(editor, frame.id))}><Scan size={16} /></button>
			<button type="button" title="Remove frame, keep contents" aria-label="Remove frame, keep contents"
				onClick={() => run('Remove frame', () => removeFrame(editor, [frame.id]))}><SquareDashed size={16} /></button>
		</>}
		{!readOnly && pileAction?.kind === 'pile' && (
			<button type="button" title={`Pile up (${shiftKey}P)`} aria-label="Pile up" onClick={() => { pileSelection(editor); editor.focus() }}>
				<Layers2 size={16} />
			</button>
		)}
		{!readOnly && pileAction?.kind === 'spread' && (
			<button type="button" title={`Spread pile (${shiftKey}P)`} aria-label="Spread pile" onClick={() => { spreadGroup(editor, pileAction.id); editor.focus() }}>
				<Expand size={16} />
			</button>
		)}
		{!readOnly && grouped && (
			<button type="button" title="Ungroup (G)" aria-label="Ungroup" onClick={() => run('Ungroup', () => editor.ungroupShapes(selection))}>
				<Ungroup size={17} />
			</button>
		)}
		{!readOnly && !grouped && selection.length > 1 && (
			<button type="button" title={attachable ? 'Attach drawings (G)' : 'Group (G)'} aria-label={attachable ? 'Attach drawings' : 'Group'}
				onClick={() => run(attachable ? 'Attach drawings' : 'Group', () => editor.groupShapes(selection))}>
				<Group size={17} />
			</button>
		)}
		{!readOnly && frameable && (
			<button type="button" title={`Frame selection (${shiftKey}F)`} aria-label="Frame selection" onClick={() => { frameSelection(editor); editor.focus() }}>
				<Frame size={16} />
			</button>
		)}
		<button type="button" title="Duplicate selection" aria-label="Duplicate selection" onClick={() => {
			editor.markHistoryStoppingPoint('Duplicate selection')
			editor.duplicateShapes(selection, { x: 16, y: 16 })
			editor.focus()
		}}><Copy size={17} /></button>
		<button type="button" title="Delete selection" aria-label="Delete selection" onClick={() => {
			editor.markHistoryStoppingPoint('Delete selection')
			editor.deleteShapes(selection)
			editor.focus()
		}}><Trash2 size={17} /></button>
	</div>
}

function ZoomReadout({ editor }: { editor: Editor }) {
	const zoom = useValue('Board zoom', () => editor.getZoomLevel() * 100, [editor])
	const zoomLabel = zoom < 1 ? zoom.toFixed(1) : Math.floor(zoom)
	return (
		<button type="button" className="board-zoom-level" aria-label={`Reset zoom from ${zoomLabel}%`} title="Reset zoom" onClick={() => smoothResetZoom(editor)}>
			{zoomLabel}%
		</button>
	)
}

export function BoardCanvasControls({
	editor,
	showMinimap,
	onToggleMinimap,
	onOpenCloudImport,
	onOpenMiroImport,
	onImportFolderFiles,
	namingConfig,
	onNamingConfigChange,
	mediaLabels,
	onMediaLabelsChange,
}: {
	editor: Editor
	showMinimap: boolean
	onToggleMinimap: () => void
	onOpenCloudImport: () => void
	onOpenMiroImport: () => void
	onImportFolderFiles: (files: File[], label: string) => void
	namingConfig: NamingConfig
	onNamingConfigChange: (patch: Partial<NamingConfig>) => void
	mediaLabels: boolean
	onMediaLabelsChange: (visible: boolean) => void
}) {
	const input = useRef<HTMLInputElement>(null)
	const folderInput = useRef<HTMLInputElement>(null)
	const activeTool = useValue('active Board tool', () => editor.getCurrentToolId(), [editor])
	const drawSize = useValue('drawing size', () => editor.getStyleForNextShape(DefaultSizeStyle), [editor])
	const strokeColor = useValue('drawing colour', () => editor.getStyleForNextShape(DefaultColorStyle), [editor])
	const [drawingTool, setDrawingTool] = useState<'draw' | 'marker'>('draw')
	const activeDockTool = activeTool === 'draw' ? drawingTool : activeTool
	const readOnly = useValue('Board read only', () => editor.getIsReadonly(), [editor])
	const hasSelection = useValue('Board has selection', () => editor.getSelectedShapeIds().length > 0, [editor])
	const emptyPage = useValue('Empty canvas', () => editor.getCurrentPageShapeIds().size === 0, [editor])
	const canUndo = useValue('Board can undo', () => editor.canUndo(), [editor])
	const canRedo = useValue('Board can redo', () => editor.canRedo(), [editor])
	const smartAuto = useValue('Board smart autoplay', () => smartAutoplayAtom.get(), [])
	const isCroppingVideo = useValue('Board cropping video', () => croppingVideoIdAtom.get() !== null, [])
	const [grid, setGrid] = useState(defaultGrid)
	const [lasso, setLasso] = useState(false)
	const [renameOpen, setRenameOpen] = useState(false)
	const [namesToast, setNamesToast] = useState<string | null>(null)
	const namesToastTimer = useRef<number | null>(null)
	const namingConfigRef = useRef(namingConfig)
	namingConfigRef.current = namingConfig
	const onNamingConfigChangeRef = useRef(onNamingConfigChange)
	onNamingConfigChangeRef.current = onNamingConfigChange
	const mediaLabelsRef = useRef(mediaLabels)
	mediaLabelsRef.current = mediaLabels
	const onMediaLabelsChangeRef = useRef(onMediaLabelsChange)
	onMediaLabelsChangeRef.current = onMediaLabelsChange
	const selectTool = (id: string) => {
		setLasso(false)
		if (id === 'draw' || id === 'marker') setDrawingTool(id)
		if (id === 'draw' || id === 'marker' || id === 'highlight') {
			editor.setStyleForNextShapes(DefaultSizeStyle, id === 'draw' ? 's' : id === 'marker' ? 'l' : 'xl')
		}
		editor.setCurrentTool(id === 'marker' ? 'draw' : id)
		editor.focus()
	}
	const showToast = (message: string | null, ms = 1300) => {
		if (!message) return
		setNamesToast(message)
		if (namesToastTimer.current) window.clearTimeout(namesToastTimer.current)
		namesToastTimer.current = window.setTimeout(() => setNamesToast(null), ms)
	}

	useEffect(() => {
		if (!hasSelection) setRenameOpen(false)
	}, [hasSelection])
	useEffect(() => () => {
		if (namesToastTimer.current) window.clearTimeout(namesToastTimer.current)
	}, [])

	useEffect(() => {
		const onCopy = (event: ClipboardEvent) => {
			handleEnhancedMediaCopy(editor, event, (msg) => {
				setNamesToast(msg)
				if (namesToastTimer.current) window.clearTimeout(namesToastTimer.current)
				namesToastTimer.current = window.setTimeout(() => setNamesToast(null), 1500)
			})
		}
		const onPaste = (event: ClipboardEvent) => {
			handleEnhancedBoardPaste(editor, event)
		}
		window.addEventListener('copy', onCopy, true)
		window.addEventListener('paste', onPaste, true)
		return () => {
			window.removeEventListener('copy', onCopy, true)
			window.removeEventListener('paste', onPaste, true)
		}
	}, [editor])

	useEffect(() => {
		const TEXT_FIELD_SELECTOR =
			'input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [role="dialog"], [role="menu"]'
		const isEditableElement = (el: Element | null) =>
			Boolean(el && ((el instanceof HTMLElement && el.isContentEditable) || el.closest(TEXT_FIELD_SELECTOR)))
		function onKey(event: KeyboardEvent) {
			const targetEl = event.target instanceof Element ? event.target : null
			const activeEl = document.activeElement instanceof Element ? document.activeElement : null
			const inTextOrOverlay = isEditableElement(targetEl) || isEditableElement(activeEl)
			if (event.repeat || event.defaultPrevented || editor.getEditingShapeId() || inTextOrOverlay) return

			const mod = event.ctrlKey || event.metaKey
			const isZero = event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0'
			if (mod && !event.altKey && !event.shiftKey && isZero) {
				event.preventDefault()
				event.stopPropagation()
				const selectionBounds = editor.getSelectionPageBounds()
				if (selectionBounds) {
					smoothZoomToBounds(editor, selectionBounds, 72, 260)
				} else {
					smoothZoomToFit(editor, 260)
				}
				return
			}

			if (!mod && !event.altKey && event.shiftKey && event.key.toLowerCase() === 'n') {
				event.preventDefault()
				event.stopPropagation()
				const next = namingConfigRef.current.labels === 'always' ? 'off' : 'always'
				onNamingConfigChangeRef.current({ labels: next })
				setNamesToast(next === 'always' ? 'Names: Always' : 'Names: Off')
				if (namesToastTimer.current) window.clearTimeout(namesToastTimer.current)
				namesToastTimer.current = window.setTimeout(() => setNamesToast(null), 1300)
				return
			}

			if (!mod && !event.altKey && event.shiftKey && event.key.toLowerCase() === 'l') {
				event.preventDefault()
				event.stopPropagation()
				const next = !mediaLabelsRef.current
				onMediaLabelsChangeRef.current(next)
				setNamesToast(next ? 'Labels: On' : 'Labels: Off')
				if (namesToastTimer.current) window.clearTimeout(namesToastTimer.current)
				namesToastTimer.current = window.setTimeout(() => setNamesToast(null), 1300)
				return
			}

			// 1–9 fly to the page's frames in reading order (viewpoints). Shift+1 stays tldraw's fit.
			const digit = /^Digit([1-9])$/.exec(event.code)?.[1] ?? /^Numpad([1-9])$/.exec(event.code)?.[1]
			if (digit && !mod && !event.altKey && !event.shiftKey && editor.getInstanceState().isFocused) {
				if (goToViewpointNumber(editor, Number(digit))) {
					event.preventDefault()
					event.stopPropagation()
				}
				return
			}

			if (!readOnly && !mod && !event.altKey && !event.shiftKey && event.key === 'F2' && editor.isIn('select.idle') && editor.getSelectedShapeIds().length > 0) {
				event.preventDefault()
				event.stopPropagation()
				setRenameOpen(true)
				return
			}

			const isDeleteKey =
				event.key === 'Delete' ||
				event.key === 'Backspace' ||
				event.key === 'Del' ||
				event.code === 'Delete' ||
				event.code === 'Backspace'
			if (
				!readOnly &&
				!mod &&
				!event.altKey &&
				!event.shiftKey &&
				isDeleteKey &&
				!croppingVideoIdAtom.get() &&
				!editor.getCroppingShapeId()
			) {
				const deletable = editor.getSelectedShapeIds().filter((id) => !editor.isShapeOrAncestorLocked(id))
				if (deletable.length > 0) {
					event.preventDefault()
					event.stopPropagation()
					event.stopImmediatePropagation()
					editor.markHistoryStoppingPoint('Delete selection')
					editor.deleteShapes(deletable)
					editor.focus()
				}
				return
			}

			if (readOnly || !editor.getInstanceState().isFocused || !editor.isIn('select.idle')) return

			if (!mod && !event.altKey && !event.shiftKey && event.key === 'Tab' && editor.getSelectedShapeIds().length > 0) {
				event.preventDefault()
				event.stopPropagation()
				setRenameOpen(true)
				return
			}

			const ids = getArrangeShapes(editor).map(shape => shape.id)
			const multiple = ids.length > 1
			const key = event.key.toLowerCase()

			if (!mod && !event.altKey && !event.shiftKey && key === 'y' && multiple) {
				event.preventDefault()
				event.stopPropagation()
				tidyGrid(editor, grid)
				return
			}

			// Shift+F frames the selection (plain F stays tldraw's Frame tool).
			if (!mod && !event.altKey && event.shiftKey && key === 'f' && getFrameableSelection(editor)) {
				event.preventDefault()
				event.stopPropagation()
				frameSelection(editor)
				return
			}

			// G toggles grouping: ungroup a selected group (or pile), group several items. With
			// nothing to group it falls through to tldraw's G (the Shape tool).
			if (!mod && !event.altKey && !event.shiftKey && key === 'g') {
				const only = editor.getOnlySelectedShape()
				const selected = editor.getSelectedShapeIds()
				if (only?.type === 'group' || selected.length > 1) {
					event.preventDefault()
					event.stopPropagation()
					editor.markHistoryStoppingPoint(only ? 'Ungroup' : 'Group')
					if (only) editor.ungroupShapes([only.id])
					else editor.groupShapes(selected)
				}
				return
			}

			// P / X / U flag the selection: pick, reject, clear (a lone frame or group flags its contents).
			// Without a selection X stays tldraw's draw-tool alias.
			if (!mod && !event.altKey && !event.shiftKey && (key === 'p' || key === 'x' || key === 'u') && editor.getSelectedShapeIds().length > 0) {
				event.preventDefault()
				event.stopPropagation()
				showToast(applyFlag(editor, key === 'p' ? 'pick' : key === 'x' ? 'reject' : null))
				return
			}

			// Shift+P toggles a pile: spread a selected pile, or pile a group / several items.
			if (!mod && !event.altKey && event.shiftKey && key === 'p') {
				const only = editor.getOnlySelectedShape()
				const pile = getPile(only)
				if (pile || only?.type === 'group' || editor.getSelectedShapeIds().length > 1) {
					event.preventDefault()
					event.stopPropagation()
					if (pile) spreadGroup(editor, only!.id)
					else pileSelection(editor)
				}
				return
			}

			if (mod && !event.altKey && !event.shiftKey && key === 'p') {
				event.preventDefault()
				event.stopPropagation()
				if (multiple) tidyGrid(editor, grid)
				else autoLayoutBoard(editor)
				return
			}

			if (!mod || !multiple) return
			const arrowDir =
				event.key === 'ArrowLeft' ? 'left' :
				event.key === 'ArrowRight' ? 'right' :
				event.key === 'ArrowUp' ? 'top' :
				event.key === 'ArrowDown' ? 'bottom' : null
			if (!arrowDir) return

			if (!event.altKey && !event.shiftKey) {
				event.preventDefault()
				event.stopPropagation()
				pushAlignSelection(editor, arrowDir, grid.gap)
			} else if (event.altKey && !event.shiftKey) {
				event.preventDefault()
				event.stopPropagation()
				matchSelectionSize(editor, arrowDir === 'left' || arrowDir === 'right' ? 'width' : 'height')
			} else if (event.shiftKey && !event.altKey) {
				event.preventDefault()
				event.stopPropagation()
				const axis = arrowDir === 'left' || arrowDir === 'right' ? 'horizontal' : 'vertical'
				editor.markHistoryStoppingPoint(`Stack ${axis}ly`)
				editor.stackShapes(ids, axis, grid.gap)
			}
		}
		window.addEventListener('keydown', onKey, true)
		return () => window.removeEventListener('keydown', onKey, true)
	}, [editor, readOnly, grid])

	const dockTools = tools.filter(tool => !readOnly || tool.id === 'select' || tool.id === 'hand')
	return <div className="board-canvas-controls">
		<BoardViewpoints editor={editor} />
		{emptyPage && !readOnly && !lasso && activeTool === 'select' && <section className="board-empty-canvas" aria-label="Empty board">
			<h2>An empty board</h2>
			<p>Drop images, videos or a folder anywhere. Paste a link to add it to the canvas.</p>
			<div>
				<button className="is-primary" type="button" onClick={() => input.current?.click()}><ImagePlus size={16} /> Add media</button>
				<button type="button" onClick={() => folderInput.current?.click()}><FolderUp size={16} /> Import folder</button>
				<button type="button" onClick={onOpenCloudImport}><Link2 size={16} /> Add link</button>
				<button type="button" onClick={onOpenMiroImport}><CloudDownload size={16} /> From Miro</button>
			</div>
		</section>}
		{lasso && <BoardLasso editor={editor} onClose={() => setLasso(false)} />}
		{!lasso && ['draw', 'highlight', 'eraser'].includes(activeTool) && <div className="board-stroke-options" role="toolbar" aria-label="Drawing options">
			{([['draw', 'Pen', Pencil], ['marker', 'Marker', PenLine], ['highlight', 'Highlighter', Highlighter], ['eraser', 'Eraser', Eraser]] as const)
				.map(([id, label, Icon]) => <button type="button" className="board-stroke-tool" key={id} title={label} aria-label={label + ' tool'} aria-pressed={activeDockTool === id}
					onClick={() => selectTool(id)}><Icon size={15} /></button>)}
			<div className="board-stroke-colours" role="group" aria-label="Stroke colour">
			{([['black', '#111'], ['white', '#fff'], ['red', '#e5484d'], ['orange', '#f76b15'], ['yellow', '#ffc53d'], ['green', '#30a46c'], ['violet', '#8e4ec6']] as const)
				.map(([color, hex]) => <button key={color} type="button" aria-label={`Stroke colour: ${color}`} aria-pressed={strokeColor === color}
					onClick={() => { editor.setStyleForNextShapes(DefaultColorStyle, color); editor.focus() }}>
					<span style={{ background: hex }} />
				</button>)}
			</div>
			{activeTool !== 'eraser' && <div className="board-stroke-weights" role="group" aria-label="Stroke weight">
				{([['s', 'Thin', 2], ['m', 'Medium', 4], ['l', 'Thick', 7], ['xl', 'Extra thick', 9]] as const)
					.map(([size, label, pixels]) => <button key={size} type="button" aria-label={`${label} stroke`} title={label}
						aria-pressed={drawSize === size} onClick={() => { editor.setStyleForNextShapes(DefaultSizeStyle, size); editor.focus() }}>
						<i style={{ height: pixels }} />
					</button>)}
			</div>}
			{activeTool === 'draw' && <span className="board-straight-hint"><kbd>Shift</kbd> Straight stroke</span>}
		</div>}
		<div className="board-tool-rail" role="toolbar" aria-label="Tools">
			{dockTools.map(({ id, label, shortcut, icon: Icon, group }, i) => <Fragment key={id}>
				{i > 0 && dockTools[i - 1].group !== group && <span className="board-tool-divider" aria-hidden="true" />}
				<button type="button" className="board-tool" data-tool={id} data-tip={shortcut ? `${label} · ${shortcut}` : label} aria-label={label} aria-pressed={activeDockTool === id} title={shortcut ? `${label} (${shortcut})` : label} onClick={() => selectTool(id)}>
					<Icon size={17} strokeWidth={1.7} />{id === 'draw' && <i className="board-pen-dot" aria-hidden="true" />}<span>{label}</span><kbd>{shortcut}</kbd>
				</button>
				{id === 'frame' && <button type="button" className="board-tool" aria-label="Lasso selection" title="Lasso selection"
					data-tip="Lasso selection" aria-pressed={lasso} onClick={() => { editor.setCurrentTool('select'); setLasso(value => !value) }}>
					<Lasso size={17} strokeWidth={1.7} />
				</button>}
			</Fragment>)}
			{!readOnly && <>
				<input ref={input} type="file" accept="image/*,video/*" multiple hidden onChange={event => {
					const files = Array.from(event.currentTarget.files ?? [], withInferredMediaType)
					event.currentTarget.value = ''
					if (files.length >= 8) {
						onImportFolderFiles(files, `${files.length} files`)
					} else if (files.length) {
						void editor.putExternalContent({ type: 'files', files, point: editor.getViewportPageBounds().center })
							.catch(error => window.alert(error instanceof Error ? error.message : 'Could not insert media.'))
					}
					editor.focus()
				}} />
				<input
					ref={folderInput}
					type="file"
					multiple
					hidden
					{...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
					onChange={(event) => {
						const files = Array.from(event.currentTarget.files ?? [])
						event.currentTarget.value = ''
						if (files.length) {
							const folderName = files[0]?.webkitRelativePath?.split('/')[0] || `${files.length} files`
							onImportFolderFiles(files, folderName)
						}
						editor.focus()
					}}
				/>
				<span className="board-tool-divider" aria-hidden="true" />
				<Dropdown.Root modal={false}>
					<Dropdown.Trigger className="board-tool" data-tool="media" data-tip="Add media" aria-label="Add media" title="Add media"><ImagePlus size={17} /></Dropdown.Trigger>
					<Dropdown.Portal><Dropdown.Content className="board-control-menu" side="top" sideOffset={8}>
						<Dropdown.Item onSelect={() => input.current?.click()}><ImagePlus size={15} /> Add media files</Dropdown.Item>
						<Dropdown.Item onSelect={() => folderInput.current?.click()}><FolderUp size={15} /> Import folder</Dropdown.Item>
						<Dropdown.Item onSelect={onOpenCloudImport}><Link2 size={15} /> Add link or embed</Dropdown.Item>
					</Dropdown.Content></Dropdown.Portal>
				</Dropdown.Root>
			</>}
		</div>
		{!readOnly && hasSelection && !renameOpen && !isCroppingVideo && <SelectionBar editor={editor} grid={grid} setGrid={setGrid} onRename={() => setRenameOpen(true)} />}
		{!readOnly && hasSelection && (
			<BoardRenamePopover
				editor={editor}
				open={renameOpen}
				config={namingConfig}
				onConfigChange={onNamingConfigChange}
				onClose={() => setRenameOpen(false)}
			/>
		)}
		{namesToast && (
			<div className="board-names-toast" role="status" aria-live="polite">{namesToast}</div>
		)}
		<div className="board-view-controls" role="group" aria-label="View and history">
			{!readOnly && <div className="board-history">
				<button type="button" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={() => { editor.undo(); editor.focus() }}><Undo2 size={17} /></button>
				<button type="button" aria-label="Redo" title="Redo" disabled={!canRedo} onClick={() => { editor.redo(); editor.focus() }}><Redo2 size={17} /></button>
			</div>}
			<div className="board-camera">
				<button
					type="button"
					aria-label="Toggle autoplay visible media"
					aria-pressed={smartAuto}
					className={smartAuto ? 'is-active' : ''}
					title={smartAuto ? 'Autoplay visible: ON' : 'Autoplay visible: OFF'}
					onClick={() => {
						const next = !smartAuto
						setSmartAutoplayEnabled(next, editor)
						setNamesToast(next ? 'Autoplay visible: On' : 'Autoplay visible: Off')
						if (namesToastTimer.current) window.clearTimeout(namesToastTimer.current)
						namesToastTimer.current = window.setTimeout(() => setNamesToast(null), 1300)
					}}
				>
					{smartAuto ? <Play size={14} fill="currentColor" /> : <PlayCircle size={16} />}
				</button>
				<button type="button" aria-label="Toggle minimap" aria-pressed={showMinimap} className={showMinimap ? 'is-active' : ''} title="Minimap (M)" onClick={onToggleMinimap}>
					<Map size={16} />
				</button>
				<button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => smoothStepZoom(editor, 'out')}><Minus size={17} /></button>
				<ZoomReadout editor={editor} />
				<button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => smoothStepZoom(editor, 'in')}><Plus size={17} /></button>
				<button type="button" aria-label="Fit board" title={`Fit board (${modKey}0 fits selection)`} onClick={() => smoothZoomToFit(editor, 260)}><Maximize size={16} /></button>
			</div>
		</div>
	</div>
}
