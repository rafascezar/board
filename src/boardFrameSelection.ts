// "Frame selection": wrap the selected items in a new frame, then nudge the items around it
// outward so nothing sits on the frame's border or under its title.
//   - The frame hugs the selection with FRAME_PADDING on every side.
//   - Neighbours (siblings of the selection, never its contents) that touch the frame plus
//     CLEARANCE are pushed the shortest way out (left, right, up or down). The top clearance
//     also covers the title, which sits above the frame at a constant screen size.
//   - A pushed item that lands on another item pushes it along in the same direction, so the
//     layout around the frame opens up instead of piling up. Items that already overlapped
//     each other before the push are left as they were (piles stay piles).
//   - Scattered picks (items covering less than SCATTER_FILL of their bounding box) are first
//     packed into a compact grid in reading order at the selection's top-left, so the frame
//     isn't mostly empty. Items that already sit close together keep their layout.
//   - Packed items and pushed neighbours ease to their new spots (skipped for reduced motion),
//     so it's clear what moved.
//   - The new frame then opens its title for typing, so it gets a real name straight away.
// Everything happens in one undo step.
import { EASINGS, createShapeId, getIndexBetween, type Editor, type TLParentId, type TLShape, type TLShapeId, type TLShapePartial } from 'tldraw'

const FRAME_PADDING = 40
const CLEARANCE = 40
const CASCADE_GAP = 24
const PACK_GAP = 24
const SCATTER_FILL = 0.4
const ANIMATION = { duration: 320, easing: EASINGS.easeOutCubic }
/** Screen height of a label-size frame title; matches the selection bar's offset for titles. */
const FRAME_TITLE_SCREEN_H = 30

type Rect = { minX: number; minY: number; maxX: number; maxY: number }
type Dir = 'left' | 'right' | 'up' | 'down'

const overlaps = (a: Rect, b: Rect) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY
const grow = (r: Rect, by: number, top = by): Rect => ({ minX: r.minX - by, minY: r.minY - top, maxX: r.maxX + by, maxY: r.maxY + by })
const shift = (r: Rect, dx: number, dy: number): Rect => ({ minX: r.minX + dx, minY: r.minY + dy, maxX: r.maxX + dx, maxY: r.maxY + dy })

/** The selection can be framed when it shares one parent (the page or a frame) and isn't a lone frame. */
export function getFrameableSelection(editor: Editor): TLShape[] | null {
	const shapes = editor.getSelectedShapes().filter((shape) => !editor.isShapeOrAncestorLocked(shape))
	if (!shapes.length) return null
	if (shapes.length === 1 && shapes[0].type === 'frame') return null
	const parentId = shapes[0].parentId
	if (shapes.some((shape) => shape.parentId !== parentId)) return null
	const parent = editor.getShape(parentId)
	if (parent && parent.type !== 'frame') return null
	return shapes
}

function unionBounds(editor: Editor, shapes: TLShape[]): Rect | null {
	let r: Rect | null = null
	for (const shape of shapes) {
		const b = editor.getShapePageBounds(shape)
		if (!b) continue
		r = r ? { minX: Math.min(r.minX, b.minX), minY: Math.min(r.minY, b.minY), maxX: Math.max(r.maxX, b.maxX), maxY: Math.max(r.maxY, b.maxY) }
			: { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY }
	}
	return r
}

/** Shortest way out of `zone` for `box`. */
function escape(box: Rect, zone: Rect): { dir: Dir; dx: number; dy: number } {
	const options: { dir: Dir; dx: number; dy: number; d: number }[] = [
		{ dir: 'left', dx: zone.minX - box.maxX, dy: 0, d: box.maxX - zone.minX },
		{ dir: 'right', dx: zone.maxX - box.minX, dy: 0, d: zone.maxX - box.minX },
		{ dir: 'up', dx: 0, dy: zone.minY - box.maxY, d: box.maxY - zone.minY },
		{ dir: 'down', dx: 0, dy: zone.maxY - box.minY, d: zone.maxY - box.minY },
	]
	options.sort((a, b) => a.d - b.d)
	return options[0]
}

/** How far `box` must move in `dir` to clear `blocker` plus a gap. */
function pushAmount(box: Rect, blocker: Rect, dir: Dir, gap: number): { dx: number; dy: number } {
	switch (dir) {
		case 'left': return { dx: Math.min(0, blocker.minX - gap - box.maxX), dy: 0 }
		case 'right': return { dx: Math.max(0, blocker.maxX + gap - box.minX), dy: 0 }
		case 'up': return { dx: 0, dy: Math.min(0, blocker.minY - gap - box.maxY) }
		case 'down': return { dx: 0, dy: Math.max(0, blocker.maxY + gap - box.minY) }
	}
}

/** Wrap the selection in a frame and make room around it. Returns the new frame's id. */
export function frameSelection(editor: Editor): TLShapeId | null {
	const shapes = getFrameableSelection(editor)
	if (!shapes) return null
	const content = unionBounds(editor, shapes)
	if (!content) return null
	const parentId: TLParentId = shapes[0].parentId
	const parent = editor.getShape(parentId)
	const selectedIds = new Set(shapes.map((shape) => shape.id))

	// Scattered picks get packed; their page-space offsets are applied after reparenting.
	const packed = packIfScattered(editor, shapes, content)
	const frameRect = grow(packed?.bounds ?? content, FRAME_PADDING)
	const zoom = editor.getZoomLevel()
	// New frames get a label-size title.
	const titleSpace = FRAME_TITLE_SCREEN_H / zoom
	const zone = grow(frameRect, CLEARANCE, CLEARANCE + titleSpace)

	// Siblings that could be in the way, with their starting bounds.
	const siblings = editor.getSortedChildIdsForParent(parentId)
		.filter((id) => !selectedIds.has(id))
		.map((id) => editor.getShape(id)!)
		.filter((shape) => shape && !editor.isShapeOrAncestorLocked(shape))
	const start = new Map<TLShapeId, Rect>()
	for (const shape of siblings) {
		const b = editor.getShapePageBounds(shape)
		if (b) start.set(shape.id, { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY })
	}

	// First pass: everything touching the zone escapes the shortest way.
	const moved = new Map<TLShapeId, { dx: number; dy: number }>()
	const queue: { id: TLShapeId; dir: Dir }[] = []
	for (const [id, box] of start) {
		if (!overlaps(box, zone)) continue
		const { dir, dx, dy } = escape(box, zone)
		moved.set(id, { dx, dy })
		queue.push({ id, dir })
	}

	// Cascade: a moved item pushes the items it now lands on in the same direction.
	for (let guard = 0; queue.length && guard < 5000; guard++) {
		const { id, dir } = queue.shift()!
		const offset = moved.get(id)!
		const box = shift(start.get(id)!, offset.dx, offset.dy)
		for (const [otherId, otherStart] of start) {
			if (otherId === id) continue
			if (overlaps(otherStart, start.get(id)!)) continue // already overlapping: a pile, leave it
			const current = moved.get(otherId) ?? { dx: 0, dy: 0 }
			const otherBox = shift(otherStart, current.dx, current.dy)
			if (!overlaps(otherBox, grow(box, CASCADE_GAP - 0.5))) continue
			const push = pushAmount(otherBox, box, dir, CASCADE_GAP)
			if (!push.dx && !push.dy) continue
			moved.set(otherId, { dx: current.dx + push.dx, dy: current.dy + push.dy })
			queue.push({ id: otherId, dir })
		}
	}

	// New frame sits where the lowest selected item was in the stacking order.
	const siblingIds = editor.getSortedChildIdsForParent(parentId)
	const firstSelected = siblingIds.findIndex((id) => selectedIds.has(id))
	const below = firstSelected > 0 ? editor.getShape(siblingIds[firstSelected - 1])?.index : undefined
	const index = getIndexBetween(below, editor.getShape(siblingIds[firstSelected])!.index)
	const origin = parent ? editor.getPointInShapeSpace(parent, { x: frameRect.minX, y: frameRect.minY }) : { x: frameRect.minX, y: frameRect.minY }
	const frameId = createShapeId()

	editor.markHistoryStoppingPoint('Frame selection')
	editor.run(() => {
		editor.createShape({
			id: frameId, type: 'frame', parentId, index, x: origin.x, y: origin.y,
			props: { w: frameRect.maxX - frameRect.minX, h: frameRect.maxY - frameRect.minY },
		})
		editor.reparentShapes([...selectedIds], frameId)
		editor.selectNone()
	})

	// Offsets are page-space deltas; frames and their parents are unrotated here, so local x/y shift by the same amount.
	const offsets = new Map(moved)
	packed?.offsets.forEach((offset, id) => offsets.set(id, offset))
	const partials: TLShapePartial[] = []
	for (const [id, { dx, dy }] of offsets) {
		const shape = editor.getShape(id)
		if (shape && (dx || dy)) partials.push({ id, type: shape.type, x: shape.x + dx, y: shape.y + dy })
	}
	const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
	if (!partials.length || reduceMotion) {
		if (partials.length) editor.updateShapes(partials)
		startNaming(editor, frameId)
		return frameId
	}
	editor.animateShapes(partials, { animation: ANIMATION })
	// Select the frame once everything has landed: a selected frame grows to fit children that
	// stick out (registerFrameAutoGrow), and mid-flight the packed items are still outside it.
	window.setTimeout(() => {
		if (editor.getShape(frameId) && !editor.getSelectedShapeIds().length) startNaming(editor, frameId)
	}, ANIMATION.duration + 60)
	return frameId
}

/** Select the new frame and open its title for typing, like the selection bar's Rename. */
function startNaming(editor: Editor, frameId: TLShapeId) {
	editor.select(frameId)
	editor.setEditingShape(frameId)
	editor.setCurrentTool('select.editing_shape')
}

/**
 * When the selection is spread thin, lay it out as a compact grid (reading order, roughly square,
 * each item centred in its cell) anchored at the selection's top-left. Returns per-item page-space
 * offsets and the packed bounds, or null when the items are already close together.
 */
function packIfScattered(editor: Editor, shapes: TLShape[], content: Rect) {
	if (shapes.length < 2) return null
	const items = shapes.flatMap((shape) => {
		const b = editor.getShapePageBounds(shape)
		return b ? [{ id: shape.id, x: b.minX, y: b.minY, w: b.w, h: b.h }] : []
	})
	const filled = items.reduce((sum, item) => sum + item.w * item.h, 0)
	const area = (content.maxX - content.minX) * (content.maxY - content.minY)
	if (!area || filled / area >= SCATTER_FILL) return null

	// Reading order: rows of items whose tops are within half an average height, then left to right.
	const avgH = items.reduce((sum, item) => sum + item.h, 0) / items.length
	items.sort((a, b) => (Math.abs(a.y - b.y) > avgH / 2 ? a.y - b.y : a.x - b.x))
	const columns = Math.ceil(Math.sqrt(items.length))
	const rows = Math.ceil(items.length / columns)
	const colW = Array<number>(columns).fill(0)
	const rowH = Array<number>(rows).fill(0)
	items.forEach((item, i) => {
		colW[i % columns] = Math.max(colW[i % columns], item.w)
		rowH[Math.floor(i / columns)] = Math.max(rowH[Math.floor(i / columns)], item.h)
	})
	const colX = colW.map((_, c) => content.minX + colW.slice(0, c).reduce((s, w) => s + w + PACK_GAP, 0))
	const rowY = rowH.map((_, r) => content.minY + rowH.slice(0, r).reduce((s, h) => s + h + PACK_GAP, 0))

	const offsets = new Map<TLShapeId, { dx: number; dy: number }>()
	items.forEach((item, i) => {
		const c = i % columns, r = Math.floor(i / columns)
		const x = colX[c] + (colW[c] - item.w) / 2
		const y = rowY[r] + (rowH[r] - item.h) / 2
		offsets.set(item.id, { dx: x - item.x, dy: y - item.y })
	})
	const bounds: Rect = {
		minX: content.minX, minY: content.minY,
		maxX: colX[columns - 1] + colW[columns - 1], maxY: rowY[rows - 1] + rowH[rows - 1],
	}
	return { offsets, bounds }
}
