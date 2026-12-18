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
	/** What changed since the previous version, e.g. "Added 12 images". Missing on older versions. */
	summary?: string
	/** Additional context such as the destination frame or a range of renamed items. */
	detail?: string
	/** An image asset that represents this change, for the history thumbnail. */
	thumbAssetId?: string
}

type AnyShape = Extract<TLRecord, { typeName: 'shape' }>
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
const shapeName = (shape: AnyShape) => {
	const name = (shape.meta as { boardName?: unknown } | undefined)?.boardName
	return typeof name === 'string' && name.trim() ? name.trim() : ''
}
const nounFor = (shapes: AnyShape[]) => {
	const types = new Set(shapes.map((shape) => shape.type))
	if (types.size !== 1) return ['item', 'items']
	const type = [...types][0]
	if (type === 'image') return ['image', 'images']
	if (type === 'video') return ['video', 'videos']
	if (type === 'note') return ['note', 'notes']
	if (type === 'board-link') return ['link', 'links']
	if (type === 'frame') return ['frame', 'frames']
	return ['item', 'items']
}
const largestImage = (shapes: AnyShape[]) => shapes
	.filter((shape) => shape.type === 'image' && (shape.props as { assetId?: unknown }).assetId)
	.sort((a, b) => {
		const area = (s: AnyShape) => { const p = s.props as { w?: number; h?: number }; return (p.w ?? 0) * (p.h ?? 0) }
		return area(b) - area(a)
	})[0]
const assetOf = (shape: AnyShape | undefined) => shape ? (shape.props as { assetId?: string }).assetId : undefined

/** A one-line description of what changed between two saved documents. */
function describeChange(previous: TLRecord[] | undefined, records: TLRecord[]): Pick<BoardVersionSummary, 'summary' | 'detail' | 'thumbAssetId'> {
	const shapes = records.filter((record): record is AnyShape => record.typeName === 'shape' && record.type !== 'group')
	const total = plural(shapes.length, 'item')
	const fallbackThumb = assetOf(largestImage(shapes))
	if (!previous) return { detail: total, thumbAssetId: fallbackThumb }
	const before = new Map(previous.filter((record): record is AnyShape => record.typeName === 'shape' && record.type !== 'group').map((shape) => [shape.id, shape]))
	const added: AnyShape[] = []
	const moved: AnyShape[] = []
	const renamed: AnyShape[] = []
	const edited: AnyShape[] = []
	const strip = (shape: AnyShape, keepName: boolean) => {
		const { x: _x, y: _y, rotation: _r, parentId: _p, index: _i, meta, ...rest } = shape
		return JSON.stringify(keepName ? { ...rest, meta } : { ...rest, meta: { ...meta, boardName: undefined } })
	}
	for (const shape of shapes) {
		const old = before.get(shape.id)
		before.delete(shape.id)
		if (!old) { added.push(shape); continue }
		if (JSON.stringify(old) === JSON.stringify(shape)) continue
		if (strip(old, true) === strip(shape, true)) { moved.push(shape); continue }
		if (shapeName(old) !== shapeName(shape) && strip(old, false) === strip(shape, false)) { renamed.push(shape); continue }
		edited.push(shape)
	}
	const removed = before.size
	const thumbAssetId = assetOf(largestImage(added)) ?? assetOf(largestImage([...renamed, ...edited, ...moved])) ?? fallbackThumb
	const byId = new Map(shapes.map((shape) => [shape.id, shape]))
	const frameName = (id: string) => {
		const frame = byId.get(id as AnyShape['id'])
		return frame?.type === 'frame' ? String((frame.props as { name?: string }).name || 'a frame') : ''
	}
	const commonFrame = (list: AnyShape[]) => {
		const parents = new Set(list.map((shape) => shape.parentId))
		return parents.size === 1 ? frameName([...parents][0]) : ''
	}

	// A new frame can incorporate both newly added and existing items.
	const newFrame = added.find((shape) => shape.type === 'frame')
	if (newFrame) {
		const inside = shapes.filter((shape) => shape.parentId === newFrame.id).length
		if (inside) return { summary: `Framed ${plural(inside, 'item')} as ${frameName(newFrame.id)}`, detail: total, thumbAssetId }
	}
	const only = (list: AnyShape[]) => list.length > 0 && list.length === added.length + moved.length + renamed.length + edited.length && !removed
	if (only(renamed)) {
		const names = renamed.map(shapeName).filter(Boolean)
		const detail = names.length > 1 ? `${names[0]} – ${names[names.length - 1]}` : names[0] || 'Names cleared'
		return { summary: `Named ${plural(renamed.length, 'item')}`, detail, thumbAssetId }
	}
	if (only(added)) {
		const [one, many] = nounFor(added)
		const frame = commonFrame(added)
		return { summary: `Added ${plural(added.length, one, many)}`, detail: frame ? `into ${frame}` : total, thumbAssetId }
	}
	if (only(moved)) {
		const frame = commonFrame(moved)
		return { summary: frame ? `Arranged ${frame}` : `Moved ${plural(moved.length, 'item')}`, detail: frame ? plural(moved.length, 'item') : total, thumbAssetId }
	}
	if (removed && !added.length && !moved.length && !renamed.length && !edited.length) {
		return { summary: `Removed ${plural(removed, 'item')}`, detail: total, thumbAssetId }
	}
	const changed = moved.length + renamed.length + edited.length
	const parts = [
		added.length ? `added ${added.length}` : '',
		removed ? `removed ${removed}` : '',
		changed ? `changed ${changed}` : '',
	].filter(Boolean)
	if (parts.length) {
		const text = parts.join(', ')
		return { summary: text[0].toUpperCase() + text.slice(1), detail: total, thumbAssetId }
	}
	const pagesBefore = new Set(previous.filter((record) => record.typeName === 'page').map((record) => record.id))
	const newPage = records.find((record) => record.typeName === 'page' && !pagesBefore.has(record.id))
	if (newPage) return { summary: `Added page ${(newPage as { name?: string }).name ?? ''}`.trim(), detail: total, thumbAssetId }
	return { summary: 'Edited the board', detail: total, thumbAssetId }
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

const summarize = ({ id, boardId, createdAt, reason, shapeCount, pageCount, name, summary, detail, thumbAssetId }: StoredVersion): BoardVersionSummary =>
	({ id, boardId, createdAt, reason, shapeCount, pageCount, name, summary, detail, thumbAssetId })

export async function listVersions(boardId: string): Promise<BoardVersionSummary[]> {
	return (await loadAllVersions(boardId)).map(summarize)
}

/** Item count of each board's newest saved version, for Home cards of boards not opened recently. */
export async function latestVersionShapeCounts(boardIds: string[]): Promise<Record<string, number>> {
	const counts: Record<string, number> = {}
	await Promise.all(boardIds.map(async (boardId) => {
		const latest = (await loadAllVersions(boardId).catch(() => []))[0]
		if (latest) counts[boardId] = latest.shapeCount
	}))
	return counts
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
	// The previous document, to describe what changed ("Added 12 images", "Named 8 items").
	let previous: TLRecord[] | undefined
	if (existing[0]) {
		try {
			previous = existing[0].records ?? await req(documents.get(existing[0].id)) as TLRecord[] | undefined
		} catch { previous = undefined }
	}
	const change = reason === 'before-restore'
		? { summary: 'Before a restore', detail: `${records.filter((r) => r.typeName === 'shape' && r.type !== 'group').length} items`, thumbAssetId: describeChange(undefined, records).thumbAssetId }
		: describeChange(previous, records)

	const version: StoredVersion = {
		...change,
		id: crypto.randomUUID(),
		boardId,
		createdAt: Math.max(Date.now(), (existing[0]?.createdAt ?? 0) + 1),
		reason,
		name: name?.trim() || undefined,
		shapeCount: records.filter((record) => record.typeName === 'shape' && record.type !== 'group').length,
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

export interface CloudVersionPayload {
	summary: {
		id: string
		name: string
		createdAt: number
		shapeCount: number
		pageCount: number
		summary?: string
		detail?: string
		thumbAssetId?: string
	}
	schema: unknown
	records: TLRecord[]
	assetRecords: TLRecord[]
	assetIds: string[]
	hashes: string[]
}

export async function exportVersionForCloud(
	boardId: string,
	versionId: string,
	assetHashes: Record<string, { hash: string }>,
): Promise<CloudVersionPayload | null> {
	const db = await openDb()
	const version = await req(db.transaction(VERSIONS).objectStore(VERSIONS).get(versionId)) as StoredVersion | undefined
	if (!version || version.boardId !== boardId) return null
	const records = version.records ?? await req(db.transaction(DOCUMENTS).objectStore(DOCUMENTS).get(versionId)) as TLRecord[] | undefined
	if (!records) return null
	const assetStore = db.transaction(ASSETS).objectStore(ASSETS)
	const assetRecords = (await Promise.all(version.assetIds.map((id) => req(assetStore.get(assetKey(boardId, id))))))
		.filter((r): r is TLRecord => Boolean(r))
	const hashes = version.assetIds
		.map((id) => assetHashes[id]?.hash)
		.filter((h): h is string => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h))

	return {
		summary: {
			id: version.id,
			name: version.name || 'Named version',
			createdAt: version.createdAt,
			shapeCount: version.shapeCount,
			pageCount: version.pageCount,
			summary: version.summary,
			detail: version.detail,
			thumbAssetId: version.thumbAssetId,
		},
		schema: version.schema,
		records,
		assetRecords,
		assetIds: version.assetIds,
		hashes,
	}
}

export async function importCloudVersionLocally(
	boardId: string,
	payload: CloudVersionPayload,
): Promise<boolean> {
	const db = await openDb()
	const existing = await req(db.transaction(VERSIONS).objectStore(VERSIONS).get(payload.summary.id)) as StoredVersion | undefined
	if (existing && existing.boardId === boardId) return false

	const tx = db.transaction([VERSIONS, ASSETS, DOCUMENTS], 'readwrite')
	const versionStore = tx.objectStore(VERSIONS)
	const documents = tx.objectStore(DOCUMENTS)
	const assetStore = tx.objectStore(ASSETS)

	for (const asset of payload.assetRecords ?? []) {
		assetStore.put(asset, assetKey(boardId, asset.id))
	}
	documents.put(payload.records, payload.summary.id)
	versionStore.put({
		id: payload.summary.id,
		boardId,
		createdAt: payload.summary.createdAt,
		reason: 'manual' as VersionReason,
		name: payload.summary.name,
		shapeCount: payload.summary.shapeCount,
		pageCount: payload.summary.pageCount,
		summary: payload.summary.summary,
		detail: payload.summary.detail,
		thumbAssetId: payload.summary.thumbAssetId,
		schema: payload.schema,
		assetIds: payload.assetIds ?? [],
		fingerprint: fingerprintOf([...payload.records, ...(payload.assetRecords ?? [])]),
	})
	await done(tx)
	return true
}
