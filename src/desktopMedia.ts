// Unified media storage and 3-size preview cache.
// In the Tauri desktop app, originals are persisted to disk under app_data_dir/media/originals/
// and 3 preview tiers (sm: 96px, md: 384px, lg: 1280px) are generated in Rust.
// In the browser, previews are cached in IndexedDB (`board.previews.v1`) so reopening large boards is fast.

import { buildPreviewTiers, type PreviewResult } from './previewTiers'

export type PreviewTier = 'sm' | 'md' | 'lg'

export type StoredMediaMeta = {
	hash: string
	mimeType: string
	width: number
	height: number
	byteSize: number
	originalPath?: string
	hasPreviews: boolean
}

type TauriInternals = {
	invoke: <T>(cmd: string, args?: Record<string, unknown> | ArrayBuffer | Uint8Array, options?: { headers?: Record<string, string> }) => Promise<T>
}

export function isDesktopApp(): boolean {
	return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function getTauriInvoke(): TauriInternals['invoke'] | null {
	if (!isDesktopApp()) return null
	const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__
	return internals?.invoke ?? null
}

/** Call a desktop-shell command; resolves to null in the browser or on failure. */
export async function invokeDesktop<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
	const invoke = getTauriInvoke()
	if (!invoke) return null
	try {
		return await invoke<T>(cmd, args)
	} catch {
		return null
	}
}

/** Pick the right preview tier for the current canvas zoom level. */
export function previewTierForZoom(zoom: number): PreviewTier | 'original' {
	if (zoom < 0.14) return 'sm'
	if (zoom < 0.45) return 'md'
	if (zoom < 0.95) return 'lg'
	return 'original'
}

const PREVIEW_DB_NAME = 'board.previews.v1'
const PREVIEW_STORE = 'tiers'

let dbPromise: Promise<IDBDatabase | null> | null = null

function openPreviewDb(): Promise<IDBDatabase | null> {
	if (typeof indexedDB === 'undefined') return Promise.resolve(null)
	if (dbPromise) return dbPromise
	dbPromise = new Promise((resolve) => {
		const req = indexedDB.open(PREVIEW_DB_NAME, 1)
		req.onupgradeneeded = () => {
			const db = req.result
			if (!db.objectStoreNames.contains(PREVIEW_STORE)) {
				db.createObjectStore(PREVIEW_STORE)
			}
		}
		req.onsuccess = () => resolve(req.result)
		req.onerror = () => resolve(null)
	})
	return dbPromise
}

async function idbGet(key: string): Promise<Blob | null> {
	const db = await openPreviewDb()
	if (!db) return null
	return new Promise((resolve) => {
		const tx = db.transaction(PREVIEW_STORE, 'readonly')
		const req = tx.objectStore(PREVIEW_STORE).get(key)
		req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null)
		req.onerror = () => resolve(null)
	})
}

async function idbPutMany(entries: [string, Blob][]): Promise<void> {
	const db = await openPreviewDb()
	if (!db || !entries.length) return
	await new Promise<void>((resolve) => {
		const tx = db.transaction(PREVIEW_STORE, 'readwrite')
		const store = tx.objectStore(PREVIEW_STORE)
		for (const [key, value] of entries) store.put(value, key)
		tx.oncomplete = () => resolve()
		tx.onerror = () => resolve()
		tx.onabort = () => resolve()
	})
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
	if (typeof crypto !== 'undefined' && crypto.subtle) {
		const digest = await crypto.subtle.digest('SHA-256', buffer)
		return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
	}
	// Fallback non-cryptographic hash for insecure contexts
	const bytes = new Uint8Array(buffer)
	let h1 = 0x811c9dc5
	let h2 = 0x01000193
	for (let i = 0; i < bytes.length; i += Math.max(1, Math.floor(bytes.length / 4096))) {
		h1 = Math.imul(h1 ^ bytes[i], 0x01000193)
		h2 = Math.imul(h2 ^ bytes[i], 0x85ebca6b)
	}
	return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0') + bytes.length.toString(16)
}

// A small pool of preview workers, created on first use. Falls back to the main thread when workers
// or OffscreenCanvas are unavailable, or a worker fails to start.
type PreviewJob = { resolve: (result: PreviewResult) => void; reject: (error: Error) => void }
let previewPool: { workers: Worker[]; jobs: Map<number, PreviewJob>; next: number; seq: number } | null | undefined

function getPreviewPool() {
	if (previewPool !== undefined) return previewPool
	previewPool = null
	if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null
	try {
		const size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))
		const jobs = new Map<number, PreviewJob>()
		const workers = Array.from({ length: size }, () => {
			const worker = new Worker(new URL('./previewWorker.ts', import.meta.url), { type: 'module' })
			worker.onmessage = (event: MessageEvent<{ id: number; result?: PreviewResult; error?: string }>) => {
				const job = jobs.get(event.data.id)
				jobs.delete(event.data.id)
				if (event.data.result) job?.resolve(event.data.result)
				else job?.reject(new Error(event.data.error ?? 'Preview worker failed'))
			}
			worker.onerror = () => {
				// A worker that can't load (e.g. blocked by CSP) disables the pool; queued jobs fall back.
				previewPool = null
				for (const job of jobs.values()) job.reject(new Error('Preview worker unavailable'))
				jobs.clear()
				workers.forEach((w) => w.terminate())
			}
			return worker
		})
		previewPool = { workers, jobs, next: 0, seq: 0 }
	} catch {
		previewPool = null
	}
	return previewPool
}

async function generatePreviews(file: Blob): Promise<PreviewResult> {
	const pool = getPreviewPool()
	if (pool) {
		try {
			return await new Promise<PreviewResult>((resolve, reject) => {
				const id = pool.seq++
				pool.jobs.set(id, { resolve, reject })
				pool.workers[pool.next++ % pool.workers.length].postMessage({ id, file })
			})
		} catch {
			// Fall through to the main thread.
		}
	}
	return buildPreviewTiers(file)
}

const memoryHashByAssetId = new Map<string, string>()

export function registerAssetMediaHash(assetId: string, hash: string) {
	memoryHashByAssetId.set(assetId, hash)
}

export function getAssetMediaHash(assetId: string): string | undefined {
	return memoryHashByAssetId.get(assetId)
}

/**
 * Persist original media bytes to disk (in Tauri) and pre-generate 3 preview tiers.
 * In web mode, generates and caches the 3 preview tiers in IndexedDB.
 */
export async function storeMediaAndGeneratePreviews(
	file: Blob,
	mimeType: string,
): Promise<StoredMediaMeta | null> {
	const buffer = await file.arrayBuffer()
	const invoke = getTauriInvoke()
	if (invoke) {
		try {
			const res = await invoke<{
				hash: string
				mime_type: string
				width: number
				height: number
				byte_size: number
				original_path: string
				has_previews: boolean
			}>('store_media_bytes', buffer, { headers: { 'x-mime-type': mimeType } })
			return {
				hash: res.hash,
				mimeType: res.mime_type,
				width: res.width,
				height: res.height,
				byteSize: res.byte_size,
				originalPath: res.original_path,
				hasPreviews: res.has_previews,
			}
		} catch (error) {
			console.warn('Desktop media store failed, using browser fallback:', error)
		}
	}

	const hash = await sha256Hex(buffer)
	const isRaster = mimeType.startsWith('image/') && mimeType !== 'image/svg+xml'
	let width = 0
	let height = 0
	let hasPreviews = false
	if (isRaster) {
		try {
			// Decoding and all three tiers happen in a worker; the size comes from the same decode.
			const previews = await generatePreviews(file)
			width = previews.width
			height = previews.height
			if (!(await idbGet(`${hash}:sm`))) {
				await idbPutMany(Object.entries(previews.tiers).map(([tier, blob]) => [`${hash}:${tier}`, blob] as [string, Blob]))
			}
			hasPreviews = true
		} catch {
			hasPreviews = false
		}
	}
	return {
		hash,
		mimeType,
		width,
		height,
		byteSize: buffer.byteLength,
		hasPreviews,
	}
}

/**
 * Retrieve a cached preview Blob for a given media hash and tier (sm | md | lg).
 * Uses Rust disk cache in Tauri, or IndexedDB cache in the browser.
 */
export async function getCachedPreviewBlob(
	hash: string,
	tier: PreviewTier,
): Promise<Blob | null> {
	const invoke = getTauriInvoke()
	if (invoke) {
		try {
			const res = await invoke<{ data_url: string }>('get_media_preview', { hash, tier })
			if (res?.data_url) {
				return await (await fetch(res.data_url)).blob()
			}
		} catch {
			// Fall through to IndexedDB / standard resolution
		}
	}
	return idbGet(`${hash}:${tier}`)
}

export async function getDesktopMediaStats(): Promise<{
	originalCount: number
	previewCount: number
	totalBytes: number
	rootDir: string
} | null> {
	const invoke = getTauriInvoke()
	if (!invoke) return null
	try {
		const res = await invoke<{
			original_count: number
			preview_count: number
			total_bytes: number
			root_dir: string
		}>('list_media_stats')
		return {
			originalCount: res.original_count,
			previewCount: res.preview_count,
			totalBytes: res.total_bytes,
			rootDir: res.root_dir,
		}
	} catch {
		return null
	}
}
