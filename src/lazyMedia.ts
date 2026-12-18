import type { Editor, TLAssetId } from 'tldraw'
import { writeLocalMediaFiles } from './boardBackup'

export type LazyAssetEntry = {
	hash: string
	size: number
	type: string
	name: string
	previewOnly: boolean
}

const LAZY_STORAGE_KEY = 'board.lazy-media.v1'

type LazyStore = Record<string, Record<string, LazyAssetEntry>>

function readStore(): LazyStore {
	try {
		const raw = localStorage.getItem(LAZY_STORAGE_KEY)
		if (!raw) return {}
		const parsed = JSON.parse(raw)
		return parsed && typeof parsed === 'object' ? (parsed as LazyStore) : {}
	} catch {
		return {}
	}
}

function writeStore(store: LazyStore) {
	try {
		localStorage.setItem(LAZY_STORAGE_KEY, JSON.stringify(store))
	} catch {
		// Quota errors are non-fatal; originals can still hydrate on demand.
	}
}

export function getLazyAssetMap(persistenceKey: string): Record<string, LazyAssetEntry> {
	return readStore()[persistenceKey] ?? {}
}

export function setLazyAssetMap(persistenceKey: string, map: Record<string, LazyAssetEntry>) {
	const store = readStore()
	if (Object.keys(map).length === 0) {
		delete store[persistenceKey]
	} else {
		store[persistenceKey] = map
	}
	writeStore(store)
}

export function upsertLazyAssetEntries(persistenceKey: string, entries: Record<string, LazyAssetEntry>) {
	if (Object.keys(entries).length === 0) return
	const store = readStore()
	store[persistenceKey] = { ...(store[persistenceKey] ?? {}), ...entries }
	writeStore(store)
}

export function markLazyAssetHydrated(persistenceKey: string, assetId: string) {
	const store = readStore()
	const boardMap = store[persistenceKey]
	if (!boardMap?.[assetId]) return
	boardMap[assetId] = { ...boardMap[assetId], previewOnly: false }
	writeStore(store)
}

export function clearLazyAssetMap(persistenceKey: string) {
	const store = readStore()
	if (store[persistenceKey]) {
		delete store[persistenceKey]
		writeStore(store)
	}
}

export function getPendingLazyAssetIds(persistenceKey: string): string[] {
	const map = getLazyAssetMap(persistenceKey)
	return Object.entries(map)
		.filter(([, entry]) => entry.previewOnly)
		.map(([assetId]) => assetId)
}

const inflightHydrations = new Map<string, Promise<boolean>>()
const hydratedObjectUrls = new Map<string, string>()
const wrappedEditors = new WeakSet<Editor>()

function hydratedUrlKey(persistenceKey: string, assetId: string): string {
	return `${persistenceKey}::${assetId}`
}

export function getHydratedAssetUrl(persistenceKey: string, assetId: string): string | null {
	return hydratedObjectUrls.get(hydratedUrlKey(persistenceKey, assetId)) ?? null
}

export function registerHydratedAssetFile(persistenceKey: string, assetId: string, blob: Blob): string {
	const key = hydratedUrlKey(persistenceKey, assetId)
	const previous = hydratedObjectUrls.get(key)
	const next = URL.createObjectURL(blob)
	hydratedObjectUrls.set(key, next)
	if (previous) {
		// Revoke on next tick after React commits the new URL so active <img>/<video> never flashes broken.
		setTimeout(() => URL.revokeObjectURL(previous), 2000)
	}
	return next
}

export function revokeHydratedAssetUrls(persistenceKey: string) {
	const prefix = `${persistenceKey}::`
	for (const [key, url] of hydratedObjectUrls) {
		if (key.startsWith(prefix)) {
			URL.revokeObjectURL(url)
			hydratedObjectUrls.delete(key)
		}
	}
}

/**
 * Wraps tldraw's `assets.resolve` on a mounted Editor so:
 * 1. Freshly hydrated assets immediately resolve to their new `blob:` URL, bypassing `useLocalStore`'s
 *    internal `objectURLCache` (which otherwise caches initial 0-byte/preview blobs for the whole session).
 * 2. 0-byte placeholder blobs (deferred while hydrating) resolve to `null` instead of a broken image/GIF.
 */
export function installHydratedAssetResolver(editor: Editor, persistenceKey: string) {
	if (wrappedEditors.has(editor)) return
	wrappedEditors.add(editor)
	const assets = editor.store.props.assets
	const baseResolve = assets.resolve.bind(assets)
	assets.resolve = async (asset, ctx) => {
		const fresh = getHydratedAssetUrl(persistenceKey, asset.id)
		if (fresh) return fresh
		const resolved = await baseResolve(asset, ctx)
		if (resolved && resolved.startsWith('blob:')) {
			try {
				const blob = await (await fetch(resolved)).blob()
				if (blob.size === 0) return null
			} catch {
				// If probing fails, fall through to returning the resolved URL.
			}
		}
		return resolved
	}
}

/**
 * Hydrates a single preview-only (or empty placeholder) cloud asset with its verified original bytes
 * from R2, writes the original File into the board's IndexedDB `assets` store, registers a fresh
 * object URL to bypass tldraw's internal `objectURLCache`, and nudges tldraw to re-render in place.
 */
export function hydrateLazyAsset(
	persistenceKey: string,
	assetId: string,
	fetchOriginal: (entry: LazyAssetEntry) => Promise<Blob>,
	editor?: Editor | null,
	options?: { force?: boolean },
): Promise<boolean> {
	const key = `${persistenceKey}::${assetId}`
	const existing = inflightHydrations.get(key)
	if (existing) return existing

	const entry = getLazyAssetMap(persistenceKey)[assetId]
	if (!entry || (!entry.previewOnly && !options?.force)) return Promise.resolve(false)

	const task = (async () => {
		const blob = await fetchOriginal(entry)
		const file = new File([blob], entry.name || assetId, { type: entry.type || blob.type })
		await writeLocalMediaFiles(persistenceKey, new Map([[assetId, file]]))
		markLazyAssetHydrated(persistenceKey, assetId)
		registerHydratedAssetFile(persistenceKey, assetId, file)

		if (editor) {
			const record = editor.store.get(assetId as TLAssetId)
			if (record && record.typeName === 'asset') {
				const prevMeta = (record.meta ?? {}) as Record<string, unknown>
				editor.store.mergeRemoteChanges(() => {
					editor.store.put([
						{
							...record,
							meta: { ...prevMeta, boardHydratedAt: Date.now() },
						},
					])
				})
			}
		}
		return true
	})().finally(() => {
		inflightHydrations.delete(key)
	})

	inflightHydrations.set(key, task)
	return task
}

/**
 * Hydrates a list of pending assets with bounded concurrency (default 4).
 */
export async function hydrateLazyAssetBatch(
	persistenceKey: string,
	assetIds: string[],
	fetchOriginal: (entry: LazyAssetEntry) => Promise<Blob>,
	editor?: Editor | null,
	options?: {
		concurrency?: number
		signal?: AbortSignal
		forceIds?: Set<string>
		onProgress?: (completed: number, total: number) => void
	},
): Promise<number> {
	const map = getLazyAssetMap(persistenceKey)
	const forceIds = options?.forceIds
	const pending = assetIds.filter((id) => map[id] && (map[id].previewOnly || forceIds?.has(id)))
	if (pending.length === 0) return 0

	const concurrency = options?.concurrency ?? 4
	let completed = 0
	let next = 0
	options?.onProgress?.(0, pending.length)

	const worker = async () => {
		while (next < pending.length) {
			if (options?.signal?.aborted) return
			const id = pending[next++]
			try {
				await hydrateLazyAsset(persistenceKey, id, fetchOriginal, editor, { force: forceIds?.has(id) })
			} catch {
				// Leave previewOnly=true so a later retry or focus attempt succeeds.
			} finally {
				completed += 1
				options?.onProgress?.(completed, pending.length)
			}
		}
	}

	await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, worker))
	return completed
}
