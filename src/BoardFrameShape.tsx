// Frames are Board's visible, named sections (groups are the invisible glue; see DECISIONS.md).
// Board keeps tldraw's frame data, clipping, heading editing and Miro mapping, and changes:
//   - Titles stay readable when zoomed out. tldraw keeps the heading at a constant screen size
//     only down to ~29% zoom (a 3.5× cap), then lets it shrink with the canvas; Board scales the
//     heading by the remaining factor so it stays the same size at every zoom, still truncated
//     to the frame's on-screen width.
//   - Style (Style menu): a background (white, none or a soft tint of the frame's `color`) and a
//     title size (label or heading), stored in `meta` so data, backups and Miro import are unchanged.
//   - The heading's look (no label chip, Board typography) lives in designSystem.css.
//   - Arranging a selected frame's contents grows the frame right/down so nothing gets clipped.
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'
import {
	FrameShapeUtil, Group2d, Rectangle2d, useEditor, useValue,
	type Editor, type Geometry2d, type TLFrameShape, type TLShape,
} from 'tldraw'

/** tldraw's FrameHeading scales by min(1 / zoom, 3.5); below this zoom the title starts shrinking. */
const TLDRAW_HEADING_SCALE_CAP = 3.5
/** Matches tldraw's --tl-frame-offset-width: the heading may overhang the frame by this much. */
const HEADING_OVERHANG_PX = 16

export type FrameBackground = 'white' | 'none' | 'tint'
export type FrameTitleSize = 'label' | 'heading'
/** A heading title is this many times the size of the default 12 px label. */
export const FRAME_HEADING_SCALE = 1.75

export type FrameGrid = { columns: number; gap: number }

export function getFrameGrid(shape: TLShape): FrameGrid | null {
	const grid = (shape.meta as { boardFrameGrid?: Partial<FrameGrid> } | undefined)?.boardFrameGrid
	if (!grid || typeof grid.columns !== 'number' || typeof grid.gap !== 'number'
		|| !Number.isInteger(grid.columns) || grid.columns < 0 || grid.columns > 100
		|| !Number.isFinite(grid.gap) || grid.gap < 0 || grid.gap > 500) return null
	return { columns: grid.columns, gap: grid.gap }
}

export function layoutFrameGrid(editor: Editor, frame: TLFrameShape, grid: FrameGrid) {
	if (editor.getIsReadonly() || editor.isShapeOrAncestorLocked(frame) || editor.getShapePageTransform(frame).rotation() !== 0) return []
	const items = editor.getSortedChildIdsForParent(frame.id).flatMap(id => {
		const shape = editor.getShape(id)
		const bounds = editor.getShapePageBounds(id)
		return shape && bounds ? [{ shape, bounds }] : []
	})
	if (!items.length || items.some(({ shape }) => editor.isShapeOrAncestorLocked(shape))) return []
	const columns = Math.min(grid.columns || Math.ceil(Math.sqrt(items.length)), items.length)
	const padding = Math.max(12, grid.gap)
	const width = Math.max(...items.map(({ bounds }) => bounds.w))
	const height = Math.max(...items.map(({ bounds }) => bounds.h))
	const rows = Math.ceil(items.length / columns)
	const updates: import('tldraw').TLShapePartial[] = []
	items.forEach(({ shape, bounds }, index) => {
		const local = editor.getPointInShapeSpace(frame, bounds)
		const x = shape.x + padding + (index % columns) * (width + grid.gap) - local.x
		const y = shape.y + padding + Math.floor(index / columns) * (height + grid.gap) - local.y
		if (Math.abs(x - shape.x) > 0.1 || Math.abs(y - shape.y) > 0.1) updates.push({ id: shape.id, type: shape.type, x, y })
	})
	const w = Math.max(frame.props.w, 2 * padding + columns * width + (columns - 1) * grid.gap)
	const h = Math.max(frame.props.h, 2 * padding + rows * height + (rows - 1) * grid.gap)
	if (w !== frame.props.w || h !== frame.props.h) updates.push({ id: frame.id, type: 'frame', props: { w, h } })
	return updates
}

export function getFrameBackground(shape: TLShape): FrameBackground {
	const value = (shape.meta as { boardFrameFill?: unknown } | undefined)?.boardFrameFill
	return value === 'none' || value === 'tint' ? value : 'white'
}
export function getFrameTitleSize(shape: TLShape): FrameTitleSize {
	return (shape.meta as { boardFrameTitle?: unknown } | undefined)?.boardFrameTitle === 'heading' ? 'heading' : 'label'
}
export function getFrameTitleScale(shape: TLShape) {
	return getFrameTitleSize(shape) === 'heading' ? FRAME_HEADING_SCALE : 1
}

function FrameTitle({ shape, children }: { shape: TLFrameShape; children: ReactNode }) {
	const editor = useEditor()
	const zoom = useValue('frame title zoom', () => editor.getEfficientZoomLevel(), [editor])
	// tldraw already scales the heading by min(1/zoom, cap); add whatever is left to reach
	// (title scale / zoom), so titles keep their screen size at every zoom.
	const scale = getFrameTitleScale(shape)
	const extra = scale / zoom / Math.min(1 / zoom, TLDRAW_HEADING_SCALE_CAP)
	if (Math.abs(extra - 1) < 0.001) return <>{children}</>
	// Scale around the frame's top-left corner (where the heading is pinned) and divide the
	// heading's max width by the same factor so it still truncates at the frame's screen width.
	const maxWidth = (zoom * shape.props.w + HEADING_OVERHANG_PX) / extra
	return (
		<div
			className="board-frame-title"
			style={{
				position: 'absolute', left: 0, top: 0, width: shape.props.w, height: shape.props.h,
				transform: `scale(${extra})`, transformOrigin: '0 0', pointerEvents: 'none',
				['--board-frame-title-max' as string]: `${maxWidth}px`,
			}}
		>
			{children}
		</div>
	)
}

function FrameBody({ shape, children }: { shape: TLFrameShape; children: ReactNode }) {
	const editor = useEditor()
	const background = getFrameBackground(shape)
	const tint = useValue('frame tint', () => {
		if (background !== 'tint') return undefined
		const colors = editor.getCurrentTheme().colors[editor.getColorMode()] as Record<string, { semi?: string; solid?: string }>
		return colors[shape.props.color]?.semi
	}, [editor, background, shape.props.color])
	return (
		<div
			className="board-frame-body"
			data-background={background}
			style={{
				position: 'absolute', left: 0, top: 0, width: shape.props.w, height: shape.props.h, pointerEvents: 'none',
				...(tint ? { ['--board-frame-tint' as string]: tint } : {}),
			}}
		>
			{children}
		</div>
	)
}

export class BoardFrameShapeUtil extends FrameShapeUtil {
	override onChildrenChange(shape: TLFrameShape) {
		const grid = getFrameGrid(shape)
		if (grid) return layoutFrameGrid(this.editor, shape, grid)
	}

	override component(shape: TLFrameShape) {
		const base = super.component(shape) as ReactElement<{ children?: ReactNode }>
		const [body, heading] = Children.toArray(base.props.children)
		return <>
			<FrameBody shape={shape}>{body}</FrameBody>
			{isValidElement(heading) && <FrameTitle shape={shape}>{heading}</FrameTitle>}
		</>
	}

	// A heading-size title is drawn larger, so its click target must grow with it. The label
	// rectangle is in frame space and pinned at the top-left corner, like the visual scale.
	override getGeometry(shape: TLFrameShape): Geometry2d {
		const geometry = super.getGeometry(shape)
		const scale = getFrameTitleScale(shape)
		if (scale === 1 || !(geometry instanceof Group2d)) return geometry
		const [body, label] = geometry.children
		if (!body || !label) return geometry
		const b = label.getBounds()
		const maxWidth = shape.props.w + HEADING_OVERHANG_PX / this.editor.getEfficientZoomLevel()
		return new Group2d({
			children: [
				body,
				new Rectangle2d({
					x: b.x * scale, y: b.y * scale, width: Math.min(b.w * scale, maxWidth), height: b.h * scale,
					isFilled: true, isLabel: true, excludeFromShapeBounds: true,
				}),
			],
		})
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
