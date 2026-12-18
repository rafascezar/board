// Piles: a group can collapse into a messy stack of its items and spread back out.
// A pile is still an ordinary tldraw group; only its children's x/y/rotation/index change.
// The spread layout is kept in the group's `meta.boardPile`, in group space, so it survives
// moving the pile, backups and cloud sync, and Spread restores it around wherever the pile is now.
import { EASINGS, useEditor, useValue, type Editor, type TLGroupShape, type TLShape, type TLShapeId, type TLShapePartial } from 'tldraw'

type Spot = { x: number; y: number; rotation: number; index: string }
type PileMeta = {
	/** Each item's position, rotation and layer before piling (group space). */
	spread: Record<string, Spot>
	/** The top item and where its centre was placed in the pile, to tell how far the pile's contents moved since. */
	topId: string
	topCenter: { x: number; y: number }
}

const ANIMATION = { duration: 320, easing: EASINGS.easeOutCubic }
/** Keep badges below the floating header and inside the canvas edges (viewport px). */
const BADGE_TOP = 72
const BADGE_EDGE = 20
/** Maximum tilt for items under the top one, in radians (~7°). The top item stays nearly straight. */
const MAX_TILT = 0.12
const TOP_TILT = 0.02

export function getPile(shape: TLShape | null | undefined): PileMeta | null {
	const pile = (shape?.meta as { boardPile?: unknown } | undefined)?.boardPile as PileMeta | undefined
	return shape?.type === 'group' && pile && typeof pile === 'object' && pile.spread ? pile : null
}

/** Two stable pseudo-random numbers in [0, 1) per id, so a pile looks the same every time. */
function jitter(id: string): [number, number, number] {
	let h = 2166136261
	for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
	const next = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 2 ** 32
	return [next(), next(), next()]
}

/** Local position that puts a shape's geometry centre at `center` with rotation `r` (parent space). */
function placeCenter(editor: Editor, shape: TLShape, center: { x: number; y: number }, r: number) {
	const b = editor.getShapeGeometry(shape).bounds
	const cx = b.x + b.w / 2, cy = b.y + b.h / 2
	const cos = Math.cos(r), sin = Math.sin(r)
	return { x: center.x - (cx * cos - cy * sin), y: center.y - (cx * sin + cy * cos) }
}

function centerOf(editor: Editor, shape: TLShape) {
	const b = editor.getShapeGeometry(shape).bounds
	const cx = b.x + b.w / 2, cy = b.y + b.h / 2
	const cos = Math.cos(shape.rotation), sin = Math.sin(shape.rotation)
	return { x: shape.x + cx * cos - cy * sin, y: shape.y + cx * sin + cy * cos }
}

export type PileOptions = {
	mark?: boolean
	animate?: boolean
	offset?: number
	order?: TLShapeId[]
}

/** Computes pile target positions/rotations/indices for a set of shapes around `pileCenter` in parent space. */
export function computePilePartials(
	editor: Editor,
	children: TLShape[],
	pileCenter: { x: number; y: number },
	options: { offset?: number; order?: TLShapeId[] } = {},
) {
	const indices = children.map(child => child.index)
	const rank = options.order ? new Map(options.order.map((id, i) => [id, i])) : null
	const ordered = rank
		// In Sort order, put the first-ranked item on top of the pile (highest index).
		? [...children].sort((a, b) => (rank.get(b.id) ?? Infinity) - (rank.get(a.id) ?? Infinity))
		: [...children]
			.map(child => ({ child, area: editor.getShapeGeometry(child).bounds.w * editor.getShapeGeometry(child).bounds.h }))
			.sort((a, b) => b.area - a.area)
			.map(({ child }) => child)

	const smallest = Math.min(...ordered.map((child) => {
		const b = editor.getShapeGeometry(child).bounds
		return Math.min(b.w, b.h)
	}))
	const spreadOffset = typeof options.offset === 'number'
		? Math.max(0, Math.min(200, options.offset))
		: Math.min(24, smallest * 0.08)

	let topCenter = pileCenter
	const partials: TLShapePartial[] = ordered.map((child, k) => {
		const top = k === ordered.length - 1
		const [a, b, c] = jitter(child.id)
		const rotation = (a - 0.5) * 2 * (top ? TOP_TILT : MAX_TILT)
		const center = top ? pileCenter : {
			x: pileCenter.x + (b - 0.5) * 2 * spreadOffset,
			y: pileCenter.y + (c - 0.5) * 2 * spreadOffset,
		}
		if (top) topCenter = center
		return { id: child.id, type: child.type, ...placeCenter(editor, child, center, rotation), rotation, index: indices[k] } as TLShapePartial
	})
	const topId = ordered[ordered.length - 1].id
	return { partials, topId, topCenter }
}

export function pileGroup(editor: Editor, groupId: TLShapeId, options: PileOptions = {}) {
	const { mark = true, animate = true, offset, order } = options
	const group = editor.getShape<TLGroupShape>(groupId)
	if (!group || group.type !== 'group' || getPile(group) || editor.getIsReadonly()) return
	const children = editor.getSortedChildIdsForParent(groupId).map(id => editor.getShape(id)!).filter(Boolean)
	if (children.length < 2 || children.some(child => editor.isShapeOrAncestorLocked(child))) return

	const bounds = editor.getShapeGeometry(group).bounds
	const pileCenter = { x: bounds.midX, y: bounds.midY }
	const spread: Record<string, Spot> = {}
	for (const child of children) spread[child.id] = { x: child.x, y: child.y, rotation: child.rotation, index: child.index }

	const { partials, topId, topCenter } = computePilePartials(editor, children, pileCenter, { offset, order })

	if (mark) editor.markHistoryStoppingPoint('Pile')
	editor.updateShape<TLGroupShape>({ id: groupId, type: 'group', meta: { ...group.meta, boardPile: { spread, topId, topCenter } } })
	if (animate) editor.animateShapes(partials, { animation: ANIMATION })
	else editor.updateShapes(partials)
}

export function spreadGroup(editor: Editor, groupId: TLShapeId) {
	const group = editor.getShape<TLGroupShape>(groupId)
	const pile = getPile(group)
	if (!group || !pile || editor.getIsReadonly()) return
	// If the pile's contents were nudged inside the group, spread around where they are now.
	const top = editor.getShape(pile.topId as TLShapeId)
	const now = top && top.parentId === groupId ? centerOf(editor, top) : pile.topCenter
	const dx = now.x - pile.topCenter.x, dy = now.y - pile.topCenter.y

	const partials: TLShapePartial[] = []
	for (const id of editor.getSortedChildIdsForParent(groupId)) {
		const child = editor.getShape(id)
		const spot = pile.spread[id]
		if (!child || !spot) continue
		partials.push({ id, type: child.type, x: spot.x + dx, y: spot.y + dy, rotation: spot.rotation, index: spot.index } as TLShapePartial)
	}
	editor.markHistoryStoppingPoint('Spread')
	// tldraw merges meta on update, so the key must be cleared explicitly (null, not omitted).
	editor.updateShape<TLGroupShape>({ id: groupId, type: 'group', meta: { ...group.meta, boardPile: null } })
	editor.animateShapes(partials, { animation: ANIMATION })
}

/** Pile the selection: a lone group piles in place; several items are grouped first. */
export function pileSelection(editor: Editor, options: PileOptions = {}) {
	const { mark = true, animate = true, offset, order } = options
	const only = editor.getOnlySelectedShape()
	if (only?.type === 'group') return pileGroup(editor, only.id, { mark, animate, offset, order })
	const ids = editor.getSelectedShapeIds()
	if (ids.length < 2 || editor.getIsReadonly()) return
	if (mark) editor.markHistoryStoppingPoint('Group and pile')
	editor.groupShapes(ids)
	const group = editor.getOnlySelectedShape()
	if (group?.type === 'group') pileGroup(editor, group.id, { mark: false, animate, offset, order })
}

/**
 * A small count pill on the top-right corner of each pile on screen. Clicking it spreads the pile.
 * Rendered in front of the canvas (InFrontOfTheCanvas), positioned in viewport coordinates.
 */
export function BoardPileBadges() {
	const editor = useEditor()
	const badges = useValue('board pile badges', () => {
		if (editor.getEditingShapeId() || !editor.isInAny('select.idle', 'select.pointing_shape', 'select.pointing_canvas', 'select.pointing_selection')) return []
		const viewport = editor.getViewportPageBounds()
		const screen = editor.getViewportScreenBounds()
		const out: { id: TLShapeId; count: number; x: number; y: number }[] = []
		for (const shape of editor.getCurrentPageShapes()) {
			if (!getPile(shape)) continue
			const bounds = editor.getShapePageBounds(shape)
			if (!bounds || !bounds.collides(viewport)) continue
			const tl = editor.pageToViewport({ x: bounds.minX, y: bounds.minY })
			const br = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
			if (br.x - tl.x < 48 || br.y - tl.y < 48) continue
			// Pin to the pile's top-right corner, but keep it on screen when the pile is larger than the view.
			const x = Math.min(Math.max(br.x, tl.x + 24), screen.w - BADGE_EDGE)
			const y = Math.min(Math.max(tl.y, BADGE_TOP), br.y - 24)
			out.push({ id: shape.id, count: editor.getSortedChildIdsForParent(shape.id).length, x, y })
		}
		return out
	}, [editor])
	if (!badges.length || editor.getIsReadonly()) return null
	return (
		<div className="board-pile-badges">
			{badges.map(badge => (
				<button key={badge.id} type="button" className="board-pile-badge" style={{ transform: `translate3d(${Math.round(badge.x)}px, ${Math.round(badge.y)}px, 0) translate(-60%, -40%)` }}
					title="Spread pile (Shift+P)" aria-label={`Spread pile of ${badge.count} items`}
					onPointerDown={event => event.stopPropagation()}
					onClick={() => { editor.select(badge.id); spreadGroup(editor, badge.id); editor.focus() }}>
					{badge.count}
				</button>
			))}
		</div>
	)
}
