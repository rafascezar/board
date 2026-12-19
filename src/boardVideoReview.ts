import type { Editor, TLShape, TLShapeId, TLVideoShape } from 'tldraw'

/**
 * Frame-by-frame review for videos on the canvas, kept to Frame.io's essentials:
 * an in/out range that loops (I / O), notes pinned to a moment (M), and J / K / L shuttle.
 * Review data lives in the video's `meta.boardReview`, so it travels with backups, sync and
 * copy/paste, and every change is one undo step.
 */
export type ReviewStrokePoint = { x: number; y: number; p?: number }
export type ReviewSnappedShape =
	| { kind: 'line'; x1: number; y1: number; x2: number; y2: number }
	| { kind: 'arrow'; x1: number; y1: number; x2: number; y2: number }
	| { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
	| { kind: 'rect'; x: number; y: number; w: number; h: number }
export type RichReviewStroke = {
	tool: 'draw' | 'highlight' | 'arrow'
	color: string
	weight: 's' | 'm' | 'l'
	thickness?: number
	points: ReviewStrokePoint[]
	shape?: ReviewSnappedShape
}
/** Legacy strokes are plain point arrays; modern Pro Pen strokes carry tool, color, thickness/weight, and optional snapped geometry. */
export type ReviewStroke = ReviewStrokePoint[] | RichReviewStroke

export function normalizeReviewStroke(stroke: ReviewStroke): RichReviewStroke | null {
	if (Array.isArray(stroke)) {
		if (!stroke.length) return null
		return { tool: 'draw', color: '#e5484d', weight: 'm', thickness: 5, points: stroke }
	}
	if (stroke && typeof stroke === 'object' && Array.isArray(stroke.points)) {
		return {
			tool: stroke.tool === 'highlight' || stroke.tool === 'arrow' ? stroke.tool : 'draw',
			color: typeof stroke.color === 'string' && stroke.color ? stroke.color : '#e5484d',
			weight: stroke.weight === 's' || stroke.weight === 'l' ? stroke.weight : 'm',
			...(typeof stroke.thickness === 'number' && Number.isFinite(stroke.thickness) ? { thickness: stroke.thickness } : {}),
			points: stroke.points,
			...(stroke.shape ? { shape: stroke.shape } : {}),
		}
	}
	return null
}
/** A note sits on one frame (`t`), or spans a range when it was written inside the In / Out range (`out`). */
export type ReviewNote = { id: string; t: number; out?: number; text: string; done?: boolean; strokes?: ReviewStroke[] }
export type VideoReview = { in: number | null; out: number | null; notes: ReviewNote[] }

const EMPTY: VideoReview = { in: null, out: null, notes: [] }

export function getReview(shape: TLShape | undefined | null): VideoReview {
	const raw = (shape?.meta as { boardReview?: Partial<VideoReview> } | undefined)?.boardReview
	if (!raw || typeof raw !== 'object') return EMPTY
	const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
	const notes = Array.isArray(raw.notes)
		? raw.notes.filter((n): n is ReviewNote => !!n && typeof n.id === 'string' && typeof n.text === 'string' && num(n.t) !== null)
			.map(n => {
				if (n.out !== undefined && !(num(n.out) !== null && n.out! > n.t)) {
					const { out: _drop, ...rest } = n
					return rest
				}
				return n
			})
		: []
	return { in: num(raw.in), out: num(raw.out), notes: [...notes].sort((a, b) => a.t - b.t) }
}

function writeReview(editor: Editor, id: TLShapeId, review: VideoReview, label: string) {
	editor.markHistoryStoppingPoint(label)
	// tldraw merges `meta` one level deep, so boardReview is replaced as a whole.
	editor.updateShape({ id, type: 'video', meta: { boardReview: review } })
}

/** I / O: set the start or end of the loop range. An end before the start (or vice versa) resets the other side. */
export function setRangePoint(editor: Editor, shape: TLVideoShape, which: 'in' | 'out', t: number) {
	const review = getReview(shape)
	const next = { ...review, [which]: t }
	if (next.in !== null && next.out !== null && next.out <= next.in) {
		if (which === 'in') next.out = null
		else next.in = null
	}
	writeReview(editor, shape.id, next, which === 'in' ? 'Set in point' : 'Set out point')
}

export function setRange(editor: Editor, shape: TLVideoShape, nextIn: number, nextOut: number) {
	if (nextOut <= nextIn) return
	const review = getReview(shape)
	writeReview(editor, shape.id, { ...review, in: nextIn, out: nextOut }, 'Move loop range')
}

export function clearRange(editor: Editor, shape: TLVideoShape) {
	const review = getReview(shape)
	if (review.in === null && review.out === null) return
	writeReview(editor, shape.id, { ...review, in: null, out: null }, 'Clear range')
}

export function addNote(editor: Editor, shape: TLVideoShape, t: number, text: string, strokes: ReviewStroke[] = [], out?: number) {
	const review = getReview(shape)
	const note = {
		id: Math.random().toString(36).slice(2, 10), t, text: text.trim(),
		...(out !== undefined && out > t ? { out } : {}),
		...(strokes.length ? { strokes } : {}),
	}
	if (!note.text && !strokes.length) return
	writeReview(editor, shape.id, { ...review, notes: [...review.notes, note] }, 'Add note')
}

export function toggleNoteDone(editor: Editor, shape: TLVideoShape, noteId: string) {
	const review = getReview(shape)
	writeReview(editor, shape.id, {
		...review,
		notes: review.notes.map(n => (n.id === noteId ? { ...n, done: !n.done } : n)),
	}, 'Resolve note')
}

export function deleteNote(editor: Editor, shape: TLVideoShape, noteId: string) {
	const review = getReview(shape)
	writeReview(editor, shape.id, { ...review, notes: review.notes.filter(n => n.id !== noteId) }, 'Delete note')
}

export function updateNoteText(editor: Editor, shape: TLVideoShape, noteId: string, text: string) {
	const review = getReview(shape)
	const trimmed = text.trim()
	const target = review.notes.find(n => n.id === noteId)
	if (!target || (!trimmed && !target.strokes?.length) || target.text === trimmed) return
	writeReview(editor, shape.id, {
		...review,
		notes: review.notes.map(n => (n.id === noteId ? { ...n, text: trimmed } : n)),
	}, 'Edit note')
}

export function updateNoteStrokes(editor: Editor, shape: TLVideoShape, noteId: string, strokes: ReviewStroke[]) {
	const review = getReview(shape)
	const target = review.notes.find(n => n.id === noteId)
	if (!target) return
	writeReview(editor, shape.id, {
		...review,
		notes: review.notes.map(n => (n.id === noteId ? { ...n, strokes } : n)),
	}, 'Move drawing')
}

/** Timecode as m:ss:ff (frames), the readout reviewers quote. */
export function formatTimecode(seconds: number, fps: number) {
	if (!Number.isFinite(seconds) || seconds < 0) seconds = 0
	const rate = Math.round(fps) || 30
	const total = Math.round(seconds * fps)
	const frames = total % rate
	const whole = Math.floor(total / rate)
	return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}:${String(frames).padStart(2, '0')}`
}

/** Broadcast timecode, HH:MM:SS:FF — the review stage's readout. */
export function formatSmpte(seconds: number, fps: number) {
	if (!Number.isFinite(seconds) || seconds < 0) seconds = 0
	const rate = Math.round(fps) || 30
	const total = Math.round(seconds * rate)
	const whole = Math.floor(total / rate)
	const pad = (n: number) => String(n).padStart(2, '0')
	return `${pad(Math.floor(whole / 3600))}:${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}:${pad(total % rate)}`
}

/** Short timecode, SS:FF (M:SS:FF past a minute) — for ranges, markers and the playhead. */
export function formatShortTimecode(seconds: number, fps: number) {
	if (!Number.isFinite(seconds) || seconds < 0) seconds = 0
	const rate = Math.round(fps) || 30
	const total = Math.round(seconds * rate)
	const whole = Math.floor(total / rate)
	const pad = (n: number) => String(n).padStart(2, '0')
	return whole >= 60 ? `${Math.floor(whole / 60)}:${pad(whole % 60)}:${pad(total % rate)}` : `${pad(whole)}:${pad(total % rate)}`
}

/** Frame count at a time (06:07 at 24 fps is F 151), matching the SS:FF readout. */
export function frameAt(seconds: number, fps: number) {
	return Math.round(Math.max(0, Number.isFinite(seconds) ? seconds : 0) * (Math.round(fps) || 30))
}

/** What each mounted video player exposes to the review keys. */
export type ReviewPlayer = {
	time: () => number
	fps: () => number
	seek: (t: number) => void
	shuttle: (direction: -1 | 0 | 1) => void
	compose: () => void
}
const players = new Map<string, ReviewPlayer>()
export function registerReviewPlayer(id: string, player: ReviewPlayer) {
	players.set(id, player)
	return () => { if (players.get(id) === player) players.delete(id) }
}

/**
 * Review keys for a lone selected video: I / O set the range (Shift clears it), M adds a note
 * at the current frame, J / K / L shuttle (J steps back a second, K pauses, L plays and speeds up).
 * Returns true when the key was used, so the caller stops it reaching tldraw.
 */
export function handleVideoReviewKey(editor: Editor, event: KeyboardEvent) {
	if (event.ctrlKey || event.metaKey || event.altKey || editor.getIsReadonly()) return false
	const shape = editor.getOnlySelectedShape()
	if (!shape || shape.type !== 'video' || editor.getEditingShapeId()) return false
	const player = players.get(shape.id)
	if (!player) return false
	const key = event.key.toLowerCase()
	const video = shape as TLVideoShape
	if (key === 'i' || key === 'o') {
		if (event.shiftKey) clearRange(editor, video)
		else setRangePoint(editor, video, key === 'i' ? 'in' : 'out', player.time())
		return true
	}
	if (event.shiftKey) return false
	if (key === 'm') { player.compose(); return true }
	if (key === 'j') { player.shuttle(-1); return true }
	if (key === 'k') { player.shuttle(0); return true }
	if (key === 'l') { player.shuttle(1); return true }
	return false
}
