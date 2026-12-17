// Version history: snapshots of a board's document kept in IndexedDB, newest first.
//
// Each version stores the board's records minus its assets. Asset records are stored once per board
// in a separate table and shared by every version, so a 5,000-photo board doesn't copy its media
// records 50 times. Media files themselves stay in tldraw's asset store; `getVersionAssetIds` tells
// the on-open cleanup which assets an older version still needs, so restoring brings photos back.
import { loadSnapshot, type Editor, type TLRecord, type TLStoreSnapshot } from 'tldraw'

const DB_NAME = 'board.versions.v1'
const VERSIONS = 'versions'
const DOCUMENTS = 'documents'
const ASSETS = 'assets'
export const MAX_VERSIONS = 50
export const AUTO_VERSION_INTERVAL_MS = 10 * 60 * 1000

export type VersionReason = 'opened' | 'auto' | 'manual' | 'before-restore'

export type BoardVersionSummary = {
	id: string
	boardId: string
	createdAt: number
	reason: VersionReason
	shapeCount: number
	pageCount: number
	name?: string
}

type StoredVersion = BoardVersionSummary & {
	schema: unknown
	records: TLRecord[]
	assetIds: string[]
	fingerprint: string
}

let dbPromise: Promise<IDBDatabase> | null = null
function openDb(): Promise<IDBDatabase> {
	dbPromise ??= new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 2)
		request.onupgradeneeded = () => {
			const db = request.result
			db.createObjectStore(DOCUMENTS)
			// Earlier snapshots stored their records inline and are still readable.
			if (db.objectStoreNames.contains(VERSIONS)) return
			const versions = db.createObjectStore(VERSIONS, { keyPath: 'id' })
			versions.createIndex('boardId', 'boardId')
			db.createObjectStore(ASSETS) // key: `${boardId}\u0000${assetId}`
		}
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => { dbPromise = null; reject(request.error) }
	})
	return dbPromise
}

function done(tx: IDBTransaction): Promise<void> {
	return new Promise((resolve, reject) => {
		tx.oncomplete = () => resolve()
		tx.onerror = () => reject(tx.error)
		tx.onabort = () => reject(tx.error ?? new Error('Version history write aborted'))
	})
}

function req<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
}

const assetKey = (boardId: string, assetId: string) => `${boardId}\u0000${assetId}`

async function loadAllVersions(boardId: string): Promise<StoredVersion[]> {
	const db = await openDb()
	const all = await req(db.transaction(VERSIONS).objectStore(VERSIONS).index('boardId').getAll(boardId)) as StoredVersion[]
	return all.sort((a, b) => b.createdAt - a.createdAt)
}

const summarize = ({ id, boardId, createdAt, reason, shapeCount, pageCount, name }: StoredVersion): BoardVersionSummary =>
	({ id, boardId, createdAt, reason, shapeCount, pageCount, name })

export async function listVersions(boardId: string): Promise<BoardVersionSummary[]> {
	return (await loadAllVersions(boardId)).map(summarize)
}

/** Every asset id any saved version of this board refers to. */
export async function getVersionAssetIds(boardId: string): Promise<Set<string>> {
	const ids = new Set<string>()
	for (const version of await loadAllVersions(boardId)) version.assetIds.forEach((id) => ids.add(id))
	return ids
}

// A change marker over every non-asset record, so an unchanged board doesn't pile up identical versions.
function fingerprintOf(records: TLRecord[]): string {
	let hash = 0x811c9dc5
	const text = JSON.stringify(records)
	for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
	return `${records.length}:${(hash >>> 0).toString(16)}`
}

/**
 * Save the board's current document as a version. Skips it (returns null) when nothing changed since the
 * newest version, unless `force` is set. Keeps the newest MAX_VERSIONS.
 */
export async function saveVersion(editor: Editor, boardId: string, reason: VersionReason, force = false, name?: string): Promise<BoardVersionSummary | null> {
	const snapshot = editor.store.getStoreSnapshot('document')
	const all = Object.values(snapshot.store) as TLRecord[]
	const records = all.filter((record) => record.typeName !== 'asset')
	// Only assets a shape uses: deleted photos tldraw keeps around for undo don't belong in a version.
	const used = new Set(records.map((record) => (record.typeName === 'shape' ? (record.props as { assetId?: string }).assetId : undefined)))
	const assets = all.filter((record) => record.typeName === 'asset' && used.has(record.id))
	const fingerprint = fingerprintOf([...records, ...assets])
	const db = await openDb()
	const tx = db.transaction([VERSIONS, ASSETS, DOCUMENTS], 'readwrite')
	const versionStore = tx.objectStore(VERSIONS)
	const documents = tx.objectStore(DOCUMENTS)
	const existing = await req(versionStore.index('boardId').getAll(boardId)) as StoredVersion[]
	existing.sort((a, b) => b.createdAt - a.createdAt)
	if (!force && existing[0]?.fingerprint === fingerprint) return null

	const version: StoredVersion = {
		id: crypto.randomUUID(),
		boardId,
		createdAt: Math.max(Date.now(), (existing[0]?.createdAt ?? 0) + 1),
		reason,
		name: name?.trim() || undefined,
		shapeCount: records.filter((record) => record.typeName === 'shape').length,
		pageCount: records.filter((record) => record.typeName === 'page').length,
		schema: snapshot.schema,
		records,
		assetIds: assets.map((asset) => asset.id),
		fingerprint,
	}

	const assetStore = tx.objectStore(ASSETS)

	for (const asset of assets) {
		const key = assetKey(boardId, asset.id)
		assetStore.put(asset, key)
	}
	// Listing and pruning history should never deserialize fifty whole boards.
	const { records: documentRecords, ...metadata } = version
	documents.put(documentRecords, version.id)
	versionStore.put(metadata)

	// Retention: drop the oldest versions, then shared asset records no remaining version uses.
	const dropped = existing.slice(MAX_VERSIONS - 1)
	if (dropped.length) {
		for (const old of dropped) {
			versionStore.delete(old.id)
			documents.delete(old.id)
		}
		const kept = new Set<string>(version.assetIds)
		existing.slice(0, MAX_VERSIONS - 1).forEach((v) => v.assetIds.forEach((id) => kept.add(id)))
		for (const old of dropped) for (const id of old.assetIds) if (!kept.has(id)) assetStore.delete(assetKey(boardId, id))
	}
	await done(tx)
	return summarize(version)
}

export async function compareVersion(editor: Editor, boardId: string, versionId: string) {
	const db = await openDb()
	const version = await req(db.transaction(VERSIONS).objectStore(VERSIONS).get(versionId)) as StoredVersion | undefined
	if (!version || version.boardId !== boardId) throw new Error('That version is no longer available.')
	const records = version.records ?? await req(db.transaction(DOCUMENTS).objectStore(DOCUMENTS).get(versionId)) as TLRecord[] | undefined
	if (!records) throw new Error('This version is missing its document.')
	const before = new Map(records.filter(record => record.typeName === 'shape').map(record => [record.id, JSON.stringify(record)]))
	const current = Object.values(editor.store.getStoreSnapshot('document').store).filter(record => record.typeName === 'shape')
	let added = 0
	let changed = 0
	for (const record of current) {
		const previous = before.get(record.id)
		if (!previous) added++
		else if (previous !== JSON.stringify(record)) changed++
		before.delete(record.id)
	}
	return { added, changed, removed: before.size }
}

export async function readVersionPreview(boardId: string, versionId: string): Promise<TLStoreSnapshot> {
	const db = await openDb()
	const version = await req(db.transaction(VERSIONS).objectStore(VERSIONS).get(versionId)) as StoredVersion | undefined
	if (!version || version.boardId !== boardId) throw new Error('That version is no longer available.')
	const records = version.records ?? await req(db.transaction(DOCUMENTS).objectStore(DOCUMENTS).get(versionId)) as TLRecord[] | undefined
	if (!records) throw new Error('This version is missing its document.')
	const assetStore = db.transaction(ASSETS).objectStore(ASSETS)
	const assets = await Promise.all(version.assetIds.map(id => req(assetStore.get(assetKey(boardId, id))))) as (TLRecord | undefined)[]
	const store: Record<string, TLRecord> = {}
	for (const record of [...records, ...assets]) {
		if (!record) continue
		if (record.typeName === 'shape' && (record.type === 'video' || record.type === 'image')) {
			record.props.playing = false
			if (record.type === 'video') record.props.autoplay = false
		}
		store[record.id] = record
	}
	return { store, schema: version.schema } as TLStoreSnapshot
}

/** Replace the board's document with a saved version. Saves the current state first so this can be undone. */
export async function restoreVersion(editor: Editor, boardId: string, versionId: string): Promise<void> {
	const db = await openDb()
	const version = await req(db.transaction(VERSIONS).objectStore(VERSIONS).get(versionId)) as StoredVersion | undefined
	if (!version || version.boardId !== boardId) throw new Error('That version is no longer available.')
	// Read media before the safety save can evict the oldest version.

	const records = version.records ?? await req(db.transaction(DOCUMENTS).objectStore(DOCUMENTS).get(versionId)) as TLRecord[]
	if (!records) throw new Error('This version is missing its document.')
	const assetStore = db.transaction(ASSETS).objectStore(ASSETS)
	const assets = (await Promise.all(version.assetIds.map((id) => req(assetStore.get(assetKey(boardId, id)))))) as (TLRecord | undefined)[]
	if (assets.some(asset => !asset)) throw new Error('This version is missing media records. The board was left unchanged.')
	await saveVersion(editor, boardId, 'before-restore', true)
	const store: Record<string, TLRecord> = {}
	// Keep originals reachable for subsequent restores and tldraw asset cleanup.
	for (const asset of editor.getAssets()) store[asset.id] = asset
	for (const record of records) {
		if (record.typeName === 'shape' && (record.type === 'video' || record.type === 'image')) {
			record.props.playing = false
			if (record.type === 'video') record.props.autoplay = false
		}
		store[record.id] = record
	}
	for (const asset of assets) if (asset) store[asset.id] = asset
	loadSnapshot(editor.store, { store, schema: version.schema } as Parameters<typeof loadSnapshot>[1])
	// The page you were on may not exist in the older version.
	if (!editor.getPage(editor.getCurrentPageId())) {
		const first = editor.getPages()[0]
		if (first) editor.setCurrentPage(first.id)
	}
	editor.clearHistory()
}
