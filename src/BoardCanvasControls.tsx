import { useRef } from 'react'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import {
	ArrowDown, ArrowUp, ArrowUpRight, Check, ChevronDown, Copy, Eraser, Frame, Hand,
	ImagePlus, Layers3, Maximize, Minus, MousePointer2, Pencil, Plus, Redo2, Square,
	StickyNote, Trash2, Type, Undo2,
} from 'lucide-react'
import { PageRecordType, getIndexAbove, getIndexBelow, getIndexBetween, useValue, type Editor, type TLPage } from 'tldraw'

const tools = [
	{ id: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2 },
	{ id: 'hand', label: 'Pan', shortcut: 'H', icon: Hand },
	{ id: 'draw', label: 'Draw', shortcut: 'D', icon: Pencil },
	{ id: 'note', label: 'Sticky', shortcut: 'N', icon: StickyNote },
	{ id: 'text', label: 'Text', shortcut: 'T', icon: Type },
	{ id: 'geo', label: 'Shape', shortcut: 'R', icon: Square },
	{ id: 'arrow', label: 'Connector', shortcut: 'A', icon: ArrowUpRight },
	{ id: 'frame', label: 'Frame', shortcut: 'F', icon: Frame },
	{ id: 'eraser', label: 'Eraser', shortcut: 'E', icon: Eraser },
]

export function BoardPages({ editor }: { editor: Editor }) {
	const pages = useValue('board pages', () => editor.getPages(), [editor])
	const current = useValue('board current page', () => editor.getCurrentPage(), [editor])
	const readOnly = useValue('board read only', () => editor.getIsReadonly(), [editor])
	const currentIndex = pages.findIndex(page => page.id === current.id)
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
	const rename = (page: TLPage) => {
		const name = window.prompt('Rename page', page.name)?.trim()
		if (name) editor.updatePage({ id: page.id, name })
	}

	return <Dropdown.Root modal={false}>
		<Dropdown.Trigger className="board-page-trigger" aria-label={`Pages: ${current.name}`}>
			<Layers3 size={16} /><span>{current.name}</span><ChevronDown size={13} />
		</Dropdown.Trigger>
		<Dropdown.Portal>
			<Dropdown.Content className="board-control-menu board-page-shelf" sideOffset={10} align="start" collisionPadding={10}>
				<Dropdown.Label>Pages</Dropdown.Label>
				{pages.map((page, index) => (
					<Dropdown.Item key={page.id} className="board-page-row" data-current={page.id === current.id} onSelect={() => editor.setCurrentPage(page.id)}>
						<span className="board-page-index">{index + 1}</span><span>{page.name}</span>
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
					<Dropdown.Item disabled={pages.length <= 1} onSelect={() => {
						if (window.confirm(`Delete “${current.name}”?`)) editor.deletePage(current.id)
					}}><Trash2 size={16} /> Delete current page</Dropdown.Item>
				</>}
			</Dropdown.Content>
		</Dropdown.Portal>
	</Dropdown.Root>
}

export function BoardCanvasControls({ editor }: { editor: Editor }) {
	const input = useRef<HTMLInputElement>(null)
	const activeTool = useValue('active Board tool', () => editor.getCurrentToolId(), [editor])
	const readOnly = useValue('Board read only', () => editor.getIsReadonly(), [editor])
	const selection = useValue('Board selection', () => editor.getSelectedShapeIds(), [editor])
	const canUndo = useValue('Board can undo', () => editor.canUndo(), [editor])
	const canRedo = useValue('Board can redo', () => editor.canRedo(), [editor])
	const zoom = useValue('Board zoom', () => editor.getZoomLevel() * 100, [editor])
	const zoomLabel = zoom < 1 ? zoom.toFixed(1) : Math.floor(zoom)
	const selectTool = (id: string) => {
		editor.setCurrentTool(id)
		editor.focus()
	}

	return <div className="board-canvas-controls">
		<div className="board-tool-rail" role="toolbar" aria-label="Drawing tools">
			{tools.filter(tool => !readOnly || tool.id === 'select' || tool.id === 'hand').map(({ id, label, shortcut, icon: Icon }) =>
				<button type="button" key={id} className="board-tool" data-tool={id} aria-label={label} aria-pressed={activeTool === id} title={`${label} (${shortcut})`} onClick={() => selectTool(id)}>
					<Icon size={19} strokeWidth={1.8} /><span>{label}</span>
				</button>
			)}
			{!readOnly && <>
				<input ref={input} type="file" accept="image/*,video/*" multiple hidden onChange={event => {
					const files = Array.from(event.currentTarget.files ?? [])
					event.currentTarget.value = ''
					if (files.length) void editor.putExternalContent({ type: 'files', files, point: editor.getViewportPageBounds().center })
						.catch(error => window.alert(error instanceof Error ? error.message : 'Could not insert media.'))
					editor.focus()
				}} />
				<button type="button" className="board-tool" data-tool="media" aria-label="Add media" title="Add media" onClick={() => input.current?.click()}>
					<ImagePlus size={19} strokeWidth={1.8} /><span>Media</span>
				</button>
			</>}
		</div>
		{!readOnly && selection.length > 0 && <div className="board-selection-controls" role="group" aria-label="Selection actions">
			<span>{selection.length} selected</span>
			<button type="button" title="Duplicate selection" aria-label="Duplicate selection" onClick={() => { editor.duplicateShapes(selection, { x: 16, y: 16 }); editor.focus() }}><Copy size={17} /></button>
			<button type="button" title="Delete selection" aria-label="Delete selection" onClick={() => { editor.deleteShapes(selection); editor.focus() }}><Trash2 size={17} /></button>
		</div>}
		<div className="board-view-controls" role="group" aria-label="View and history">
			{!readOnly && <div className="board-history">
				<button type="button" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={() => { editor.undo(); editor.focus() }}><Undo2 size={17} /></button>
				<button type="button" aria-label="Redo" title="Redo" disabled={!canRedo} onClick={() => { editor.redo(); editor.focus() }}><Redo2 size={17} /></button>
			</div>}
			<div className="board-camera">
				<button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => editor.zoomOut()}><Minus size={17} /></button>
				<button type="button" className="board-zoom-level" aria-label={`Reset zoom from ${zoomLabel}%`} title="Reset zoom" onClick={() => editor.resetZoom()}>{zoomLabel}%</button>
				<button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => editor.zoomIn()}><Plus size={17} /></button>
				<button type="button" aria-label="Fit board" title="Fit board" onClick={() => editor.zoomToFit()}><Maximize size={16} /></button>
			</div>
		</div>
	</div>
}
