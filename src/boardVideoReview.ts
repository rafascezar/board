import type { Editor, TLShape, TLShapeId, TLVideoShape } from 'tldraw'

/**
 * Frame-by-frame review for videos on the canvas, kept to Frame.io's essentials:
 * an in/out range that loops (I / O), notes pinned to a moment (M), and J / K / L shuttle.
 * Review data lives in the video's `meta.boardReview`, so it travels with backups, sync and
 * copy/paste, and every change is one undo step.
 */
export type ReviewStroke = { x: number; y: number }[]
export type ReviewNote = { id: string; t: number; text: string; done?: boolean; strokes?: ReviewStroke[] }
export type VideoReview = { in: number | null; out: number | null; notes: ReviewNote[] }

const EMPTY: VideoReview = { in: null, out: null, notes: [] }

export function getReview(shape: TLShape | undefined | null): VideoReview {
	const raw = (shape?.meta as { boardReview?: Partial<VideoReview> } | undefined)?.boardReview
	if (!raw || typeof raw !== 'object') return EMPTY
	const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
	const notes = Array.isArray(raw.notes)
		? raw.notes.filter((n): n is ReviewNote => !!n && typeof n.id === 'string' && typeof n.text === 'string' && num(n.t) !== null)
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

export function clearRange(editor: Editor, shape: TLVideoShape) {
	const review = getReview(shape)
	if (review.in === null && review.out === null) return
	writeReview(editor, shape.id, { ...review, in: null, out: null }, 'Clear range')
}

export function addNote(editor: Editor, shape: TLVideoShape, t: number, text: string, strokes: ReviewStroke[] = []) {
	const review = getReview(shape)
	const note = { id: Math.random().toString(36).slice(2, 10), t, text: text.trim(), ...(strokes.length ? { strokes } : {}) }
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

/** Timecode as m:ss:ff (frames), the readout reviewers quote. */
export function formatTimecode(seconds: number, fps: number) {
	if (!Number.isFinite(seconds) || seconds < 0) seconds = 0
	const rate = Math.round(fps) || 30
	const total = Math.round(seconds * fps)
	const frames = total % rate
	const whole = Math.floor(total / rate)
	return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}:${String(frames).padStart(2, '0')}`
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

export function getReviewPlayer(shapeId: TLShapeId) {
	return players.get(shapeId)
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
