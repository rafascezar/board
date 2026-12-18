import { createTLStore, loadSnapshot, type Editor, type TLAssetId, type TLRecord, type TLStoreSnapshot } from 'tldraw'
import { createBoardMeta, type BoardMeta } from './boards'

const FORMAT = 'board-backup'
const VERSION = 1
const HEADER_SIZE = 4
const NO_LOCAL_DOCUMENT = 'No local document database.'

type MediaEntry = { id: string; size: number; type: string }
export type BackupManifest = {
	format: typeof FORMAT
	version: typeof VERSION
	name: string
	settings: NonNullable<BoardMeta['settings']>
	document: TLStoreSnapshot
	media: MediaEntry[]
}

// Matches tldraw 5.6.2's local-store layout. Restore writes the document and
// media in one transaction before the new board becomes visible in Home.
function openBoardDatabase(key: string, create = false): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open('TLDRAW_DOCUMENT_v2' + key, 4)
		request.onupgradeneeded = (event) => {
			if (!create || event.oldVersion !== 0) {
				if (!create && event.oldVersion === 0) reject(new Error(NO_LOCAL_DOCUMENT))
				request.transaction?.abort()
				return
			}
			for (const name of ['records', 'schema', 'session_state', 'assets']) {
				request.result.createObjectStore(name)
			}
		}
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
}

function readLocalMedia(db: IDBDatabase, id: string): Promise<Blob | undefined> {
	return new Promise((resolve, reject) => {
		const request = db.transaction('assets').objectStore('assets').get(id)
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
}

export async function listLocalMediaIds(persistenceKey: string): Promise<Set<string>> {
	let db: IDBDatabase
	try {
		db = await openBoardDatabase(persistenceKey)
	} catch {
		return new Set()
	}
	try {
		return await new Promise<Set<string>>((resolve, reject) => {
			const request = db.transaction('assets').objectStore('assets').getAllKeys()
			request.onsuccess = () => resolve(new Set((request.result as unknown[]).map(String)))
			request.onerror = () => reject(request.error)
		})
	} finally {
		db.close()
	}
}

export async function listEmptyLocalMediaIds(persistenceKey: string): Promise<string[]> {
	let db: IDBDatabase
	try {
		db = await openBoardDatabase(persistenceKey)
	} catch {
		return []
	}
	try {
		return await new Promise<string[]>((resolve, reject) => {
			const empty: string[] = []
			const request = db.transaction('assets').objectStore('assets').openCursor()
			request.onsuccess = () => {
				const cursor = request.result
				if (!cursor) { resolve(empty); return }
				const value = cursor.value
				if (!(value instanceof Blob) || value.size === 0) {
					empty.push(String(cursor.key))
				}
				cursor.continue()
			}
			request.onerror = () => reject(request.error)
		})
	} finally {
		db.close()
	}
}

export async function writeLocalMediaFiles(persistenceKey: string, files: Map<string, File>): Promise<void> {
	if (files.size === 0) return
	const db = await openBoardDatabase(persistenceKey, true)
	try {
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction('assets', 'readwrite')
			tx.oncomplete = () => resolve()
			tx.onabort = () => reject(tx.error ?? new Error('Saving synced media failed.'))
			const store = tx.objectStore('assets')
			for (const [id, file] of files) store.put(file, id)
		})
	} finally {
		db.close()
	}
}

function readStoredDocument(db: IDBDatabase): Promise<TLStoreSnapshot> {
	return new Promise((resolve, reject) => {
		const tx = db.transaction(['records', 'schema'])
		const records = tx.objectStore('records').getAll()
		const schema = tx.objectStore('schema').get('schema')
		tx.onabort = () => reject(tx.error)
		tx.oncomplete = () => {
			const store = createTLStore()
			try {
				loadSnapshot(store, {
					schema: schema.result ?? store.schema.serialize(),
					store: Object.fromEntries((records.result as TLRecord[]).map((record) => [record.id, record])),
				})
				resolve(store.getStoreSnapshot())
			} catch (error) { reject(error) }
		}
	})
}

function emptyDocument() {
	const store = createTLStore()
	loadSnapshot(store, store.getStoreSnapshot())
	return store.getStoreSnapshot()
}

export async function collectBoardBackup(editor: Editor | null, board: BoardMeta) {
	let document: TLStoreSnapshot
	if (editor) document = editor.store.getStoreSnapshot()
	else {
		let db: IDBDatabase | undefined
		try {
			db = await openBoardDatabase(board.persistenceKey)
			document = await readStoredDocument(db)
		} catch (error) {
			if (!(error instanceof Error) || error.message !== NO_LOCAL_DOCUMENT) throw error
			document = emptyDocument()
		} finally {
			db?.close()
		}
	}
	const manifest: BackupManifest = {
		format: FORMAT, version: VERSION, name: board.name,
		settings: board.settings ?? { background: '#f8fafc', gridEnabled: false, gridSize: 20 },
		document, media: [],
	}
	const parts: Blob[] = []
	let db: IDBDatabase | undefined
	try {
		for (const record of Object.values(document.store)) {
			if (record.typeName !== 'asset' || record.type === 'bookmark') continue
			const { src, name } = record.props
			let blob: Blob | undefined
			if (src?.startsWith('asset:')) {
				db ??= await openBoardDatabase(board.persistenceKey)
				blob = await readLocalMedia(db, record.id)
			} else if (src?.startsWith('data:')) {
				blob = await (await fetch(src)).blob()
			}
			if (!blob?.size) throw new Error(`Couldn't include “${name}” in the backup. Check that the original media is available.`)
			document.store[record.id] = { ...record, props: { ...record.props, src: record.id } }
			manifest.media.push({ id: record.id, size: blob.size, type: blob.type })
			parts.push(blob)
		}
	} finally {
		db?.close()
	}

	return { manifest, parts }
}

export async function exportBoardBackup(editor: Editor | null, board: BoardMeta) {
	const { manifest, parts } = await collectBoardBackup(editor, board)
	const metadata = new Blob([JSON.stringify(manifest)])
	if (metadata.size > 0xffffffff) throw new Error('The board document is too large to back up.')
	const header = new DataView(new ArrayBuffer(HEADER_SIZE))
	header.setUint32(0, metadata.size)
	return new Blob([header.buffer, metadata, ...parts], { type: 'application/octet-stream' })
}

export async function restoreBoardBackup(file: File): Promise<BoardMeta> {
	if (file.size < HEADER_SIZE) throw new Error('This is not a Board backup.')
	const header = new DataView(await file.slice(0, HEADER_SIZE).arrayBuffer())
	let offset = HEADER_SIZE + header.getUint32(0)
	if (offset > file.size) throw new Error('The backup file is incomplete.')

	const manifest: unknown = JSON.parse(await file.slice(HEADER_SIZE, offset).text())
	const board = await restoreBoardParts(manifest, async (entry) => {
		const bytes = file.slice(offset, offset + entry.size)
		offset += entry.size
		return bytes
	}, () => offset === file.size)
	return board
}

export async function restoreBoardParts(
	value: unknown,
	readPart: (entry: MediaEntry, index: number) => Promise<Blob>,
	isComplete = () => true,
	options?: { allowLazySizes?: boolean },
): Promise<BoardMeta> {
	const manifest = value as Partial<BackupManifest> | null
	if (manifest?.format !== FORMAT || manifest.version !== VERSION) {
		throw new Error('This Board backup format is unsupported.')
	}
	const { name, settings, document, media } = manifest
	if (typeof name !== 'string' || !name.trim() || !settings ||
		typeof settings.background !== 'string' || typeof settings.gridEnabled !== 'boolean' ||
		!Number.isFinite(settings.gridSize) || settings.gridSize <= 0 ||
		!document?.schema || !document.store || !Array.isArray(media)) {
		throw new Error('The backup is missing board information.')
	}

	const store = createTLStore()
	loadSnapshot(store, document)
	const snapshot = store.getStoreSnapshot()
	const files = new Map<string, File>()
	for (const [index, entry] of media.entries()) {
		if (!entry || typeof entry.id !== 'string' || typeof entry.type !== 'string' ||
			!Number.isSafeInteger(entry.size) || entry.size <= 0 ||
			files.has(entry.id)) throw new Error('The backup contains invalid media information.')
		const record = snapshot.store[entry.id as TLAssetId]
		if (record?.typeName !== 'asset' || record.type === 'bookmark' || record.props.src !== record.id) {
			throw new Error('The backup contains an unexpected media file.')
		}
		const bytes = await readPart(entry, index)
		if (!options?.allowLazySizes && bytes.size !== entry.size) throw new Error('The backup media is incomplete.')
		const mime = options?.allowLazySizes && bytes.type ? bytes.type : entry.type
		files.set(entry.id, new File([bytes], record.props.name, { type: mime }))
	}
	if (!isComplete() || Object.values(snapshot.store).some((record) =>
		record.typeName === 'asset' && record.type !== 'bookmark' && !files.has(record.id)
	)) throw new Error('The backup media is incomplete.')

	const board = { ...createBoardMeta(name), settings }
	const db = await openBoardDatabase(board.persistenceKey, true)
	try {
		await new Promise<void>((resolve, reject) => {
			const transaction = db.transaction(['records', 'schema', 'assets'], 'readwrite')
			transaction.oncomplete = () => resolve()
			transaction.onabort = () => reject(transaction.error ?? new Error('Saving the restored board failed.'))
			for (const record of Object.values(snapshot.store)) transaction.objectStore('records').put(record, record.id)
			transaction.objectStore('schema').put(snapshot.schema, 'schema')
			for (const [id, blob] of files) transaction.objectStore('assets').put(blob, id)
		})
	} finally {
		db.close()
	}
	return board
}
