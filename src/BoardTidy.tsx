// Tidy: lay the selection out as a grid, rows, masonry or a pile. The panel previews on the board
// itself (the real items move; where they were stays as faint ghosts) and Cancel puts everything back.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { useValue, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import { getArrangeShapes, getSortedShapeIds, type SortMode } from './boardPowerTools'
import { computePilePartials, pileSelection } from './boardPiles'
import { MakeIcon } from './boardMakeIcons'

export type TidyLayout = 'grid' | 'rows' | 'masonry' | 'stack'
/** original: keep sizes · width: match sizes · fill: justify rows · compact: keep sizes, packed (legacy) */
export type TidyFit = 'original' | 'compact' | 'width' | 'fill'
export type TidySort = 'position' | SortMode
export type GridSettings = { columns: number; gap: number; fit: TidyFit; layout?: TidyLayout; sort?: TidySort }
export const defaultGrid: GridSettings = { columns: 0, gap: 24, fit: 'original', layout: 'grid', sort: 'position' }

type Box = { x: number; y: number; w: number; h: number }

function canScale(editor: Editor, shape: TLShape) {
	return (shape.type === 'image' || shape.type === 'video') && editor.getShapePageTransform(shape).rotation() === 0
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

export function getTidyPlan(editor: Editor, settings: GridSettings, targets: TLShape[] = getArrangeShapes(editor), order?: TLShapeId[]) {
	const shapes = targets.filter(shape => !editor.isShapeOrAncestorLocked(shape))
	if (shapes.length < 2 || editor.getIsReadonly()) return []
	const items = shapes.flatMap(shape => {
		const bounds = editor.getShapePageBounds(shape)
		return bounds ? [{ shape, bounds, scalable: canScale(editor, shape) }] : []
	})
	const rank = order ? new Map(order.map((id, index) => [id, index])) : null
	items.sort((a, b) => rank
		? (rank.get(a.shape.id) ?? Infinity) - (rank.get(b.shape.id) ?? Infinity)
		: a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x)
	const n = items.length
	const columns = Math.max(1, Math.min(settings.columns || Math.ceil(Math.sqrt(n)), n))
	const { gap, fit } = settings
	const layout = settings.layout ?? 'grid'
	const left = Math.min(...items.map(item => item.bounds.x))
	const top = Math.min(...items.map(item => item.bounds.y))
	const maxW = Math.max(...items.map(item => item.bounds.w))
	const maxH = Math.max(...items.map(item => item.bounds.h))
	const medW = median(items.map(item => item.bounds.w))
	const medH = median(items.map(item => item.bounds.h))
	/** An item's size after scaling it to `w` or `h` (keeping its aspect), when it may be resized. */
	const sized = (item: typeof items[number], target: { w?: number; h?: number }) => {
		if (!item.scalable || item.bounds.w <= 0 || item.bounds.h <= 0) return { w: item.bounds.w, h: item.bounds.h }
		const scale = target.w ? target.w / item.bounds.w : target.h! / item.bounds.h
		return { w: item.bounds.w * scale, h: item.bounds.h * scale }
	}
	const boxes: Box[] = []

	if (layout === 'stack') {
		items.forEach((item, index) => boxes.push({ x: left + index * gap, y: top + index * gap, w: item.bounds.w, h: item.bounds.h }))
	} else if (layout === 'masonry') {
		const laneW = fit === 'original' || fit === 'compact' ? maxW : medW
		const lanes = Array(columns).fill(top) as number[]
		for (const item of items) {
			const size = fit === 'original' || fit === 'compact' ? { w: item.bounds.w, h: item.bounds.h } : sized(item, { w: laneW })
			const lane = lanes.indexOf(Math.min(...lanes))
			boxes.push({ x: left + lane * (laneW + gap), y: lanes[lane], ...size })
			lanes[lane] += size.h + gap
		}
	} else if (layout === 'rows' || fit === 'fill') {
		// Rows flow left to right and wrap at the target width; Fill justifies every full row to it.
		const rowWidth = columns * medW + (columns - 1) * gap
		const sizes = items.map(item => fit === 'width' || fit === 'fill' ? sized(item, { h: medH }) : { w: item.bounds.w, h: item.bounds.h })
		const rows: number[][] = []
		let used = 0
		sizes.forEach((size, index) => {
			const row = rows[rows.length - 1]
			const fixedCount = layout === 'grid'
			if (!row || (fixedCount ? row.length >= columns : used + size.w > rowWidth + 0.5 && row.length > 0)) {
				rows.push([index])
				used = size.w + gap
			} else {
				row.push(index)
				used += size.w + gap
			}
		})
		let y = top
		rows.forEach((row, rowIndex) => {
			const natural = row.reduce((sum, index) => sum + sizes[index].w, 0)
			const full = rowIndex < rows.length - 1 || natural + (row.length - 1) * gap > rowWidth * 0.75
			const available = rowWidth - (row.length - 1) * gap
			const canFill = fit === 'fill' && full && natural > 0 && available > row.length * 24 && row.every(index => items[index].scalable)
			const scale = canFill ? available / natural : 1
			let x = left
			let height = 0
			for (const index of row) {
				const w = sizes[index].w * scale
				const h = sizes[index].h * scale
				boxes[index] = { x, y, w, h }
				x += w + gap
				height = Math.max(height, h)
			}
			y += height + gap
		})
	} else {
		// Grid: one cell per item. Keep = equal cells, Match = media scaled to one width, compact = packed.
		const cellW = Array(columns).fill(0) as number[]
		const cellH = Array(Math.ceil(n / columns)).fill(0) as number[]
		const sizes = items.map(item => fit === 'width' ? sized(item, { w: maxW }) : { w: item.bounds.w, h: item.bounds.h })
		sizes.forEach((size, index) => {
			const column = index % columns
			const row = Math.floor(index / columns)
			cellW[column] = Math.max(cellW[column], fit === 'compact' ? size.w : maxW)
			cellH[row] = Math.max(cellH[row], fit === 'original' ? maxH : size.h)
		})
		const offsets = (cells: number[], origin: number) => {
			let offset = origin
			return cells.map(size => { const at = offset; offset += size + gap; return at })
		}
		const xs = offsets(cellW, left)
		const ys = offsets(cellH, top)
		sizes.forEach((size, index) => boxes.push({ x: xs[index % columns], y: ys[Math.floor(index / columns)], ...size }))
	}

	return items.map(({ shape, bounds }, index) => {
		const box = boxes[index]
		const start = editor.getPointInParentSpace(shape, bounds)
		const end = editor.getPointInParentSpace(shape, { x: box.x, y: box.y })
		const position = { x: shape.x + end.x - start.x, y: shape.y + end.y - start.y }
		const resized = Math.abs(box.w - bounds.w) > 0.01 && (shape.type === 'image' || shape.type === 'video')
		const update = resized
			? { id: shape.id, type: shape.type, ...position, props: { w: box.w, h: box.h } }
			: { id: shape.id, type: shape.type, ...position }
		return { update, ...box }
	})
}

export function tidyGrid(editor: Editor, settings: GridSettings, targets: TLShape[] = getArrangeShapes(editor)) {
	const unlocked = targets.filter(shape => !editor.isShapeOrAncestorLocked(shape))
	if (unlocked.length < 2 || editor.getIsReadonly()) return
	const runWithOrder = (order?: TLShapeId[]) => {
		if (settings.layout === 'stack') {
			const only = editor.getOnlySelectedShape()
			if (only?.type !== 'group') editor.select(...unlocked.map(shape => shape.id))
			pileSelection(editor, { offset: settings.gap, order })
			return
		}
		const plan = getTidyPlan(editor, settings, unlocked, order)
		if (!plan.length) return
		editor.markHistoryStoppingPoint('Tidy selection')
		editor.updateShapes(plan.map(item => item.update) as never)
	}
	if (settings.sort && settings.sort !== 'position') {
		void getSortedShapeIds(editor, settings.sort, unlocked).then(runWithOrder)
	} else {
		runWithOrder()
	}
}

const LAYOUTS: Array<[TidyLayout, string, ReactNode]> = [
	['grid', 'Grid', <svg key="grid" viewBox="0 0 26 20" fill="currentColor"><rect x="0" y="0" width="7.5" height="9" rx="1.5" /><rect x="9.25" y="0" width="7.5" height="9" rx="1.5" /><rect x="18.5" y="0" width="7.5" height="9" rx="1.5" /><rect x="0" y="11" width="7.5" height="9" rx="1.5" /><rect x="9.25" y="11" width="7.5" height="9" rx="1.5" /><rect x="18.5" y="11" width="7.5" height="9" rx="1.5" /></svg>],
	['rows', 'Rows', <svg key="rows" viewBox="0 0 26 20" fill="currentColor"><rect x="0" y="0" width="10" height="9" rx="1.5" /><rect x="12" y="0" width="14" height="9" rx="1.5" /><rect x="0" y="11" width="15" height="9" rx="1.5" /><rect x="17" y="11" width="9" height="9" rx="1.5" /></svg>],
	['masonry', 'Masonry', <svg key="masonry" viewBox="0 0 26 20" fill="currentColor"><rect x="0" y="0" width="7.5" height="12" rx="1.5" /><rect x="0" y="14" width="7.5" height="6" rx="1.5" /><rect x="9.25" y="0" width="7.5" height="7" rx="1.5" /><rect x="9.25" y="9" width="7.5" height="11" rx="1.5" /><rect x="18.5" y="0" width="7.5" height="15" rx="1.5" /></svg>],
	['stack', 'Pile', <svg key="pile" viewBox="0 0 26 20" fill="currentColor"><rect x="5" y="2" width="16" height="16" rx="1.5" opacity=".4" /><rect x="3" y="1" width="16" height="16" rx="1.5" opacity=".7" transform="rotate(-6 11 9)" /><rect x="6" y="3" width="16" height="16" rx="1.5" /></svg>],
]
const SIZES: Array<[TidyFit, string]> = [['original', 'Keep'], ['width', 'Match'], ['fill', 'Fill rows']]
const SORTS: Array<[TidySort, string]> = [['position', 'Position'], ['color', 'Colour'], ['name', 'Name'], ['area', 'Size'], ['aspect', 'Aspect ratio'], ['date', 'Import date']]

function Stepper({ label, value, min, max, step = 1, placeholder, autoValue, onChange }: {
	label: string; value: number; min: number; max: number; step?: number; placeholder?: string; autoValue?: number; onChange: (value: number) => void
}) {
	const clamp = (next: number) => Math.max(min, Math.min(max, Math.round(next)))
	const dec = () => {
		if (placeholder && value === 0 && autoValue !== undefined) {
			onChange(clamp(Math.max(1, autoValue - step)))
		} else {
			onChange(clamp(value - step))
		}
	}
	const inc = () => {
		if (placeholder && value === 0 && autoValue !== undefined) {
			onChange(clamp(autoValue + step))
		} else {
			onChange(clamp(value + step))
		}
	}
	return <div className="x4m-stepper">
		<button type="button" aria-label={`Fewer ${label.toLowerCase()}`} disabled={value <= min && !(placeholder && value === 0 && autoValue !== undefined && autoValue > 1)} onClick={dec}><MakeIcon name="minus" size={13} /></button>
		<input aria-label={label} type="number" inputMode="numeric" min={min} max={max} placeholder={placeholder}
			value={placeholder && value === 0 ? '' : value} onChange={event => {
				const raw = event.target.value.trim()
				if (!raw && placeholder) { onChange(0); return }
				onChange(clamp(event.target.valueAsNumber || 0))
			}} />
		<button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={value >= max || (Boolean(placeholder) && value === 0 && autoValue !== undefined && autoValue >= max)} onClick={inc}><MakeIcon name="plus" size={13} /></button>
	</div>
}

export function BoardTidyPanel({ editor, grid, onClose, onApply }: {
	editor: Editor; grid: GridSettings; onClose: () => void; onApply: (settings: GridSettings) => void
}) {
	const [draft, setDraft] = useState<GridSettings>(() => ({ ...defaultGrid, ...grid, fit: grid.fit === 'compact' ? 'original' : grid.fit }))
	const [order, setOrder] = useState<TLShapeId[] | undefined>()
	const targets = useRef(getArrangeShapes(editor).filter(shape => !editor.isShapeOrAncestorLocked(shape)))
	const selection = useRef(editor.getSelectedShapeIds())
	// Where the items were when the panel opened (page space), drawn as faint ghosts.
	const ghosts = useRef(targets.current.flatMap(shape => {
		const bounds = editor.getShapePageBounds(shape)
		return bounds ? [{ id: shape.id, x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h }] : []
	}))
	const mark = useRef<string | null>(null)
	const applied = useRef(false)
	const panel = useRef<HTMLFormElement>(null)
	useValue('tidy ghosts camera', () => editor.getCamera(), [editor])
	const count = targets.current.length

	useEffect(() => {
		let alive = true
		const sort = draft.sort ?? 'position'
		if (sort === 'position') setOrder(undefined)
		else void getSortedShapeIds(editor, sort, targets.current).then(ids => { if (alive) setOrder(ids) })
		return () => { alive = false }
	}, [editor, draft.sort])

	// Preview: revert the last preview cleanly, then lay the items out synchronously.
	// Pile previews move/rotate/order shapes in place without calling groupShapes or animateShapes,
	// so Cancel / switching layouts never leaves orphaned shapes or stray async animations.
	useLayoutEffect(() => {
		if (mark.current) editor.bailToMark(mark.current)
		mark.current = editor.markHistoryStoppingPoint('Tidy selection')
		const live = targets.current.flatMap(shape => editor.getShape(shape.id) ?? [])
		if (draft.layout === 'stack') {
			const boundsList = live.map(shape => editor.getShapePageBounds(shape)).filter(Boolean)
			if (boundsList.length >= 2) {
				const minX = Math.min(...boundsList.map(b => b!.minX))
				const minY = Math.min(...boundsList.map(b => b!.minY))
				const maxX = Math.max(...boundsList.map(b => b!.maxX))
				const maxY = Math.max(...boundsList.map(b => b!.maxY))
				const pageCenter = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
				const parent = editor.getShape(live[0].parentId)
				const centerInParent = parent ? editor.getPointInShapeSpace(parent, pageCenter) : pageCenter
				const { partials } = computePilePartials(editor, live, centerInParent, { offset: draft.gap, order })
				editor.updateShapes(partials)
			}
			editor.setSelectedShapes(selection.current.filter(id => editor.getShape(id)))
		} else {
			editor.updateShapes(getTidyPlan(editor, draft, live, order).map(item => item.update) as never)
			editor.setSelectedShapes(selection.current.filter(id => editor.getShape(id)))
		}
	}, [editor, draft, order])

	// Closing without Apply puts everything back.
	useEffect(() => () => {
		if (applied.current || !mark.current) return
		editor.bailToMark(mark.current)
		mark.current = null
		editor.setSelectedShapes(selection.current.filter(id => editor.getShape(id)))
	}, [editor])

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.isComposing || !panel.current?.contains(event.target as Node)) return
			if (event.key === 'Tab') {
				const fields = panel.current.querySelectorAll<HTMLElement>('button:enabled, input:enabled')
				const first = fields[0], last = fields[fields.length - 1]
				if (event.target === (event.shiftKey ? first : last)) {
					event.preventDefault()
					const destination = event.shiftKey ? last : first
					destination?.focus()
				}
				return
			}
			if (event.key !== 'Escape') return
			event.preventDefault()
			event.stopPropagation()
			onClose()
		}
		window.addEventListener('keydown', onKey, true)
		return () => window.removeEventListener('keydown', onKey, true)
	}, [onClose])

	useEffect(() => { panel.current?.querySelector<HTMLElement>('button[aria-pressed="true"]')?.focus({ preventScroll: true }) }, [])

	const set = (patch: Partial<GridSettings>) => setDraft(current => ({ ...current, ...patch }))
	const sort = draft.sort ?? 'position'
	const swatches = ['#c8322b', '#d9c25a', '#2f6f74']
	return createPortal(<>
		<div className="x4m-tidy-ghosts" aria-hidden="true">{ghosts.current.map(ghost => {
			const at = editor.pageToScreen({ x: ghost.x, y: ghost.y })
			const zoom = editor.getZoomLevel()
			return <i key={ghost.id} style={{ left: at.x, top: at.y, width: ghost.w * zoom, height: ghost.h * zoom }} />
		})}</div>
		<form ref={panel} className="x4m-panel x4m-tidy" role="dialog" aria-label={`Tidy ${count} items`}
			onPointerDown={event => event.stopPropagation()}
			onSubmit={event => {
				event.preventDefault()
				applied.current = true
				if (draft.layout === 'stack') {
					// Revert the in-place preview and commit a real Pile group in one clean undo step.
					if (mark.current) {
						editor.bailToMark(mark.current)
						mark.current = null
					}
					const live = targets.current.flatMap(shape => editor.getShape(shape.id) ?? [])
					const only = selection.current.length === 1 ? editor.getShape(selection.current[0]) : undefined
					if (only?.type === 'group') editor.select(only.id)
					else editor.select(...live.map(shape => shape.id))
					pileSelection(editor, { animate: false, offset: draft.gap, order })
				}
				onApply(draft)
			}}>
			<h4>Tidy {count} items <span><kbd>Y</kbd> applies last settings</span></h4>
			<div className="x4m-lays" role="group" aria-label="Layout">
				{LAYOUTS.map(([layout, label, icon]) => <button key={layout} type="button" aria-pressed={(draft.layout ?? 'grid') === layout}
					onClick={() => set({ layout })}>{icon}{label}</button>)}
			</div>
			{draft.layout !== 'stack' && <>
				<div className="x4m-row"><label>{draft.layout === 'rows' ? 'Per row' : 'Columns'}</label>
					<Stepper label="Columns" value={draft.columns} min={0} max={Math.max(1, count)} placeholder="Auto" autoValue={Math.ceil(Math.sqrt(Math.max(1, count)))} onChange={columns => set({ columns })} /></div>
			</>}
			<div className="x4m-row"><label>{draft.layout === 'stack' ? 'Offset' : 'Gap'}</label>
				<Stepper label="Gap" value={draft.gap} min={0} max={10000} step={8} onChange={gap => set({ gap })} /></div>
			{draft.layout !== 'stack' && <div className="x4m-row"><label>Size</label>
				<div className="x4m-seg" role="group" aria-label="Size">
					{SIZES.map(([fit, label]) => <button key={fit} type="button" aria-pressed={draft.fit === fit || (fit === 'original' && draft.fit === 'compact')}
						onClick={() => set({ fit })}>{label}</button>)}
				</div></div>}
			<div className="x4m-row is-last"><label>Sort by</label>
				<Dropdown.Root modal={false}>
					<Dropdown.Trigger type="button" className="x4m-sel" aria-label="Sort by">
						{sort === 'color' && <span className="x4m-sel-sw" aria-hidden="true">{swatches.map(colour => <i key={colour} style={{ background: colour }} />)}</span>}
						{SORTS.find(([value]) => value === sort)?.[1]}<MakeIcon name="chevron-down" size={12} />
					</Dropdown.Trigger>
					<Dropdown.Portal><Dropdown.Content className="board-control-menu x4m-menu x4m-sel-menu" align="end" sideOffset={6} collisionPadding={10}
						onPointerDown={event => event.stopPropagation()}>
						<Dropdown.RadioGroup value={sort} onValueChange={value => set({ sort: value as TidySort })}>
							{SORTS.map(([value, label]) => <Dropdown.RadioItem key={value} value={value}>{label}
								<Dropdown.ItemIndicator className="x4m-menu-r"><MakeIcon name="check" size={14} /></Dropdown.ItemIndicator>
							</Dropdown.RadioItem>)}
						</Dropdown.RadioGroup>
					</Dropdown.Content></Dropdown.Portal>
				</Dropdown.Root>
			</div>
			<div className="x4m-ft"><small>Preview on the board. Undo puts everything back.</small>
				<button type="button" className="x4m-btn" onClick={onClose}>Cancel</button>
				<button type="submit" className="x4m-btn is-primary">Apply<kbd>↵</kbd></button>
			</div>
		</form>
	</>, document.body)
}
