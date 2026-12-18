import { useMemo } from 'react'
import { Maximize, Plus } from 'lucide-react'
import { useValue, type Editor, type TLFrameShape, type TLShapeId } from 'tldraw'
import { smoothZoomToBounds, smoothZoomToFit } from './boardCamera'
import { BoardAltLasso } from './BoardLasso'
import { frameSelection, getFrameableSelection } from './boardFrameSelection'
import { useOrganiseKeys } from './boardSelect'

/**
 * Viewpoints: the page's top-level frames, in reading order, are the board's sections.
 * Keys 1–9 fly to them; Shift+1 (tldraw) still fits the whole board. Nothing is stored:
 * reorder or rename frames and the viewpoints follow.
 */
export const MAX_VIEWPOINTS = 9
const VIEW_INSET = 64

/** Top-level frame ids sorted into rows (frames whose tops are close), then left to right. */
function useViewpointIds(editor: Editor) {
	const signature = useValue('board viewpoints', () => getViewpointIds(editor).join(' '), [editor])
	return useMemo(() => (signature ? signature.split(' ') as TLShapeId[] : []), [signature])
}

function sortReadingOrder(frames: { id: TLShapeId; x: number; y: number; h: number }[]) {
	const byTop = [...frames].sort((a, b) => a.y - b.y)
	const rows: typeof frames[] = []
	for (const frame of byTop) {
		const row = rows[rows.length - 1]
		// Same row when this frame starts above the first one's vertical midpoint.
		if (row && frame.y < row[0].y + row[0].h / 2) row.push(frame)
		else rows.push([frame])
	}
	return rows.flatMap(row => row.sort((a, b) => a.x - b.x)).map(frame => frame.id)
}

export function getViewpointIds(editor: Editor, limit = MAX_VIEWPOINTS) {
	const frames: { id: TLShapeId; x: number; y: number; h: number }[] = []
	for (const id of editor.getSortedChildIdsForParent(editor.getCurrentPageId())) {
		const shape = editor.getShape(id)
		const b = shape?.type === 'frame' ? editor.getShapePageBounds(shape) : null
		if (b) frames.push({ id, x: b.minX, y: b.minY, h: b.h })
	}
	return sortReadingOrder(frames).slice(0, limit)
}

export function goToViewpoint(editor: Editor, id: TLShapeId | 'overview') {
	if (id === 'overview') return smoothZoomToFit(editor, 320)
	const bounds = editor.getShapePageBounds(id)
	if (bounds) smoothZoomToBounds(editor, bounds, VIEW_INSET, 320)
}

/** 1–9 → that viewpoint. Returns true when the key was used. */
export function goToViewpointNumber(editor: Editor, n: number) {
	const id = getViewpointIds(editor)[n - 1]
	if (!id) return false
	goToViewpoint(editor, id)
	return true
}

/** The viewpoint that fills most of the screen, or Overview when every frame is in view. */
export function useActiveViewpoint(editor: Editor, ids: TLShapeId[]) {
	return useValue('board active viewpoint', () => {
		if (!ids.length) return null
		const view = editor.getViewportPageBounds()
		let best: TLShapeId | null = null
		let bestShare = 0.35
		let allInView = true
		for (const id of ids) {
			const b = editor.getShapePageBounds(id)
			if (!b) continue
			if (!view.contains(b)) allInView = false
			const w = Math.min(b.maxX, view.maxX) - Math.max(b.minX, view.minX)
			const h = Math.min(b.maxY, view.maxY) - Math.max(b.minY, view.minY)
			const share = w > 0 && h > 0 ? (w * h) / (view.w * view.h) : 0
			if (share > bestShare) { best = id; bestShare = share }
		}
		return allInView && ids.length > 1 ? 'overview' : best
	}, [editor, ids])
}

export { useViewpointIds }

/**
 * Top-centre capsule (sb-board `.cap.vpts`): Overview · 1 Mood · 2 Product … · +.
 * Also mounts the organise behaviours that need no chrome of their own: Alt+drag lasso and the
 * organise shortcuts. The flags "Show" filter is its own capsule (boardFlags.tsx), not part of this one.
 */
export function BoardViewpoints({ editor }: { editor: Editor }) {
	useOrganiseKeys(editor)
	return <>
		<BoardAltLasso editor={editor} />
		<ViewpointsPill editor={editor} />
	</>
}

function ViewpointsPill({ editor }: { editor: Editor }) {
	const ids = useViewpointIds(editor)
	const names = useValue('board viewpoint names', () => ids.map(id => {
		const frame = editor.getShape<TLFrameShape>(id)
		return frame?.props.name?.trim() || 'Frame'
	}), [editor, ids])
	const active = useActiveViewpoint(editor, ids)
	const readOnly = useValue('board viewpoints read only', () => editor.getIsReadonly(), [editor])
	if (!ids.length) return null

	return <div className="board-viewpoints o4-vpts" role="toolbar" aria-label="Viewpoints">
		<button type="button" className="board-viewpoint" aria-pressed={active === 'overview'} title="Overview (0)"
			onClick={() => { goToViewpoint(editor, 'overview'); editor.focus() }}><Maximize size={15} />Overview</button>
		<span className="board-viewpoint-divider" aria-hidden="true" />
		{ids.map((id, i) => (
			<button key={id} type="button" className="board-viewpoint" aria-pressed={active === id} title={`${names[i]} (${i + 1})`}
				onClick={() => { goToViewpoint(editor, id); editor.focus() }}>
				<kbd>{i + 1}</kbd><span>{names[i]}</span>
			</button>
		))}
		{!readOnly && <button type="button" className="o4-vpts-add" aria-label="New viewpoint"
			title={getFrameableSelection(editor) ? 'Frame the selection as a new viewpoint (Shift+F)' : 'Draw a frame for a new viewpoint (F)'}
			onClick={() => {
				if (getFrameableSelection(editor)) frameSelection(editor)
				else { editor.setCurrentTool('frame'); editor.focus() }
			}}><Plus size={17} /></button>}
	</div>
}
