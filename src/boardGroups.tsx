// Groups are glue: they hold items together without adding anything visible to the board.
// tldraw's group is a core shape and cannot be replaced through shapeUtils, so Board patches
// two drawing methods on its prototype (see DECISIONS.md, "Groups"):
//   - Hover/selection indicator: a solid outline like any other selection, not tldraw's dashes,
//     so a group never reads as a frame.
//   - While editing inside a group: a faint solid hairline around it instead of a dashed box.
//   - Explo_04 (sb-organize): no chrome until hovered or selected, then a small ink name chip
//     ("Group · 3", "Pile · 6") sits on its top-left corner at a constant screen size.
// Data, behaviour and backups are untouched; removing this file restores stock tldraw visuals.
import { GroupShapeUtil, HTMLContainer, SVGContainer, type TLGroupShape } from 'tldraw'
import { Group, Layers } from 'lucide-react'
import { getPile } from './boardPiles'

const stockComponent = GroupShapeUtil.prototype.component

GroupShapeUtil.prototype.getIndicatorPath = function (this: GroupShapeUtil, shape: TLGroupShape) {
	const { x, y, w, h } = this.editor.getShapeGeometry(shape).bounds
	const path = new Path2D()
	path.rect(x, y, w, h)
	return path
}

GroupShapeUtil.prototype.component = function (this: GroupShapeUtil, shape: TLGroupShape) {
	const editor = this.editor
	// The stock component decides when an outline shows (focused or being erased); only restyle it.
	const outline = !!stockComponent.call(this, shape)
	const { x, y, w, h } = editor.getShapeGeometry(shape).bounds
	const active = editor.getHoveredShapeId() === shape.id || editor.getOnlySelectedShapeId() === shape.id
	const showLabel = active && editor.getFocusedGroupId() !== shape.id && !editor.getEditingShapeId()
		&& editor.isInAny('select.idle', 'select.pointing_shape', 'select.pointing_selection')
	if (!outline && !showLabel) return null
	const zoom = editor.getEfficientZoomLevel()
	const pile = !!getPile(shape)
	const named = (shape.meta as { boardName?: unknown }).boardName
	const name = typeof named === 'string' && named.trim() ? named.trim() : pile ? 'Pile' : 'Group'
	const count = editor.getSortedChildIdsForParent(shape.id).length
	return (
		<>
			{outline && (
				<SVGContainer>
					<rect className="board-group-outline" x={x} y={y} width={w} height={h} pointerEvents="none" />
				</SVGContainer>
			)}
			{showLabel && (
				<HTMLContainer style={{ overflow: 'visible', pointerEvents: 'none' }}>
					<span className="o4-group-label" style={{ left: x, top: y, transform: `scale(${1 / zoom}) translate(-1px, -22px)` }}>
						{pile ? <Layers size={11} /> : <Group size={11} />}{name} · {count}
					</span>
				</HTMLContainer>
			)}
		</>
	)
}
