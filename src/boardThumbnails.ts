// Home-screen board thumbnails.
//
// A full tldraw export of a 10,000-image board would embed every original, so instead this
// draws a small schematic of the board on a canvas: up to MAX_ITEMS of the largest items in
// their real positions, rotations and crops, using the 96/384 px preview tiers Board already
// caches for images, and simple tonal blocks for notes, frames, text and other shapes.
// Thumbnails live in their own IndexedDB store, keyed by board id.
import type { Editor, TLAssetId, TLShape } from 'tldraw'
import { boardThemes } from './BoardGuides'
import { getAssetMediaHash, getCachedPreviewBlob } from './desktopMedia'
import type { BackupManifest } from './boardBackup'

const DB_NAME = 'board.thumbnails.v1'
const STORE = 'thumbs'
const WIDTH = 640
const HEIGHT = 320
const PADDING = 0.07
const MAX_ITEMS = 200
const IMAGE_CONCURRENCY = 6
const IMAGE_BUDGET_MS = 4000

type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number }
type ImageSource = { assetId: TLAssetId; hash?: string; tier: 'sm' | 'md' }
type Item = {
	kind: 'image' | 'video' | 'note' | 'frame' | 'text' | 'geo' | 'link' | 'other'
	transform: Matrix
	w: number
	h: number
	fill?: string
	crop?: { x: number; y: number; w: number; h: number }
	image?: ImageSource
}

// ---- Storage ---------------------------------------------------------------------------
let dbPromise: Promise<IDBDatabase> | null = null
function db() {
	dbPromise ??= new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 1)
		request.onupgradeneeded = () => request.result.createObjectStore(STORE)
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => { dbPromise = null; reject(request.error) }
	})
	return dbPromise
}
async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	const store = (await db()).transaction(STORE, mode).objectStore(STORE)
	return new Promise((resolve, reject) => {
		const request = work(store)
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
}

/** A stored thumbnail plus the board colour behind it, so Home can letterbox it seamlessly. */
export type BoardThumbnail = { blob: Blob; background: string; coverRev?: string }

export async function getBoardThumbnail(id: string): Promise<BoardThumbnail | null> {
	const entry = await run<BoardThumbnail | undefined>('readonly', (store) => store.get(id)).catch(() => undefined)
	return entry?.blob instanceof Blob ? entry : null
}

export async function saveBoardThumbnail(id: string, entry: BoardThumbnail): Promise<void> {
	await run('readwrite', (store) => store.put(entry, id))
}

export async function deleteBoardThumbnail(id: string): Promise<void> {
	await run('readwrite', (store) => store.delete(id)).catch(() => undefined)
}

export async function loadBoardThumbnails(ids: string[]): Promise<Map<string, BoardThumbnail>> {
	const found = new Map<string, BoardThumbnail>()
	await Promise.all(ids.map(async (id) => {
		const entry = await run<BoardThumbnail | undefined>('readonly', (store) => store.get(id)).catch(() => undefined)
		if (entry?.blob instanceof Blob) found.set(id, entry)
	}))
	return found
}

async function decodeThumbBitmap(blob: Blob, max: number): Promise<ImageBitmap> {
	const probe = await createImageBitmap(blob)
	const ratio = Math.min(1, max / Math.max(probe.width, probe.height))
	if (ratio < 1) {
		try {
			const resized = await createImageBitmap(probe, {
				resizeWidth: Math.max(1, Math.round(probe.width * ratio)),
				resizeHeight: Math.max(1, Math.round(probe.height * ratio)),
				resizeQuality: 'medium',
			})
			probe.close()
			return resized
		} catch {
			// Safari/WebKit builds that reject resize options on ImageBitmap can draw the full bitmap directly.
			return probe
		}
	}
	return probe
}

async function encodeThumbnailBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
	const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.86))
	if (webp && webp.type === 'image/webp') return webp
	// Safari/iOS WebKit falls back to large PNG when asked for WebP; use compact JPEG instead.
	const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.84))
	return jpeg ?? webp
}

// ---- Capture ---------------------------------------------------------------------------
/**
 * Reads everything needed from the editor synchronously, so a capture started just before
 * leaving a board still works after the editor unmounts; only image decoding is async.
 */
function planThumbnail(editor: Editor, dark: boolean) {
	const bounds = editor.getCurrentPageBounds()
	if (!bounds || bounds.w <= 0 || bounds.h <= 0) return null
	const usableW = WIDTH * (1 - PADDING * 2)
	const usableH = HEIGHT * (1 - PADDING * 2)
	const scale = Math.min(usableW / bounds.w, usableH / bounds.h)
	const offsetX = (WIDTH - bounds.w * scale) / 2 - bounds.x * scale
	const offsetY = (HEIGHT - bounds.h * scale) / 2 - bounds.y * scale
	const colors = boardThemes.default.colors[dark ? 'dark' : 'light'] as unknown as Record<string, { noteFill?: string } | undefined>

	const sorted = editor.getCurrentPageShapesSorted()
	const keep = new Set(
		[...sorted]
			.filter((shape) => shape.type !== 'group')
			.map((shape) => {
				const { w, h } = editor.getShapeGeometry(shape).bounds
				return { shape, area: w * h }
			})
			.sort((a, b) => b.area - a.area)
			.slice(0, MAX_ITEMS)
			.map(({ shape }) => shape.id),
	)

	const items: Item[] = []
	for (const shape of sorted) {
		if (!keep.has(shape.id)) continue
		const geometry = editor.getShapeGeometry(shape).bounds
		const m = editor.getShapePageTransform(shape)
		const transform = { a: m.a * scale, b: m.b * scale, c: m.c * scale, d: m.d * scale, e: m.e * scale + offsetX, f: m.f * scale + offsetY }
		const base = { transform, w: geometry.w, h: geometry.h }
		items.push(describe(editor, shape, base, Math.max(geometry.w, geometry.h) * scale, colors))
	}
	// The board's own background colour (set on the canvas workspace), with the defaults as fallback.
	const background = getComputedStyle(editor.getContainer()).getPropertyValue('--board-background').trim()
	return { items, background: background || (dark ? '#0f0f10' : '#f6f6f4'), dark }
}

function describe(
	editor: Editor,
	shape: TLShape,
	base: Pick<Item, 'transform' | 'w' | 'h'>,
	drawnSize: number,
	colors: Record<string, { noteFill?: string } | undefined>,
): Item {
	const props = shape.props as Record<string, unknown>
	switch (shape.type) {
		case 'image': {
			const assetId = props.assetId as TLAssetId | null
			const crop = props.crop as { topLeft: { x: number; y: number }; bottomRight: { x: number; y: number } } | null
			if (!assetId) return { ...base, kind: 'other' }
			const asset = editor.getAsset(assetId)
			const hash = (asset?.meta?.boardMediaHash as string | undefined) || getAssetMediaHash(assetId)
			return {
				...base, kind: 'image',
				image: { assetId, hash, tier: drawnSize <= 96 ? 'sm' : 'md' },
				crop: crop ? { x: crop.topLeft.x, y: crop.topLeft.y, w: crop.bottomRight.x - crop.topLeft.x, h: crop.bottomRight.y - crop.topLeft.y } : undefined,
			}
		}
		case 'video': return { ...base, kind: 'video' }
		case 'note': return { ...base, kind: 'note', fill: colors[String(props.color)]?.noteFill ?? '#fde68a' }
		case 'frame': return { ...base, kind: 'frame' }
		case 'text': return { ...base, kind: 'text' }
		case 'geo': return { ...base, kind: 'geo' }
		case 'board-link': return { ...base, kind: 'link' }
		default: return { ...base, kind: 'other' }
	}
}

async function loadImages(editor: Editor, items: Item[]) {
	const sources = [...new Map(items.filter((item) => item.image).map((item) => [item.image!.assetId + item.image!.tier, item.image!])).values()]
	const bitmaps = new Map<string, ImageBitmap>()
	const deadline = Date.now() + IMAGE_BUDGET_MS
	let next = 0
	const worker = async () => {
		while (next < sources.length && Date.now() < deadline) {
			const source = sources[next++]
			try {
				let blob = source.hash ? await getCachedPreviewBlob(source.hash, source.tier) : null
				if (!blob) {
					const url = await editor.resolveAssetUrl(source.assetId, { screenScale: source.tier === 'sm' ? 0.1 : 0.3 })
					if (url) blob = await (await fetch(url)).blob()
				}
				if (!blob) continue
				const max = source.tier === 'sm' ? 96 : 384
				bitmaps.set(source.assetId + source.tier, await decodeThumbBitmap(blob, max))
			} catch {
				// An image that can't be read is drawn as a tonal block instead.
			}
		}
	}
	await Promise.all(Array.from({ length: Math.min(IMAGE_CONCURRENCY, sources.length) }, worker))
	return bitmaps
}

function roundRect(ctx: CanvasRenderingContext2D, w: number, h: number, r: number) {
	ctx.beginPath()
	ctx.roundRect(0, 0, w, h, Math.min(r, w / 2, h / 2))
}

function draw(items: Item[], bitmaps: Map<string, ImageBitmap>, background: string, dark: boolean) {
	const canvas = document.createElement('canvas')
	canvas.width = WIDTH
	canvas.height = HEIGHT
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	ctx.fillStyle = background
	ctx.fillRect(0, 0, WIDTH, HEIGHT)
	ctx.imageSmoothingQuality = 'high'
	const ink = dark ? 'rgb(255 255 255 / 16%)' : 'rgb(17 17 17 / 12%)'
	const surface = dark ? '#18181b' : '#ffffff'
	for (const item of items) {
		const { a, b, c, d, e, f } = item.transform
		ctx.setTransform(a, b, c, d, e, f)
		const unit = 1 / Math.hypot(a, b) // one output pixel in shape space
		ctx.lineWidth = unit
		switch (item.kind) {
			case 'image': {
				const bitmap = item.image && bitmaps.get(item.image.assetId + item.image.tier)
				if (!bitmap) { ctx.fillStyle = ink; ctx.fillRect(0, 0, item.w, item.h); break }
				const crop = item.crop ?? { x: 0, y: 0, w: 1, h: 1 }
				ctx.drawImage(bitmap, crop.x * bitmap.width, crop.y * bitmap.height, crop.w * bitmap.width, crop.h * bitmap.height, 0, 0, item.w, item.h)
				break
			}
			case 'video':
				ctx.fillStyle = dark ? '#26262b' : '#2a2a2e'
				ctx.fillRect(0, 0, item.w, item.h)
				ctx.fillStyle = 'rgb(255 255 255 / 70%)'
				ctx.beginPath()
				ctx.moveTo(item.w / 2 - item.h * 0.08, item.h / 2 - item.h * 0.1)
				ctx.lineTo(item.w / 2 + item.h * 0.1, item.h / 2)
				ctx.lineTo(item.w / 2 - item.h * 0.08, item.h / 2 + item.h * 0.1)
				ctx.fill()
				break
			case 'note':
				ctx.fillStyle = item.fill ?? '#fde68a'
				ctx.fillRect(0, 0, item.w, item.h)
				break
			case 'frame':
				ctx.fillStyle = surface
				ctx.fillRect(0, 0, item.w, item.h)
				ctx.strokeStyle = ink
				ctx.strokeRect(0, 0, item.w, item.h)
				break
			case 'link':
				roundRect(ctx, item.w, item.h, 12)
				ctx.fillStyle = surface
				ctx.fill()
				ctx.strokeStyle = ink
				ctx.stroke()
				break
			case 'text': {
				// Text reads as a few lines of type at thumbnail scale.
				ctx.fillStyle = dark ? 'rgb(255 255 255 / 55%)' : 'rgb(17 17 17 / 55%)'
				const line = Math.min(item.h, 18 * unit + item.h * 0.5)
				ctx.fillRect(0, (item.h - line) / 2, item.w * 0.9, Math.max(line * 0.55, unit))
				break
			}
			case 'geo':
				ctx.strokeStyle = dark ? 'rgb(255 255 255 / 45%)' : 'rgb(17 17 17 / 45%)'
				ctx.lineWidth = 1.5 * unit
				ctx.strokeRect(0, 0, item.w, item.h)
				break
			default:
				ctx.fillStyle = ink
				ctx.fillRect(0, 0, item.w, item.h)
		}
	}
	return canvas
}

/** Renders and stores a thumbnail for the editor's current page. Empty boards have none. */
export async function captureBoardThumbnail(
	editor: Editor,
	boardId: string,
	dark: boolean,
): Promise<{ changed: boolean; entry: BoardThumbnail | null }> {
	const plan = planThumbnail(editor, dark)
	if (!plan) {
		await run('readwrite', (store) => store.delete(boardId)).catch(() => undefined)
		return { changed: true, entry: null }
	}
	const bitmaps = await loadImages(editor, plan.items)
	try {
		const canvas = draw(plan.items, bitmaps, plan.background, plan.dark)
		if (!canvas) return { changed: false, entry: null }
		const blob = await encodeThumbnailBlob(canvas)
		if (!blob) return { changed: false, entry: null }
		const entry: BoardThumbnail = { blob, background: plan.background }
		await run('readwrite', (store) => store.put(entry, boardId))
		return { changed: true, entry }
	} finally {
		for (const bitmap of bitmaps.values()) bitmap.close()
	}
}

type ManifestRecord = {
	id: string
	typeName?: string
	type?: string
	parentId?: string
	index?: string
	x?: number
	y?: number
	rotation?: number
	props?: Record<string, unknown>
}

function mulMatrix(p: Matrix, c: Matrix): Matrix {
	return {
		a: p.a * c.a + p.c * c.b,
		b: p.b * c.a + p.d * c.b,
		c: p.a * c.c + p.c * c.d,
		d: p.b * c.c + p.d * c.d,
		e: p.a * c.e + p.c * c.f + p.e,
		f: p.b * c.e + p.d * c.f + p.f,
	}
}

function localMatrix(x: number, y: number, rotation: number): Matrix {
	const cos = Math.cos(rotation)
	const sin = Math.sin(rotation)
	return { a: cos, b: sin, c: -sin, d: cos, e: x, f: y }
}

/**
 * Generates a schematic 640×320 cover directly from a cloud board manifest (without opening tldraw)
 * so pre-existing cloud boards without an uploaded R2 cover still show real covers on first load.
 */
export async function renderCoverFromCloudManifest(
	manifest: BackupManifest,
	hashes: string[],
	fetchImageBlob: (hash: string, type: string, size: number) => Promise<Blob | null>,
): Promise<BoardThumbnail | null> {
	const store = manifest.document?.store as Record<string, ManifestRecord> | undefined
	if (!store) return null
	const records = Object.values(store)
	const pages = records
		.filter((rec) => rec.typeName === 'page')
		.sort((a, b) => String(a.index ?? '').localeCompare(String(b.index ?? '')))
	const firstPage = pages[0]
	if (!firstPage) return null

	const byId = new Map<string, ManifestRecord>()
	for (const rec of records) byId.set(rec.id, rec)

	const worldCache = new Map<string, Matrix>()
	const onFirstPage = (rec: ManifestRecord): boolean => {
		let cur: ManifestRecord | undefined = rec
		let depth = 0
		while (cur && depth < 16) {
			if (cur.parentId === firstPage.id) return true
			if (!cur.parentId || cur.parentId.startsWith('page:')) return false
			cur = byId.get(cur.parentId)
			depth++
		}
		return false
	}
	const getWorld = (rec: ManifestRecord): Matrix => {
		const cached = worldCache.get(rec.id)
		if (cached) return cached
		const own = localMatrix(Number(rec.x) || 0, Number(rec.y) || 0, Number(rec.rotation) || 0)
		const parent = rec.parentId && !rec.parentId.startsWith('page:') ? byId.get(rec.parentId) : undefined
		const m = parent ? mulMatrix(getWorld(parent), own) : own
		worldCache.set(rec.id, m)
		return m
	}

	const shapeRecords = records
		.filter((rec) => rec.typeName === 'shape' && rec.type !== 'group' && onFirstPage(rec))
		.sort((a, b) => String(a.index ?? '').localeCompare(String(b.index ?? '')))
	if (!shapeRecords.length) return null

	const mediaByAssetId = new Map<string, { hash: string; type: string; size: number }>()
	if (Array.isArray(manifest.media)) {
		for (let i = 0; i < manifest.media.length; i++) {
			const entry = manifest.media[i]
			const hash = hashes[i]
			if (entry?.id && hash) mediaByAssetId.set(entry.id, { hash, type: entry.type, size: entry.size })
		}
	}

	const measured = shapeRecords.map((rec) => {
		const props = rec.props ?? {}
		const defaultSize = rec.type === 'note' ? 200 : rec.type === 'text' ? 180 : 120
		const w = Math.max(1, Number(props.w) || defaultSize)
		const h = Math.max(1, Number(props.h) || (rec.type === 'text' ? 40 : defaultSize))
		const m = getWorld(rec)
		const corners = [
			[m.e, m.f],
			[m.a * w + m.e, m.b * w + m.f],
			[m.c * h + m.e, m.d * h + m.f],
			[m.a * w + m.c * h + m.e, m.b * w + m.d * h + m.f],
		]
		let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
		for (const [cx, cy] of corners) {
			if (cx < minX) minX = cx
			if (cy < minY) minY = cy
			if (cx > maxX) maxX = cx
			if (cy > maxY) maxY = cy
		}
		return { rec, props, w, h, m, area: w * h, minX, minY, maxX, maxY }
	})

	let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
	for (const entry of measured) {
		if (entry.minX < minX) minX = entry.minX
		if (entry.minY < minY) minY = entry.minY
		if (entry.maxX > maxX) maxX = entry.maxX
		if (entry.maxY > maxY) maxY = entry.maxY
	}
	const boundsW = maxX - minX
	const boundsH = maxY - minY
	if (!Number.isFinite(boundsW) || !Number.isFinite(boundsH) || boundsW <= 0 || boundsH <= 0) return null

	const usableW = WIDTH * (1 - PADDING * 2)
	const usableH = HEIGHT * (1 - PADDING * 2)
	const scale = Math.min(usableW / boundsW, usableH / boundsH)
	const offsetX = (WIDTH - boundsW * scale) / 2 - minX * scale
	const offsetY = (HEIGHT - boundsH * scale) / 2 - minY * scale
	const colors = boardThemes.default.colors.light as unknown as Record<string, { noteFill?: string } | undefined>

	const keep = new Set(
		[...measured]
			.sort((a, b) => b.area - a.area)
			.slice(0, MAX_ITEMS)
			.map((entry) => entry.rec.id),
	)

	const items: Item[] = []
	const neededImages = new Map<string, { assetId: TLAssetId; hash: string; type: string; size: number; tier: 'sm' | 'md' }>()
	for (const entry of measured) {
		if (!keep.has(entry.rec.id)) continue
		const m = entry.m
		const transform: Matrix = {
			a: m.a * scale, b: m.b * scale, c: m.c * scale, d: m.d * scale,
			e: m.e * scale + offsetX, f: m.f * scale + offsetY,
		}
		const base = { transform, w: entry.w, h: entry.h }
		const drawnSize = Math.max(entry.w, entry.h) * scale
		switch (entry.rec.type) {
			case 'image': {
				const assetId = entry.props.assetId as TLAssetId | null
				const media = assetId ? mediaByAssetId.get(assetId) : undefined
				const crop = entry.props.crop as { topLeft: { x: number; y: number }; bottomRight: { x: number; y: number } } | null
				if (!assetId || !media) { items.push({ ...base, kind: 'other' }); break }
				const tier: 'sm' | 'md' = drawnSize <= 96 ? 'sm' : 'md'
				neededImages.set(assetId + tier, { assetId, hash: media.hash, type: media.type, size: media.size, tier })
				items.push({
					...base,
					kind: 'image',
					image: { assetId, hash: media.hash, tier },
					crop: crop ? {
						x: crop.topLeft.x,
						y: crop.topLeft.y,
						w: crop.bottomRight.x - crop.topLeft.x,
						h: crop.bottomRight.y - crop.topLeft.y,
					} : undefined,
				})
				break
			}
			case 'video': items.push({ ...base, kind: 'video' }); break
			case 'note': items.push({ ...base, kind: 'note', fill: colors[String(entry.props.color)]?.noteFill ?? '#fde68a' }); break
			case 'frame': items.push({ ...base, kind: 'frame' }); break
			case 'text': items.push({ ...base, kind: 'text' }); break
			case 'geo': items.push({ ...base, kind: 'geo' }); break
			case 'board-link': items.push({ ...base, kind: 'link' }); break
			default: items.push({ ...base, kind: 'other' }); break
		}
	}

	const sources = [...neededImages.values()]
	const bitmaps = new Map<string, ImageBitmap>()
	const deadline = Date.now() + IMAGE_BUDGET_MS
	let next = 0
	const worker = async () => {
		while (next < sources.length && Date.now() < deadline) {
			const source = sources[next++]
			try {
				let blob = await getCachedPreviewBlob(source.hash, source.tier)
				if (!blob) blob = await fetchImageBlob(source.hash, source.type, source.size)
				if (!blob) continue
				bitmaps.set(source.assetId + source.tier, await decodeThumbBitmap(blob, source.tier === 'sm' ? 96 : 384))
			} catch {
				// Fall back to tonal block if an image cannot be decoded.
			}
		}
	}
	await Promise.all(Array.from({ length: Math.min(IMAGE_CONCURRENCY, sources.length) }, worker))

	const background = '#f6f6f4'
	try {
		const canvas = draw(items, bitmaps, background, false)
		if (!canvas) return null
		const blob = await encodeThumbnailBlob(canvas)
		if (!blob) return null
		return { blob, background }
	} finally {
		for (const bitmap of bitmaps.values()) bitmap.close()
	}
}

/**
 * Keeps a board's thumbnail current: once shortly after opening, then after edits settle.
 * `flush` runs a pending capture right away (used when leaving the board).
 */
export function createThumbnailScheduler(
	editor: Editor,
	boardId: string,
	isDark: () => boolean,
	onSaved?: (entry: BoardThumbnail | null) => void,
	delay = 2000,
) {
	let timer: ReturnType<typeof setTimeout> | undefined
	let running: Promise<void> | null = null
	const capture = () => {
		timer = undefined
		if (running) return running
		running = captureBoardThumbnail(editor, boardId, isDark())
			.then(({ changed, entry }) => { if (changed) onSaved?.(entry) })
			.catch((error: unknown) => console.warn('Could not save the board thumbnail:', error))
			.finally(() => { running = null })
		return running
	}
	return {
		schedule() {
			clearTimeout(timer)
			timer = setTimeout(capture, delay)
		},
		flush() {
			if (timer === undefined) return
			clearTimeout(timer)
			void capture()
		},
		dispose() { clearTimeout(timer); timer = undefined },
	}
}
