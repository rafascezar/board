import { useMemo } from 'react'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown } from 'lucide-react'
import { useValue, type Editor, type TLFrameShape, type TLShapeId } from 'tldraw'
import { smoothZoomToBounds, smoothZoomToFit } from './boardCamera'
import { clearAllFlags, flagFilterAtom, selectFlagged, useFlaggedShapes, type FlagFilter } from './boardFlags'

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

const filters: [FlagFilter, string][] = [['all', 'All'], ['picks', 'Picks'], ['unflagged', 'Unflagged'], ['rejects', 'Rejects']]

/** Top-centre capsule: Overview · 1 Mood · 2 Product …, plus the flag filter once anything is flagged. */
export function BoardViewpoints({ editor }: { editor: Editor }) {
	const ids = useViewpointIds(editor)
	const names = useValue('board viewpoint names', () => ids.map(id => {
		const frame = editor.getShape<TLFrameShape>(id)
		return frame?.props.name?.trim() || 'Frame'
	}), [editor, ids])
	// The viewpoint that fills most of the screen, or Overview when every frame is in view.
	const active = useValue('board active viewpoint', () => {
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
	const { picks, rejects } = useFlaggedShapes(editor)
	const filter = useValue('board flag filter', () => flagFilterAtom.get(), [])
	const hasFlags = picks.length + rejects.length > 0
	if (!ids.length && !hasFlags && filter === 'all') return null

	return <div className="board-viewpoints" role="toolbar" aria-label="Viewpoints">
		{ids.length > 0 && <>
			<button type="button" className="board-viewpoint" aria-pressed={active === 'overview'} title="Fit board (Shift+1)"
				onClick={() => { goToViewpoint(editor, 'overview'); editor.focus() }}>Overview</button>
			{ids.map((id, i) => (
				<button key={id} type="button" className="board-viewpoint" aria-pressed={active === id} title={`${names[i]} (${i + 1})`}
					onClick={() => { goToViewpoint(editor, id); editor.focus() }}>
					<kbd>{i + 1}</kbd><span>{names[i]}</span>
				</button>
			))}
		</>}
		{(hasFlags || filter !== 'all') && <>
			{ids.length > 0 && <span className="board-viewpoint-divider" aria-hidden="true" />}
			<Dropdown.Root modal={false}>
				<Dropdown.Trigger className="board-viewpoint board-flag-filter" data-filtered={filter !== 'all'}>
					<span className="board-flag-count" title="Picks">✓ {picks.length}</span>
					<span className="board-flag-count is-reject" title="Rejects">✕ {rejects.length}</span>
					{filter !== 'all' && <span>· {filters.find(f => f[0] === filter)![1]}</span>}
					<ChevronDown size={13} />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Content className="board-control-menu" align="center" sideOffset={10} collisionPadding={10}
						onCloseAutoFocus={event => { event.preventDefault(); editor.focus() }}>
						<Dropdown.Label>Show</Dropdown.Label>
						{filters.map(([value, label]) => (
							<Dropdown.Item key={value} onSelect={() => flagFilterAtom.set(value)}>
								{label}{filter === value && <Check size={15} aria-label="Current" />}
							</Dropdown.Item>
						))}
						<Dropdown.Separator />
						<Dropdown.Item disabled={!picks.length} onSelect={() => selectFlagged(editor, 'pick')}>Select picks</Dropdown.Item>
						<Dropdown.Item disabled={!rejects.length} onSelect={() => selectFlagged(editor, 'reject')}>Select rejects</Dropdown.Item>
						<Dropdown.Separator />
						<Dropdown.Item disabled={!hasFlags || editor.getIsReadonly()} onSelect={() => { clearAllFlags(editor); flagFilterAtom.set('all') }}>Clear all flags</Dropdown.Item>
						<Dropdown.Separator />
						<Dropdown.Label className="board-flag-keys">P pick · X reject · U clear</Dropdown.Label>
					</Dropdown.Content>
				</Dropdown.Portal>
			</Dropdown.Root>
		</>}
	</div>
}
