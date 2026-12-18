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

/**
 * Hydrates a single preview-only cloud asset with its verified original bytes from R2,
 * writes the original File into the board's IndexedDB `assets` store, and nudges tldraw
 * to reload the upgraded asset in place without touching undo history.
 */
export function hydrateLazyAsset(
	persistenceKey: string,
	assetId: string,
	fetchOriginal: (entry: LazyAssetEntry) => Promise<Blob>,
	editor?: Editor | null,
): Promise<boolean> {
	const key = `${persistenceKey}::${assetId}`
	const existing = inflightHydrations.get(key)
	if (existing) return existing

	const entry = getLazyAssetMap(persistenceKey)[assetId]
	if (!entry || !entry.previewOnly) return Promise.resolve(false)

	const task = (async () => {
		const blob = await fetchOriginal(entry)
		const file = new File([blob], entry.name || assetId, { type: entry.type || blob.type })
		await writeLocalMediaFiles(persistenceKey, new Map([[assetId, file]]))
		markLazyAssetHydrated(persistenceKey, assetId)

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
		onProgress?: (completed: number, total: number) => void
	},
): Promise<number> {
	const map = getLazyAssetMap(persistenceKey)
	const pending = assetIds.filter((id) => map[id]?.previewOnly)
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
				await hydrateLazyAsset(persistenceKey, id, fetchOriginal, editor)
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
