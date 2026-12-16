// Groups are glue: they hold items together without adding anything visible to the board.
// tldraw's group is a core shape and cannot be replaced through shapeUtils, so Board patches
// two drawing methods on its prototype (see DECISIONS.md, "Groups"):
//   - Hover/selection indicator: a solid outline like any other selection, not tldraw's dashes,
//     so a group never reads as a frame.
//   - While editing inside a group: a faint solid hairline around it instead of a dashed box.
// Data, behaviour and backups are untouched; removing this file restores stock tldraw visuals.
import { GroupShapeUtil, SVGContainer, type TLGroupShape } from 'tldraw'

const stockComponent = GroupShapeUtil.prototype.component

GroupShapeUtil.prototype.getIndicatorPath = function (this: GroupShapeUtil, shape: TLGroupShape) {
	const { x, y, w, h } = this.editor.getShapeGeometry(shape).bounds
	const path = new Path2D()
	path.rect(x, y, w, h)
	return path
}

GroupShapeUtil.prototype.component = function (this: GroupShapeUtil, shape: TLGroupShape) {
	// The stock component decides when an outline shows (focused or being erased); only restyle it.
	if (!stockComponent.call(this, shape)) return null
	const { x, y, w, h } = this.editor.getShapeGeometry(shape).bounds
	return (
		<SVGContainer>
			<rect className="board-group-outline" x={x} y={y} width={w} height={h} pointerEvents="none" />
		</SVGContainer>
	)
}
