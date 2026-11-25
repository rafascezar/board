import { createTLStore, loadSnapshot, type Editor, type TLAssetId, type TLStoreSnapshot } from 'tldraw'
import { createBoardMeta, type BoardMeta } from './boards'

const FORMAT = 'board-backup'
const VERSION = 1
const HEADER_SIZE = 4

type MediaEntry = { id: string; size: number; type: string }
type BackupManifest = {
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

export async function exportBoardBackup(editor: Editor, board: BoardMeta) {
	const document = editor.store.getStoreSnapshot()
	const manifest: BackupManifest = {
		format: FORMAT, version: VERSION, name: board.name,
		settings: board.settings ?? { background: '#f8fafc', gridEnabled: true, gridSize: 20 },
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

	const manifest = JSON.parse(await file.slice(HEADER_SIZE, offset).text()) as Partial<BackupManifest> | null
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
	for (const entry of media) {
		if (!entry || typeof entry.id !== 'string' || typeof entry.type !== 'string' ||
			!Number.isSafeInteger(entry.size) || entry.size <= 0 || entry.size > file.size - offset ||
			files.has(entry.id)) throw new Error('The backup contains invalid media information.')
		const record = snapshot.store[entry.id as TLAssetId]
		if (record?.typeName !== 'asset' || record.type === 'bookmark' || record.props.src !== record.id) {
			throw new Error('The backup contains an unexpected media file.')
		}
		const bytes = file.slice(offset, offset + entry.size)
		files.set(entry.id, new File([bytes], record.props.name, { type: entry.type }))
		offset += entry.size
	}
	if (offset !== file.size || Object.values(snapshot.store).some((record) =>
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
