import { useMemo } from 'react'
import { atom, useEditor, useValue, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import { Check, X } from 'lucide-react'
import { getArrangeShapes } from './boardPowerTools'

/**
 * Culling flags. A flag is a property of an item (`meta.boardFlag`), like Lightroom's
 * Pick / Reject: P picks, X rejects, U clears. Rejected items fade but stay on the board.
 * The Show filter is a display state of this view only; it is never saved.
 */
export type BoardFlag = 'pick' | 'reject'
export type FlagFilter = 'all' | 'picks' | 'unflagged' | 'rejects'

export const flagFilterAtom = atom<FlagFilter>('board flag filter', 'all')

export function getFlag(shape: TLShape | undefined | null): BoardFlag | null {
	const flag = (shape?.meta as { boardFlag?: unknown } | undefined)?.boardFlag
	return flag === 'pick' || flag === 'reject' ? flag : null
}

/** Frames hold sets, so flagging a lone frame or group flags its direct children (like Arrange). */
function getFlagTargets(editor: Editor) {
	// Groups (and piles) draw nothing themselves, so their items carry the flag.
	const expand = (shape: TLShape): TLShape[] => shape.type === 'group'
		? editor.getSortedChildIdsForParent(shape.id).flatMap(id => { const child = editor.getShape(id); return child ? expand(child) : [] })
		: [shape]
	return getArrangeShapes(editor).flatMap(expand).filter(shape => shape.type !== 'frame' && !editor.isShapeOrAncestorLocked(shape))
}

/**
 * P / X toggle: when every target already carries the flag it is cleared, otherwise it is set.
 * U (flag null) clears. One undo step. Returns what happened, for the toast.
 */
export function applyFlag(editor: Editor, flag: BoardFlag | null): string | null {
	const targets = getFlagTargets(editor)
	if (!targets.length || editor.getIsReadonly()) return null
	const next = flag && targets.every(shape => getFlag(shape) === flag) ? null : flag
	const changed = targets.filter(shape => getFlag(shape) !== next)
	if (!changed.length) return null
	editor.markHistoryStoppingPoint(next === 'pick' ? 'Pick' : next === 'reject' ? 'Reject' : 'Clear flag')
	// tldraw merges `meta` on update, so a cleared flag is written as null rather than deleted.
	editor.updateShapes(changed.map(shape => ({ id: shape.id, type: shape.type, meta: { boardFlag: next } })))
	const n = targets.length
	const items = n === 1 ? '' : ` · ${n}`
	return next === 'pick' ? `Picked${items}` : next === 'reject' ? `Rejected${items}` : `Flag cleared${items}`
}

/** Flagged shapes on the current page. Recomputes on document changes, not camera moves. */
export function useFlaggedShapes(editor: Editor) {
	// A string signature, so moving or resizing items doesn't re-render anything that reads flags.
	const signature = useValue('board flagged shapes', () => {
		const picks: string[] = []
		const rejects: string[] = []
		for (const shape of editor.getCurrentPageShapes()) {
			const flag = getFlag(shape)
			if (flag === 'pick') picks.push(shape.id)
			else if (flag === 'reject') rejects.push(shape.id)
		}
		return picks.join(' ') + '|' + rejects.join(' ')
	}, [editor])
	return useMemo(() => {
		const [p, r] = signature.split('|')
		return { picks: (p ? p.split(' ') : []) as TLShapeId[], rejects: (r ? r.split(' ') : []) as TLShapeId[] }
	}, [signature])
}

export function selectFlagged(editor: Editor, flag: BoardFlag) {
	const ids = editor.getCurrentPageShapes().filter(shape => getFlag(shape) === flag).map(shape => shape.id)
	editor.select(...ids)
	editor.focus()
}

export function clearAllFlags(editor: Editor) {
	const flagged = editor.getCurrentPageShapes().filter(shape => getFlag(shape))
	if (!flagged.length) return
	editor.markHistoryStoppingPoint('Clear all flags')
	editor.updateShapes(flagged.map(shape => ({ id: shape.id, type: shape.type, meta: { boardFlag: null } })))
}

// Content that the Picks / Rejects views dim. Frames and groups stay, so the layout still reads.
const CONTENT = `.tl-shape:not([data-shape-type="frame"]):not([data-shape-type="group"])`
// Per-item rules carry CONTENT's specificity plus the id, so they win over the dimming rule.
const sel = (ids: TLShapeId[]) => ids.map(id => `${CONTENT}[data-shape-id="${CSS.escape(id)}"]`).join(',\n')
const DIM = 'opacity: .07 !important; filter: grayscale(1);'

/**
 * Rejected items fade; the Show filter dims what it hides. Written as one style element keyed
 * by shape id, because tldraw sets each shape's opacity inline. (The GPU preview layer used on
 * 500+ image boards zoomed out below 50% draws images itself and doesn't show these fades.)
 */
function buildFlagCss(picks: TLShapeId[], rejects: TLShapeId[], filter: FlagFilter) {
	const rules: string[] = []
	if (rejects.length && filter === 'all') rules.push(`${sel(rejects)} { opacity: .28 !important; filter: grayscale(1); }`)
	if (filter === 'picks') {
		rules.push(`${CONTENT} { ${DIM} }`)
		if (picks.length) rules.push(`${sel(picks)} { opacity: 1 !important; filter: none; }`)
	} else if (filter === 'rejects') {
		rules.push(`${CONTENT} { ${DIM} }`)
		if (rejects.length) rules.push(`${sel(rejects)} { opacity: 1 !important; filter: none; }`)
	} else if (filter === 'unflagged') {
		const flagged = [...picks, ...rejects]
		if (flagged.length) rules.push(`${sel(flagged)} { ${DIM} }`)
	}
	return rules.join('\n')
}

const BADGE_MIN = 40

/** Pick / reject marks pinned to each flagged item's top-left corner, plus the fade styles. */
export function BoardFlagMarks() {
	const editor = useEditor()
	const { picks, rejects } = useFlaggedShapes(editor)
	const filter = useValue('board flag filter', () => flagFilterAtom.get(), [])
	const css = buildFlagCss(picks, rejects, filter)
	const marks = useValue('board flag marks', () => {
		if (!picks.length && !rejects.length) return []
		const viewport = editor.getViewportPageBounds()
		const out: { id: TLShapeId; flag: BoardFlag; x: number; y: number }[] = []
		const add = (ids: TLShapeId[], flag: BoardFlag) => {
			if (filter === 'unflagged' || (filter === 'picks' && flag === 'reject') || (filter === 'rejects' && flag === 'pick')) return
			for (const id of ids) {
				const bounds = editor.getShapePageBounds(id)
				if (!bounds || !bounds.collides(viewport)) continue
				const tl = editor.pageToViewport({ x: bounds.minX, y: bounds.minY })
				const br = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
				if (br.x - tl.x < BADGE_MIN || br.y - tl.y < BADGE_MIN) continue
				out.push({ id, flag, x: tl.x, y: tl.y })
			}
		}
		add(picks, 'pick')
		add(rejects, 'reject')
		return out
	}, [editor, picks, rejects, filter])
	return <>
		{css && <style data-board-flags="">{css}</style>}
		{marks.length > 0 && <div className="board-flag-marks" aria-hidden="true">
			{marks.map(mark => (
				<span key={mark.id} className="board-flag-mark" data-flag={mark.flag}
					style={{ transform: `translate3d(${Math.round(mark.x + 8)}px, ${Math.round(mark.y + 8)}px, 0)` }}>
					{mark.flag === 'pick' ? <Check size={12} strokeWidth={3} /> : <X size={12} strokeWidth={3} />}
				</span>
			))}
		</div>}
	</>
}
