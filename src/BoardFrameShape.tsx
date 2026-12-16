// Frames are Board's visible, named sections (groups are the invisible glue; see DECISIONS.md).
// Board keeps tldraw's frame data, clipping, heading editing and Miro mapping, and changes:
//   - Titles stay readable when zoomed out. tldraw keeps the heading at a constant screen size
//     only down to ~29% zoom (a 3.5× cap), then lets it shrink with the canvas; Board scales the
//     heading by the remaining factor so it stays the same size at every zoom, still truncated
//     to the frame's on-screen width.
//   - The heading's look (no label chip, Board typography) lives in designSystem.css.
//   - Arranging a selected frame's contents grows the frame right/down so nothing gets clipped.
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'
import { FrameShapeUtil, useEditor, useValue, type Editor, type TLFrameShape, type TLShape } from 'tldraw'

/** tldraw's FrameHeading scales by min(1 / zoom, 3.5); below this zoom the title starts shrinking. */
const TLDRAW_HEADING_SCALE_CAP = 3.5
/** Matches tldraw's --tl-frame-offset-width: the heading may overhang the frame by this much. */
const HEADING_OVERHANG_PX = 16

function ReadableFrameTitle({ shape, children }: { shape: TLFrameShape; children: ReactNode }) {
	const editor = useEditor()
	const zoom = useValue('frame title zoom', () => editor.getEfficientZoomLevel(), [editor])
	const boost = Math.max(1, 1 / zoom / TLDRAW_HEADING_SCALE_CAP)
	if (boost === 1) return <>{children}</>
	// Scale around the frame's top-left corner (where the heading is pinned) and divide the
	// heading's max width by the same factor so it still truncates at the frame's screen width.
	const maxWidth = (zoom * shape.props.w + HEADING_OVERHANG_PX) / boost
	return (
		<div
			className="board-frame-title"
			style={{
				position: 'absolute', left: 0, top: 0, width: shape.props.w, height: shape.props.h,
				transform: `scale(${boost})`, transformOrigin: '0 0', pointerEvents: 'none',
				['--board-frame-title-max' as string]: `${maxWidth}px`,
			}}
		>
			{children}
		</div>
	)
}

export class BoardFrameShapeUtil extends FrameShapeUtil {
	override component(shape: TLFrameShape) {
		const base = super.component(shape) as ReactElement<{ children?: ReactNode }>
		const [body, heading] = Children.toArray(base.props.children)
		if (!isValidElement(heading)) return base
		return <>{body}<ReadableFrameTitle shape={shape}>{heading}</ReadableFrameTitle></>
	}
}

/**
 * When a lone selected frame's children change (Tidy, Sort, Match size, spacing handles...),
 * grow the frame to the right and bottom so the arranged contents aren't clipped. It never
 * shrinks or moves the frame; that stays the user's choice (Fit to contents).
 */
export function registerFrameAutoGrow(editor: Editor) {
	return editor.sideEffects.registerAfterChangeHandler('shape', (_prev: TLShape, next: TLShape, source) => {
		if (source !== 'user') return
		const frame = editor.getOnlySelectedShape()
		if (!frame || frame.id !== next.parentId || !editor.isShapeOfType<TLFrameShape>(frame, 'frame')) return
		if (editor.getShapePageTransform(frame).rotation() !== 0) return
		let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
		for (const id of editor.getSortedChildIdsForParent(frame.id)) {
			const bounds = editor.getShapePageBounds(id)
			if (!bounds) continue
			const a = editor.getPointInShapeSpace(frame, { x: bounds.minX, y: bounds.minY })
			const b = editor.getPointInShapeSpace(frame, { x: bounds.maxX, y: bounds.maxY })
			minX = Math.min(minX, a.x); minY = Math.min(minY, a.y)
			maxX = Math.max(maxX, b.x); maxY = Math.max(maxY, b.y)
		}
		// Only act when something is actually clipped, so undo and small moves never resize the frame.
		const overflowX = maxX - frame.props.w > 0.5
		const overflowY = maxY - frame.props.h > 0.5
		if (!overflowX && !overflowY) return
		// Mirror the existing left/top margin on the side that grows (capped, never negative).
		const w = overflowX ? maxX + Math.min(Math.max(minX, 0), 80) : frame.props.w
		const h = overflowY ? maxY + Math.min(Math.max(minY, 0), 80) : frame.props.h
		editor.updateShape<TLFrameShape>({ id: frame.id, type: 'frame', props: { w, h } })
	})
}
