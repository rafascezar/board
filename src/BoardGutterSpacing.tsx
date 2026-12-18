import { useEffect, useRef, useState } from 'react'
import { useEditor, useValue, type Box, type Editor, type TLFrameShape, type TLShape } from 'tldraw'
import { boardCameraAnimatingAtom } from './boardCamera'
import { getFrameGrid } from './BoardFrameShape'
import { boardRenameOpenAtom } from './boardNaming'
import { getArrangeShapes } from './boardPowerTools'

type Axis = 'horizontal' | 'vertical'

type MeasuredItem = {
	shape: TLShape
	bounds: Box
}

type Band = {
	items: MeasuredItem[]
	minX: number
	maxX: number
	minY: number
	maxY: number
}

type GutterHandle = {
	id: string
	axis: Axis
	gapIndex: number
	gap: number
	// Page-space highlight rectangle for this gap
	rect: { x: number; y: number; w: number; h: number }
	// Page-space handle center
	cx: number
	cy: number
}

type GutterLayout = {
	axis: Axis
	mode: 'bands' | 'per-group'
	// For 'bands': each band moves rigidly; for 'per-group': each group has its own sequence of items along the axis
	groups: Band[][]
	handles: GutterHandle[]
}

type ReorderKind = 'row' | 'column' | 'grid' | 'cols-masonry' | 'rows-masonry'

type ReorderSlot = {
	id: TLShape['id']
	type: TLShape['type']
	x: number
	y: number
	bounds: Box
	row: number
	col: number
}

type ReorderLayout = {
	kind: ReorderKind
	slots: ReorderSlot[]
	gapX: number
	gapY: number
	originX: number
	originY: number
	rowCount: number
	colCount: number
	rowOriginsX: number[]
	colOriginsY: number[]
}

function averageBandGap(bands: Band[], axis: Axis) {
	const gaps: number[] = []
	for (let i = 0; i < bands.length - 1; i++) {
		const g = axis === 'horizontal' ? bands[i + 1].minX - bands[i].maxX : bands[i + 1].minY - bands[i].maxY
		gaps.push(Math.max(0, g))
	}
	return gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : 24
}

function computeReorderLayout(items: MeasuredItem[], cols: Band[], rows: Band[]): ReorderLayout | null {
	if (items.length < 2) return null

	// 1. True 1D horizontal row (every item occupies its own column)
	if (rows.length === 1 && cols.length === items.length) {
		const ordered = [...items].sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
		const gaps: number[] = []
		for (let i = 0; i < ordered.length - 1; i++) {
			gaps.push(Math.max(0, ordered[i + 1].bounds.x - ordered[i].bounds.maxX))
		}
		const gapX = gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : 24
		return {
			kind: 'row',
			slots: ordered.map(({ shape, bounds }, i) => ({
				id: shape.id, type: shape.type, x: shape.x, y: shape.y, bounds, row: 0, col: i,
			})),
			gapX,
			gapY: 24,
			originX: ordered[0].bounds.x,
			originY: ordered[0].bounds.y,
			rowCount: 1,
			colCount: ordered.length,
			rowOriginsX: [ordered[0].bounds.x],
			colOriginsY: ordered.map((o) => o.bounds.y),
		}
	}

	// 2. True 1D vertical column (every item occupies its own row)
	if (cols.length === 1 && rows.length === items.length) {
		const ordered = [...items].sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x)
		const gaps: number[] = []
		for (let i = 0; i < ordered.length - 1; i++) {
			gaps.push(Math.max(0, ordered[i + 1].bounds.y - ordered[i].bounds.maxY))
		}
		const gapY = gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : 24
		return {
			kind: 'column',
			slots: ordered.map(({ shape, bounds }, i) => ({
				id: shape.id, type: shape.type, x: shape.x, y: shape.y, bounds, row: i, col: 0,
			})),
			gapX: 24,
			gapY,
			originX: ordered[0].bounds.x,
			originY: ordered[0].bounds.y,
			rowCount: ordered.length,
			colCount: 1,
			rowOriginsX: ordered.map((o) => o.bounds.x),
			colOriginsY: [ordered[0].bounds.y],
		}
	}

	// 3. Check if items map cleanly to a column-and-row aligned 2D grid (<= 1 item per (row, col) cell)
	const rowByShape = new Map<TLShape['id'], number>()
	rows.forEach((row, r) => row.items.forEach((it) => rowByShape.set(it.shape.id, r)))
	const colByShape = new Map<TLShape['id'], number>()
	cols.forEach((col, c) => col.items.forEach((it) => colByShape.set(it.shape.id, c)))

	let cleanColumnGrid = rows.length >= 2 && cols.length >= 2
	if (cleanColumnGrid) {
		const seenCells = new Set<string>()
		for (const it of items) {
			const r = rowByShape.get(it.shape.id)
			const c = colByShape.get(it.shape.id)
			if (r === undefined || c === undefined) { cleanColumnGrid = false; break }
			const key = `${r}:${c}`
			if (seenCells.has(key)) { cleanColumnGrid = false; break }
			seenCells.add(key)
		}
	}

	if (cleanColumnGrid) {
		const slots: ReorderSlot[] = []
		for (let r = 0; r < rows.length; r++) {
			const rowSorted = [...rows[r].items].sort((a, b) => a.bounds.x - b.bounds.x)
			for (const { shape, bounds } of rowSorted) {
				slots.push({
					id: shape.id,
					type: shape.type,
					x: shape.x,
					y: shape.y,
					bounds,
					row: r,
					col: colByShape.get(shape.id) ?? 0,
				})
			}
		}
		return {
			kind: 'grid',
			slots,
			gapX: averageBandGap(cols, 'horizontal'),
			gapY: averageBandGap(rows, 'vertical'),
			originX: cols[0].minX,
			originY: rows[0].minY,
			rowCount: rows.length,
			colCount: cols.length,
			rowOriginsX: rows.map((r) => r.minX),
			colOriginsY: cols.map((c) => c.minY),
		}
	}

	// 4. Column masonry / waterfall (distinct vertical columns where tall items span multiple neighbors)
	if (cols.length >= 2) {
		const slots: ReorderSlot[] = []
		const intraColGaps: number[] = []
		const colOriginsY: number[] = []
		for (let c = 0; c < cols.length; c++) {
			const colSorted = [...cols[c].items].sort((a, b) => a.bounds.y - b.bounds.y)
			colOriginsY.push(colSorted[0]?.bounds.y ?? 0)
			for (let r = 0; r < colSorted.length; r++) {
				const { shape, bounds } = colSorted[r]
				if (r > 0) {
					intraColGaps.push(Math.max(0, bounds.y - colSorted[r - 1].bounds.maxY))
				}
				slots.push({
					id: shape.id,
					type: shape.type,
					x: shape.x,
					y: shape.y,
					bounds,
					row: r,
					col: c,
				})
			}
		}
		const gapY = intraColGaps.length ? intraColGaps.reduce((s, g) => s + g, 0) / intraColGaps.length : 24
		return {
			kind: 'cols-masonry',
			slots,
			gapX: averageBandGap(cols, 'horizontal'),
			gapY,
			originX: cols[0].minX,
			originY: Math.min(...colOriginsY),
			rowCount: Math.max(...cols.map((c) => c.items.length)),
			colCount: cols.length,
			rowOriginsX: [cols[0].minX],
			colOriginsY,
		}
	}

	// 5. Row masonry / ragged horizontal rows
	const slots: ReorderSlot[] = []
	const intraRowGaps: number[] = []
	const rowOriginsX: number[] = []
	for (let r = 0; r < rows.length; r++) {
		const rowSorted = [...rows[r].items].sort((a, b) => a.bounds.x - b.bounds.x)
		rowOriginsX.push(rowSorted[0]?.bounds.x ?? 0)
		for (let c = 0; c < rowSorted.length; c++) {
			const { shape, bounds } = rowSorted[c]
			if (c > 0) {
				intraRowGaps.push(Math.max(0, bounds.x - rowSorted[c - 1].bounds.maxX))
			}
			slots.push({
				id: shape.id,
				type: shape.type,
				x: shape.x,
				y: shape.y,
				bounds,
				row: r,
				col: c,
			})
		}
	}
	const gapX = intraRowGaps.length ? intraRowGaps.reduce((s, g) => s + g, 0) / intraRowGaps.length : 24
	return {
		kind: 'rows-masonry',
		slots,
		gapX,
		gapY: averageBandGap(rows, 'vertical'),
		originX: Math.min(...rowOriginsX),
		originY: rows[0].minY,
		rowCount: rows.length,
		colCount: Math.max(...rows.map((r) => r.items.length)),
		rowOriginsX,
		colOriginsY: [rows[0].minY],
	}
}

function computeReorderPositions(
	layout: ReorderLayout,
	fromIndex: number,
	toIndex: number,
): Map<TLShape['id'], { x: number; y: number; w: number; h: number }> {
	const result = new Map<TLShape['id'], { x: number; y: number; w: number; h: number }>()
	const slots = layout.slots

	if (fromIndex === toIndex) {
		for (const slot of slots) {
			result.set(slot.id, { x: slot.bounds.x, y: slot.bounds.y, w: slot.bounds.w, h: slot.bounds.h })
		}
		return result
	}

	if (layout.kind === 'row' || layout.kind === 'column') {
		const order = slots.map((_, i) => i)
		const [moved] = order.splice(fromIndex, 1)
		order.splice(toIndex, 0, moved)

		let cursor = layout.kind === 'row' ? layout.originX : layout.originY
		for (let pos = 0; pos < order.length; pos++) {
			const slot = slots[order[pos]]
			if (layout.kind === 'row') {
				result.set(slot.id, { x: cursor, y: slot.bounds.y, w: slot.bounds.w, h: slot.bounds.h })
				cursor += slot.bounds.w + layout.gapX
			} else {
				result.set(slot.id, { x: slot.bounds.x, y: cursor, w: slot.bounds.w, h: slot.bounds.h })
				cursor += slot.bounds.h + layout.gapY
			}
		}
		return result
	}

	// Swap cell assignments between fromIndex and toIndex, then reflow cleanly without overlap
	const assigned = slots.map((slot, i) => {
		const cell = i === fromIndex ? slots[toIndex] : i === toIndex ? slots[fromIndex] : slot
		return { slot, row: cell.row, col: cell.col }
	})

	if (layout.kind === 'grid') {
		const colWidths = Array(layout.colCount).fill(0) as number[]
		const rowHeights = Array(layout.rowCount).fill(0) as number[]
		for (const { slot, row, col } of assigned) {
			colWidths[col] = Math.max(colWidths[col], slot.bounds.w)
			rowHeights[row] = Math.max(rowHeights[row], slot.bounds.h)
		}
		const colX: number[] = []
		let accX = layout.originX
		for (let c = 0; c < layout.colCount; c++) {
			colX.push(accX)
			accX += colWidths[c] + layout.gapX
		}
		const rowY: number[] = []
		let accY = layout.originY
		for (let r = 0; r < layout.rowCount; r++) {
			rowY.push(accY)
			accY += rowHeights[r] + layout.gapY
		}
		for (const { slot, row, col } of assigned) {
			result.set(slot.id, { x: colX[col], y: rowY[row], w: slot.bounds.w, h: slot.bounds.h })
		}
		return result
	}

	if (layout.kind === 'cols-masonry') {
		const byCol: Array<Array<{ slot: ReorderSlot; row: number }>> = Array.from({ length: layout.colCount }, () => [])
		for (const entry of assigned) {
			byCol[entry.col]?.push({ slot: entry.slot, row: entry.row })
		}
		let cursorX = layout.originX
		for (let c = 0; c < byCol.length; c++) {
			const colEntries = byCol[c].sort((a, b) => a.row - b.row)
			if (!colEntries.length) continue
			let cursorY = layout.colOriginsY[c] ?? layout.originY
			let maxW = 0
			for (const { slot } of colEntries) {
				result.set(slot.id, { x: cursorX, y: cursorY, w: slot.bounds.w, h: slot.bounds.h })
				cursorY += slot.bounds.h + layout.gapY
				maxW = Math.max(maxW, slot.bounds.w)
			}
			cursorX += maxW + layout.gapX
		}
		return result
	}

	// rows-masonry: reflow each row horizontally and stack rows vertically with zero overlap
	const byRow: Array<Array<{ slot: ReorderSlot; col: number }>> = Array.from({ length: layout.rowCount }, () => [])
	for (const entry of assigned) {
		byRow[entry.row]?.push({ slot: entry.slot, col: entry.col })
	}
	let cursorY = layout.originY
	for (let r = 0; r < byRow.length; r++) {
		const rowEntries = byRow[r].sort((a, b) => a.col - b.col)
		if (!rowEntries.length) continue
		let cursorX = layout.rowOriginsX[r] ?? layout.originX
		let maxH = 0
		for (const { slot } of rowEntries) {
			result.set(slot.id, { x: cursorX, y: cursorY, w: slot.bounds.w, h: slot.bounds.h })
			cursorX += slot.bounds.w + layout.gapX
			maxH = Math.max(maxH, slot.bounds.h)
		}
		cursorY += maxH + layout.gapY
	}
	return result
}

function findReorderTarget(layout: ReorderLayout, pagePt: { x: number; y: number }, fallbackIndex: number): number {
	const slots = layout.slots
	if (layout.kind === 'row') {
		let best = fallbackIndex
		let bestDist = Infinity
		for (let i = 0; i < slots.length; i++) {
			const dist = Math.abs(pagePt.x - slots[i].bounds.midX)
			if (dist < bestDist) {
				bestDist = dist
				best = i
			}
		}
		return best
	}
	if (layout.kind === 'column') {
		let best = fallbackIndex
		let bestDist = Infinity
		for (let i = 0; i < slots.length; i++) {
			const dist = Math.abs(pagePt.y - slots[i].bounds.midY)
			if (dist < bestDist) {
				bestDist = dist
				best = i
			}
		}
		return best
	}
	// Grid: prefer direct hit inside a slot, otherwise nearest slot center
	for (let i = 0; i < slots.length; i++) {
		const b = slots[i].bounds
		if (pagePt.x >= b.x && pagePt.x <= b.maxX && pagePt.y >= b.y && pagePt.y <= b.maxY) return i
	}
	let best = fallbackIndex
	let bestDist = Infinity
	for (let i = 0; i < slots.length; i++) {
		const dist = Math.hypot(pagePt.x - slots[i].bounds.midX, pagePt.y - slots[i].bounds.midY)
		if (dist < bestDist) {
			bestDist = dist
			best = i
		}
	}
	return best
}

function buildBands(items: MeasuredItem[], axis: Axis): Band[] {
	const eps = 1
	const sorted = [...items].sort((a, b) =>
		axis === 'horizontal'
			? a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y
			: a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x,
	)
	const bands: Band[] = []
	for (const item of sorted) {
		const last = bands[bands.length - 1]
		const overlaps = last && (
			axis === 'horizontal'
				? item.bounds.x < last.maxX - eps
				: item.bounds.y < last.maxY - eps
		)
		if (overlaps) {
			last.items.push(item)
			last.minX = Math.min(last.minX, item.bounds.x)
			last.maxX = Math.max(last.maxX, item.bounds.maxX)
			last.minY = Math.min(last.minY, item.bounds.y)
			last.maxY = Math.max(last.maxY, item.bounds.maxY)
		} else {
			bands.push({
				items: [item],
				minX: item.bounds.x,
				maxX: item.bounds.maxX,
				minY: item.bounds.y,
				maxY: item.bounds.maxY,
			})
		}
	}
	return bands
}

function computeGutterLayouts(items: MeasuredItem[]): {
	horizontal: GutterLayout | null
	vertical: GutterLayout | null
	reorder: ReorderLayout | null
} {
	if (items.length < 2) return { horizontal: null, vertical: null, reorder: null }

	const cols = buildBands(items, 'horizontal')
	const rows = buildBands(items, 'vertical')

	let horizontal: GutterLayout | null = null
	let vertical: GutterLayout | null = null

	// Horizontal gutters (between columns, or between items inside each row for staggered/masonry layouts)
	if (cols.length >= 2) {
		const handles: GutterHandle[] = []
		const usePerRow = rows.length >= 2 && rows.length <= 6 && items.length <= 48
		for (let i = 0; i < cols.length - 1; i++) {
			const leftCol = cols[i]
			const rightCol = cols[i + 1]
			const gap = Math.max(0, rightCol.minX - leftCol.maxX)
			const colTop = Math.max(leftCol.minY, rightCol.minY)
			const colBottom = Math.min(leftCol.maxY, rightCol.maxY)
			if (colBottom <= colTop) continue

			if (usePerRow) {
				let addedForCol = false
				for (let r = 0; r < rows.length; r++) {
					const row = rows[r]
					const leftInRow = leftCol.items.filter((it) => it.bounds.y < row.maxY - 1 && it.bounds.maxY > row.minY + 1)
					const rightInRow = rightCol.items.filter((it) => it.bounds.y < row.maxY - 1 && it.bounds.maxY > row.minY + 1)
					if (!leftInRow.length || !rightInRow.length) continue
					const top = Math.max(Math.min(...leftInRow.map((it) => it.bounds.y)), Math.min(...rightInRow.map((it) => it.bounds.y)))
					const bottom = Math.min(Math.max(...leftInRow.map((it) => it.bounds.maxY)), Math.max(...rightInRow.map((it) => it.bounds.maxY)))
					if (bottom <= top) continue
					handles.push({
						id: `h-${i}-r${r}`,
						axis: 'horizontal',
						gapIndex: i,
						gap,
						rect: { x: leftCol.maxX, y: top, w: gap, h: bottom - top },
						cx: leftCol.maxX + gap / 2,
						cy: (top + bottom) / 2,
					})
					addedForCol = true
				}
				if (addedForCol) continue
			}

			handles.push({
				id: `h-${i}`,
				axis: 'horizontal',
				gapIndex: i,
				gap,
				rect: { x: leftCol.maxX, y: colTop, w: gap, h: colBottom - colTop },
				cx: leftCol.maxX + gap / 2,
				cy: (colTop + colBottom) / 2,
			})
		}
		if (handles.length) {
			horizontal = { axis: 'horizontal', mode: 'bands', groups: [cols], handles }
		}
	} else if (rows.length >= 2) {
		// Staggered rows where global X intervals overlap across rows, but individual rows have distinct horizontal items
		const rowGroups: Band[][] = []
		const handles: GutterHandle[] = []
		for (let r = 0; r < rows.length; r++) {
			const subCols = buildBands(rows[r].items, 'horizontal')
			if (subCols.length < 2) continue
			rowGroups.push(subCols)
			for (let i = 0; i < subCols.length - 1; i++) {
				const a = subCols[i]
				const b = subCols[i + 1]
				const top = Math.max(a.minY, b.minY)
				const bottom = Math.min(a.maxY, b.maxY)
				if (bottom <= top) continue
				const gap = Math.max(0, b.minX - a.maxX)
				handles.push({
					id: `hr-${r}-${i}`,
					axis: 'horizontal',
					gapIndex: i,
					gap,
					rect: { x: a.maxX, y: top, w: gap, h: bottom - top },
					cx: a.maxX + gap / 2,
					cy: (top + bottom) / 2,
				})
			}
		}
		if (handles.length) {
			horizontal = { axis: 'horizontal', mode: 'per-group', groups: rowGroups, handles }
		}
	}

	// Vertical gutters (between rows, or between items inside each column for staggered columns)
	if (rows.length >= 2) {
		const handles: GutterHandle[] = []
		const usePerCol = cols.length >= 2 && cols.length <= 6 && items.length <= 48
		for (let i = 0; i < rows.length - 1; i++) {
			const topRow = rows[i]
			const bottomRow = rows[i + 1]
			const gap = Math.max(0, bottomRow.minY - topRow.maxY)
			const rowLeft = Math.max(topRow.minX, bottomRow.minX)
			const rowRight = Math.min(topRow.maxX, bottomRow.maxX)
			if (rowRight <= rowLeft) continue

			if (usePerCol) {
				let addedForRow = false
				for (let c = 0; c < cols.length; c++) {
					const col = cols[c]
					const topInCol = topRow.items.filter((it) => it.bounds.x < col.maxX - 1 && it.bounds.maxX > col.minX + 1)
					const bottomInCol = bottomRow.items.filter((it) => it.bounds.x < col.maxX - 1 && it.bounds.maxX > col.minX + 1)
					if (!topInCol.length || !bottomInCol.length) continue
					const left = Math.max(Math.min(...topInCol.map((it) => it.bounds.x)), Math.min(...bottomInCol.map((it) => it.bounds.x)))
					const right = Math.min(Math.max(...topInCol.map((it) => it.bounds.maxX)), Math.max(...bottomInCol.map((it) => it.bounds.maxX)))
					if (right <= left) continue
					handles.push({
						id: `v-${i}-c${c}`,
						axis: 'vertical',
						gapIndex: i,
						gap,
						rect: { x: left, y: topRow.maxY, w: right - left, h: gap },
						cx: (left + right) / 2,
						cy: topRow.maxY + gap / 2,
					})
					addedForRow = true
				}
				if (addedForRow) continue
			}

			handles.push({
				id: `v-${i}`,
				axis: 'vertical',
				gapIndex: i,
				gap,
				rect: { x: rowLeft, y: topRow.maxY, w: rowRight - rowLeft, h: gap },
				cx: (rowLeft + rowRight) / 2,
				cy: topRow.maxY + gap / 2,
			})
		}
		if (handles.length) {
			vertical = { axis: 'vertical', mode: 'bands', groups: [rows], handles }
		}
	} else if (cols.length >= 2) {
		const colGroups: Band[][] = []
		const handles: GutterHandle[] = []
		for (let c = 0; c < cols.length; c++) {
			const subRows = buildBands(cols[c].items, 'vertical')
			if (subRows.length < 2) continue
			colGroups.push(subRows)
			for (let i = 0; i < subRows.length - 1; i++) {
				const a = subRows[i]
				const b = subRows[i + 1]
				const left = Math.max(a.minX, b.minX)
				const right = Math.min(a.maxX, b.maxX)
				if (right <= left) continue
				const gap = Math.max(0, b.minY - a.maxY)
				handles.push({
					id: `vc-${c}-${i}`,
					axis: 'vertical',
					gapIndex: i,
					gap,
					rect: { x: left, y: a.maxY, w: right - left, h: gap },
					cx: (left + right) / 2,
					cy: a.maxY + gap / 2,
				})
			}
		}
		if (handles.length) {
			vertical = { axis: 'vertical', mode: 'per-group', groups: colGroups, handles }
		}
	}

	const reorder = horizontal || vertical ? computeReorderLayout(items, cols, rows) : null
	return { horizontal, vertical, reorder }
}

type DragSession = {
	axis: Axis
	handleId: string
	gapIndex: number
	startClient: number
	baseGap: number
	zoom: number
	groups: Array<Array<{
		minPos: number
		size: number
		items: Array<{ id: TLShape['id']; type: TLShape['type']; x: number; y: number; bounds: Box }>
	}>>
}

function applyGutterSpacing(editor: Editor, session: DragSession, nextGap: number) {
	const updates: Array<{ id: TLShape['id']; type: TLShape['type']; x: number; y: number }> = []
	for (const group of session.groups) {
		let cursor = group[0].minPos
		for (let b = 0; b < group.length; b++) {
			const band = group[b]
			const delta = cursor - band.minPos
			if (b > 0 || Math.abs(delta) > 0.01) {
				for (const item of band.items) {
					const shape = editor.getShape(item.id)
					if (!shape) continue
					const targetPage = session.axis === 'horizontal'
						? { x: item.bounds.x + delta, y: item.bounds.y }
						: { x: item.bounds.x, y: item.bounds.y + delta }
					const start = editor.getPointInParentSpace(shape, item.bounds)
					const end = editor.getPointInParentSpace(shape, targetPage)
					updates.push({
						id: item.id,
						type: item.type,
						x: item.x + (end.x - start.x),
						y: item.y + (end.y - start.y),
					})
				}
			}
			cursor += band.size + nextGap
		}
	}
	if (updates.length) editor.updateShapes(updates as never)
	// Keep an Auto-Grid frame's stored gap in sync with manual gutter drags so adding an item later doesn't snap back.
	const only = editor.getOnlySelectedShape()
	if (only && editor.isShapeOfType<TLFrameShape>(only, 'frame')) {
		const fg = getFrameGrid(only)
		if (fg && fg.gap !== nextGap && nextGap <= 500) {
			editor.updateShape<TLFrameShape>({ id: only.id, type: 'frame', meta: { ...only.meta, boardFrameGrid: { ...fg, gap: nextGap } } })
		}
	}
}

type ReorderSession = {
	layout: ReorderLayout
	fromIndex: number
	targetIndex: number
	startPage: { x: number; y: number }
	startClient: { x: number; y: number }
	moved: boolean
}

function applyReorderLayout(
	editor: Editor,
	session: ReorderSession,
	toIndex: number,
	dragDelta: { dx: number; dy: number } | null,
) {
	const targetPositions = computeReorderPositions(session.layout, session.fromIndex, toIndex)
	const updates: Array<{ id: TLShape['id']; type: TLShape['type']; x: number; y: number }> = []
	for (let i = 0; i < session.layout.slots.length; i++) {
		const slot = session.layout.slots[i]
		const shape = editor.getShape(slot.id)
		if (!shape) continue
		let targetPage: { x: number; y: number }
		if (dragDelta && i === session.fromIndex) {
			targetPage = { x: slot.bounds.x + dragDelta.dx, y: slot.bounds.y + dragDelta.dy }
		} else {
			const pos = targetPositions.get(slot.id)
			if (!pos) continue
			targetPage = { x: pos.x, y: pos.y }
		}
		const start = editor.getPointInParentSpace(shape, slot.bounds)
		const end = editor.getPointInParentSpace(shape, targetPage)
		updates.push({
			id: slot.id,
			type: slot.type,
			x: slot.x + (end.x - start.x),
			y: slot.y + (end.y - start.y),
		})
	}
	if (updates.length) editor.updateShapes(updates as never)
	return targetPositions.get(session.layout.slots[session.fromIndex].id) ?? null
}

export function BoardGutterSpacing() {
	const editor = useEditor()
	const [hoveredAxis, setHoveredAxis] = useState<Axis | null>(null)
	const [hoveredId, setHoveredId] = useState<string | null>(null)
	const [dragging, setDragging] = useState<{ axis: Axis; handleId: string; gap: number } | null>(null)
	const [reordering, setReordering] = useState<{
		draggedId: TLShape['id']
		dropRect: { x: number; y: number; w: number; h: number } | null
	} | null>(null)
	const dragRef = useRef<DragSession | null>(null)
	const reorderRef = useRef<ReorderSession | null>(null)

	const layouts = useValue(
		'board gutter layouts',
		() => {
			if (editor.getIsReadonly() || !editor.isIn('select.idle') || editor.getEditingShapeId()) return null
			if (boardRenameOpenAtom.get()) return null
			if (typeof document !== 'undefined' && document.querySelector('.x4m-tidy')) return null
			// A lone selected group or frame shows handles between its contents.
			const selected = getArrangeShapes(editor).filter((s) => !editor.isShapeOrAncestorLocked(s))
			if (selected.length < 2) return null
			const items: MeasuredItem[] = []
			for (const shape of selected) {
				const bounds = editor.getShapePageBounds(shape)
				if (bounds) items.push({ shape, bounds })
			}
			if (items.length < 2) return null
			return computeGutterLayouts(items)
		},
		[editor],
	)
	const cameraAnimating = useValue('board gutter camera animating', () => boardCameraAnimatingAtom.get(), [])
	const camera = useValue('board gutter camera', () => (layouts && !cameraAnimating ? editor.getCamera() : null), [editor, layouts, cameraAnimating])
	void camera

	useEffect(() => {
		if (!dragging) return
		const onMove = (event: PointerEvent) => {
			const session = dragRef.current
			if (!session) return
			const client = session.axis === 'horizontal' ? event.clientX : event.clientY
			const deltaPage = (client - session.startClient) / session.zoom
			const rawGap = session.baseGap + deltaPage / (session.gapIndex + 1)
			const snappedGap = event.shiftKey ? Math.round(rawGap / 8) * 8 : Math.round(rawGap)
			const nextGap = Math.max(0, snappedGap)
			applyGutterSpacing(editor, session, nextGap)
			setDragging((prev) => (prev && prev.gap !== nextGap ? { ...prev, gap: nextGap } : prev))
		}
		const onUp = () => {
			dragRef.current = null
			setDragging(null)
			document.body.style.cursor = ''
		}
		document.body.style.cursor = dragging.axis === 'horizontal' ? 'ew-resize' : 'ns-resize'
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
		return () => {
			document.body.style.cursor = ''
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onUp)
		}
	}, [editor, dragging?.axis])

	useEffect(() => {
		if (!reordering) return
		const onMove = (event: PointerEvent) => {
			const session = reorderRef.current
			if (!session) return
			if (Math.hypot(event.clientX - session.startClient.x, event.clientY - session.startClient.y) > 3) session.moved = true
			const pagePt = editor.screenToPage({ x: event.clientX, y: event.clientY })
			const nextTarget = findReorderTarget(session.layout, pagePt, session.targetIndex)
			session.targetIndex = nextTarget
			const dx = pagePt.x - session.startPage.x
			const dy = pagePt.y - session.startPage.y
			const dropRect = applyReorderLayout(editor, session, nextTarget, { dx, dy })
			setReordering((prev) => (prev ? { ...prev, dropRect } : null))
		}
		const onUp = () => {
			const session = reorderRef.current
			if (session) {
				applyReorderLayout(editor, session, session.targetIndex, null)
				// A press without a drag is a plain click: select that item, as clicking it would.
				// Inside a selected group this steps into the group.
				if (!session.moved) editor.select(session.layout.slots[session.fromIndex].id)
			}
			reorderRef.current = null
			setReordering(null)
			document.body.style.cursor = ''
		}
		document.body.style.cursor = 'grabbing'
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
		return () => {
			document.body.style.cursor = ''
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onUp)
		}
	}, [editor, Boolean(reordering)])

	if (!layouts || cameraAnimating) return null
	const { horizontal, vertical, reorder } = layouts
	const activeAxis = dragging?.axis ?? hoveredAxis

	const startReorder = (event: React.PointerEvent, layout: ReorderLayout, index: number) => {
		event.stopPropagation()
		event.preventDefault()
		const startPage = editor.screenToPage({ x: event.clientX, y: event.clientY })
		const slot = layout.slots[index]
		editor.markHistoryStoppingPoint('Reorder selection')
		const session: ReorderSession = {
			layout,
			fromIndex: index,
			targetIndex: index,
			startPage,
			startClient: { x: event.clientX, y: event.clientY },
			moved: false,
		}
		reorderRef.current = session
		setHoveredAxis(null)
		setHoveredId(null)
		setReordering({
			draggedId: slot.id,
			dropRect: { x: slot.bounds.x, y: slot.bounds.y, w: slot.bounds.w, h: slot.bounds.h },
		})
	}

	const startDrag = (event: React.PointerEvent, layout: GutterLayout, handle: GutterHandle) => {
		event.stopPropagation()
		event.preventDefault()
		const zoom = editor.getZoomLevel()
		const groups = layout.groups.map((group) =>
			group.map((band) => ({
				minPos: layout.axis === 'horizontal' ? band.minX : band.minY,
				size: layout.axis === 'horizontal' ? band.maxX - band.minX : band.maxY - band.minY,
				items: band.items.map((it) => ({
					id: it.shape.id,
					type: it.shape.type,
					x: it.shape.x,
					y: it.shape.y,
					bounds: it.bounds,
				})),
			})),
		)
		editor.markHistoryStoppingPoint(`Adjust ${layout.axis} spacing`)
		dragRef.current = {
			axis: layout.axis,
			handleId: handle.id,
			gapIndex: handle.gapIndex,
			startClient: layout.axis === 'horizontal' ? event.clientX : event.clientY,
			baseGap: handle.gap,
			zoom,
			groups,
		}
		setDragging({ axis: layout.axis, handleId: handle.id, gap: Math.round(handle.gap) })
	}

	const renderLayout = (layout: GutterLayout | null) => {
		if (!layout) return null
		const isAxisActive = activeAxis === layout.axis
		return layout.handles.map((handle) => {
			const tl = editor.pageToViewport({ x: handle.rect.x, y: handle.rect.y })
			const br = editor.pageToViewport({ x: handle.rect.x + handle.rect.w, y: handle.rect.y + handle.rect.h })
			const center = editor.pageToViewport({ x: handle.cx, y: handle.cy })
			const spanPx = layout.axis === 'horizontal' ? br.y - tl.y : br.x - tl.x
			if (spanPx < 22) return null

			const isThisActive = dragging ? dragging.handleId === handle.id : hoveredId === handle.id
			const gapLabel = dragging && dragging.axis === layout.axis ? dragging.gap : Math.round(handle.gap)

			return (
				<div key={handle.id} className="board-gutter-item">
					{isAxisActive && (
						<div
							className={`board-gutter-band is-${layout.axis} ${dragging?.axis === layout.axis ? 'is-dragging' : ''}`}
							style={{
								left: tl.x,
								top: tl.y,
								width: Math.max(1, br.x - tl.x),
								height: Math.max(1, br.y - tl.y),
							}}
						/>
					)}
					<button
						type="button"
						className={`board-gutter-handle is-${layout.axis} ${isThisActive ? 'is-active' : ''}`}
						style={{ left: center.x, top: center.y }}
						aria-label={`Adjust ${layout.axis} spacing (${gapLabel} px)`}
						title={`Drag to adjust ${layout.axis} spacing (Shift snaps to 8px)`}
						onPointerEnter={() => {
							if (!dragRef.current) {
								setHoveredAxis(layout.axis)
								setHoveredId(handle.id)
							}
						}}
						onPointerLeave={() => {
							if (!dragRef.current) {
								setHoveredAxis((cur) => (cur === layout.axis ? null : cur))
								setHoveredId((cur) => (cur === handle.id ? null : cur))
							}
						}}
						onPointerDown={(event) => startDrag(event, layout, handle)}
						onClick={(event) => event.stopPropagation()}
					>
						<span className="board-gutter-pill" />
					</button>
					{isThisActive && (
						<span
							className={`board-gutter-badge is-${layout.axis}`}
							style={{ left: center.x, top: center.y }}
						>
							{gapLabel}
						</span>
					)}
				</div>
			)
		})
	}

	const renderReorderDots = () => {
		if (!reorder || dragging) return null
		if (reordering) {
			if (!reordering.dropRect) return null
			const tl = editor.pageToViewport({ x: reordering.dropRect.x, y: reordering.dropRect.y })
			const br = editor.pageToViewport({
				x: reordering.dropRect.x + reordering.dropRect.w,
				y: reordering.dropRect.y + reordering.dropRect.h,
			})
			return (
				<div
					className="board-reorder-drop"
					style={{
						left: tl.x,
						top: tl.y,
						width: Math.max(4, br.x - tl.x),
						height: Math.max(4, br.y - tl.y),
					}}
				/>
			)
		}
		return reorder.slots.map((slot, index) => {
			const tl = editor.pageToViewport({ x: slot.bounds.x, y: slot.bounds.y })
			const br = editor.pageToViewport({ x: slot.bounds.maxX, y: slot.bounds.maxY })
			if (br.x - tl.x < 36 || br.y - tl.y < 36) return null
			const center = editor.pageToViewport({ x: slot.bounds.midX, y: slot.bounds.midY })
			return (
				<button
					key={`dot-${slot.id}`}
					type="button"
					className="board-reorder-dot"
					style={{ left: center.x, top: center.y }}
					aria-label="Drag to swap or reorder item"
					title="Drag to swap or reorder"
					onPointerDown={(event) => startReorder(event, reorder, index)}
					onClick={(event) => event.stopPropagation()}
				>
					<span className="board-reorder-dot-core" />
				</button>
			)
		})
	}

	return (
		<div className="board-gutter-overlay" aria-label="Selection spacing and reorder handles">
			{!reordering && renderLayout(horizontal)}
			{!reordering && renderLayout(vertical)}
			{renderReorderDots()}
		</div>
	)
}
