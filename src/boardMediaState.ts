// Persistent paused playback frames for MP4 videos (seconds) and animated GIFs (frame index).
// Saves both into the tldraw shape record (durable across exports, backups, and devices) with
// history ignored, and synchronously to localStorage so instant refreshes never miss an unflushed
// IndexedDB write.
import { atom, type Editor, type TLImageShape, type TLShapeId, type TLVideoShape } from 'tldraw'
import type { BoardMeta } from './boards'

const MEDIA_LABELS_KEY = 'board.media-labels.v1'

export function loadDefaultMediaLabels(): boolean {
	try {
		const raw = localStorage.getItem(MEDIA_LABELS_KEY)
		if (raw === 'false') return false
	} catch { /* Ignore storage errors. */ }
	return true
}

export function saveDefaultMediaLabels(visible: boolean) {
	try {
		localStorage.setItem(MEDIA_LABELS_KEY, visible ? 'true' : 'false')
	} catch { /* Ignore storage errors. */ }
}

export function getBoardMediaLabels(settings: BoardMeta['settings']): boolean {
	return settings?.mediaLabels ?? loadDefaultMediaLabels()
}

/** Reactive visibility toggle for top-right VIDEO / GIF media badges (Shift+L). */
export const mediaLabelsAtom = atom<boolean>('board media labels', loadDefaultMediaLabels())

/** Reactive opt-in toggle for autoplaying all visible videos & GIFs on screen. */
export const smartAutoplayAtom = atom<boolean>('board smart autoplay', false)

/** Active video shape currently in interactive edge/pan crop mode (double-click or Crop -> Freeform). */
export const croppingVideoIdAtom = atom<TLShapeId | null>('board cropping video id', null)

export const reviewingVideoAtom = atom<{ editor: Editor; id: TLShapeId } | null>('board reviewing video', null)

export type VideoCrop = {
	topLeft: { x: number; y: number }
	bottomRight: { x: number; y: number }
	isCircle?: boolean
}

export function getVideoCrop(shape: TLVideoShape): VideoCrop | null {
	const meta = (shape.meta ?? {}) as Record<string, unknown>
	const raw = meta.boardCrop as Partial<VideoCrop> | null | undefined
	if (!raw || !raw.topLeft || !raw.bottomRight) return null
	const x0 = Number(raw.topLeft.x)
	const y0 = Number(raw.topLeft.y)
	const x1 = Number(raw.bottomRight.x)
	const y1 = Number(raw.bottomRight.y)
	if (![x0, y0, x1, y1].every(Number.isFinite) || x1 - x0 <= 0.01 || y1 - y0 <= 0.01) return null
	const isFull = x0 <= 0.001 && y0 <= 0.001 && x1 >= 0.999 && y1 >= 0.999 && !raw.isCircle
	if (isFull) return null
	return {
		topLeft: { x: Math.max(0, Math.min(0.98, x0)), y: Math.max(0, Math.min(0.98, y0)) },
		bottomRight: { x: Math.max(0.02, Math.min(1, x1)), y: Math.max(0.02, Math.min(1, y1)) },
		isCircle: Boolean(raw.isCircle),
	}
}

export function setSmartAutoplayEnabled(next: boolean, editor?: Editor) {
	smartAutoplayAtom.set(next)
	if (!next && editor) pauseAllBoardMedia(editor)
}

/** Immediately pauses every video and animated GIF on the current page, preserving their paused frames. */
export function pauseAllBoardMedia(editor: Editor) {
	const container = editor.getContainer()
	const updates: Array<Record<string, unknown>> = []
	for (const shape of editor.getCurrentPageShapes()) {
		if (shape.type === 'video') {
			const token = shape.id.split(':')[1]
			const video = container.querySelector<HTMLVideoElement>(`.tl-video-shape-${CSS.escape(token)}`)
			if (video) {
				video.pause()
				if (video.readyState >= 1) persistVideoTime(editor, shape.id, video.currentTime)
			}
			if (shape.props.playing || shape.props.autoplay) {
				updates.push({ id: shape.id, type: 'video', props: { playing: false, autoplay: false } })
			}
		} else if (shape.type === 'image' && shape.props.playing) {
			updates.push({ id: shape.id, type: 'image', props: { playing: false } })
		}
	}
	for (const video of container.querySelectorAll<HTMLVideoElement>('video')) {
		video.pause()
	}
	if (updates.length) {
		editor.run(() => {
			editor.updateShapes(updates as never)
		}, { history: 'ignore' })
	}
}

const STORAGE_KEY = 'board.media-pause.v1'
const MAX_CACHED_ENTRIES = 600

type MediaPauseCache = Record<string, number>

let memoryCache: MediaPauseCache | null = null

function readCache(): MediaPauseCache {
	if (memoryCache) return memoryCache
	try {
		const raw = localStorage.getItem(STORAGE_KEY)
		const parsed = raw ? (JSON.parse(raw) as unknown) : null
		if (parsed && typeof parsed === 'object') {
			memoryCache = { ...(parsed as MediaPauseCache) }
			return memoryCache
		}
	} catch { /* Ignore storage errors. */ }
	memoryCache = {}
	return memoryCache
}

function writeCacheEntry(key: string, value: number) {
	const cache = readCache()
	if (cache[key] === value) return
	delete cache[key]
	cache[key] = value
	const keys = Object.keys(cache)
	if (keys.length > MAX_CACHED_ENTRIES) {
		for (const oldest of keys.slice(0, keys.length - MAX_CACHED_ENTRIES)) {
			delete cache[oldest]
		}
	}
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(cache))
	} catch { /* Ignore quota errors. */ }
}

function normalizeTime(seconds: number): number {
	if (!Number.isFinite(seconds) || seconds <= 0) return 0
	return Math.round(seconds * 1000) / 1000
}

export function getSavedVideoTime(shape: TLVideoShape): number {
	const cached = readCache()[`v:${shape.id}`]
	if (typeof cached === 'number' && Number.isFinite(cached) && cached >= 0) {
		return cached
	}
	return typeof shape.props.time === 'number' && Number.isFinite(shape.props.time) && shape.props.time > 0
		? shape.props.time
		: 0
}

export function persistVideoTime(editor: Editor, shapeId: TLShapeId, seconds: number) {
	const rounded = normalizeTime(seconds)
	writeCacheEntry(`v:${shapeId}`, rounded)
	if (editor.getIsReadonly()) return
	const shape = editor.getShape<TLVideoShape>(shapeId)
	if (!shape || shape.type !== 'video') return
	if (Math.abs((shape.props.time || 0) - rounded) < 0.005) return
	editor.run(() => {
		editor.updateShape({ id: shapeId, type: 'video', props: { time: rounded } })
	}, { history: 'ignore' })
}

export function getSavedGifFrame(shape: TLImageShape): number {
	const cached = readCache()[`g:${shape.id}`]
	if (typeof cached === 'number' && Number.isFinite(cached) && cached >= 0) {
		return Math.floor(cached)
	}
	const meta = (shape.meta ?? {}) as Record<string, unknown>
	if (typeof meta.boardGifFrame === 'number' && Number.isFinite(meta.boardGifFrame) && meta.boardGifFrame >= 0) {
		return Math.floor(meta.boardGifFrame)
	}
	return 0
}

export function persistGifFrame(editor: Editor, shapeId: TLShapeId, frameIndex: number) {
	const normalized = Math.max(0, Math.floor(Number.isFinite(frameIndex) ? frameIndex : 0))
	writeCacheEntry(`g:${shapeId}`, normalized)
	if (editor.getIsReadonly()) return
	const shape = editor.getShape<TLImageShape>(shapeId)
	if (!shape || shape.type !== 'image') return
	const meta = (shape.meta ?? {}) as Record<string, unknown>
	if (meta.boardGifFrame === normalized) return
	editor.run(() => {
		editor.updateShape({ id: shapeId, type: 'image', meta: { ...meta, boardGifFrame: normalized } })
	}, { history: 'ignore' })
}
