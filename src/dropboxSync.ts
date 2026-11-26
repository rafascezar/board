import type { Editor } from 'tldraw'
import { collectBoardBackup, restoreBoardParts, type BackupManifest } from './boardBackup'
import type { BoardMeta } from './boards'

const BLOCK_SIZE = 4 * 1024 * 1024
export type DropboxBoard = { id: string; rev: string; name: string }
type DropboxFile = { '.tag': string; name: string; rev: string; content_hash?: string }

const base = '/api/dropbox/'
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
export const dropboxAppKey = () => localStorage.getItem('board.dropbox.app-key') ?? ''

export async function getDropboxConnection(): Promise<{ accountId: string | null; appKey: string | null }> {
	const response = await fetch(base + 'status')
	if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) {
		throw new Error('Dropbox account storage is unavailable.')
	}
	const connection = await response.json()
	if (connection.accountId) localStorage.removeItem('board.dropbox.app-key')
	sessionStorage.removeItem('board.dropbox.session')
	sessionStorage.removeItem('board.dropbox.oauth')
	return connection
}

async function oauth(endpoint: string, params: object) {
	const response = await fetch(base + endpoint, {
		method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params),
	})
	const data = await response.json()
	if (!response.ok) throw new Error(data.error ?? 'Dropbox authorization failed.')
	return data
}

export async function connectDropbox(key: string) {
	localStorage.setItem('board.dropbox.app-key', key)
	const { authorize } = await oauth('connect', { key })
	location.assign(authorize)
}

export async function finishDropboxConnection() {
	const callback = new URL(location.href)
	const code = callback.searchParams.get('code')
	if (!code && !callback.searchParams.has('error')) return
	const state = callback.searchParams.get('state')
	for (const param of ['code', 'state', 'error', 'error_description']) callback.searchParams.delete(param)
	history.replaceState(null, '', callback)
	if (!code || !state) throw new Error('Dropbox authorization was cancelled.')
	await oauth('finish', { code, state })
}

let initialization: ReturnType<typeof getDropboxConnection> | undefined

export function initializeDropbox() {
	initialization ??= finishDropboxConnection().then(getDropboxConnection)
	return initialization
}

async function request(route: string, args: object, body?: Blob) {
	return await fetch(base + 'files/' + route, {
		method: 'POST', headers: { 'Board-Dropbox-Args': JSON.stringify(args) }, body,
	})
}

async function requireSuccess(response: Response) {
	if (response.ok) return response
	if (response.status === 401) {
		throw new Error('Dropbox session expired. Reconnect Dropbox.')
	}
	if (response.status === 400 || response.status === 502) {
		const data = await response.json().catch(() => null)
		throw new Error(typeof data?.error === 'string' ? data.error : 'Board could not sync with Dropbox.')
	}
	if (response.status === 429) throw new Error('Dropbox is busy. Try again shortly.')
	if (response.status === 507) throw new Error('Dropbox storage is full.')
	throw new Error(`Dropbox request failed (HTTP ${response.status}).`)
}

const documentPath = (id: string) => '/' + id + '.board.json'
const mediaPath = (hash: string) => '/' + hash + '.media'
const validId = /^[a-f0-9-]{36}$/
const validHash = /^[a-f0-9]{64}$/

async function contentHash(blob: Blob) {
	const hashes = new Uint8Array(Math.ceil(blob.size / BLOCK_SIZE) * 32)
	for (let offset = 0; offset < blob.size; offset += BLOCK_SIZE) {
		const bytes = await blob.slice(offset, offset + BLOCK_SIZE).arrayBuffer()
		hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), offset / BLOCK_SIZE * 32)
	}
	return hex(await crypto.subtle.digest('SHA-256', hashes))
}

export async function listDropboxBoards(): Promise<{ boards: DropboxBoard[]; failures: string[] }> {
	let page: { entries: DropboxFile[]; cursor: string; has_more: boolean } = await (await requireSuccess(await request('list_folder', { path: '' }))).json()
	const files = [...page.entries]
	while (page.has_more) {
		page = await (await requireSuccess(await request('list_folder/continue', { cursor: page.cursor }))).json()
		files.push(...page.entries)
	}
	const boards: DropboxBoard[] = []
	const failures: string[] = []
	for (const file of files) {
		const id = file.name.replace(/\.board\.json$/, '')
		if (file['.tag'] !== 'file' || id === file.name || !validId.test(id)) continue
		try {
			const response = await requireSuccess(await request('download', { path: documentPath(id) }))
			const { manifest } = await response.json() as { manifest?: BackupManifest }
			const revision = JSON.parse(response.headers.get('Dropbox-API-Result') ?? 'null') as DropboxFile | null
			if (manifest?.format === 'board-backup' && revision?.rev) boards.push({ id, rev: revision.rev, name: manifest.name })
			else failures.push('A Dropbox board file has invalid metadata.')
		} catch (error) {
			failures.push(error instanceof Error ? error.message : 'Could not read a Dropbox board.')
		}
	}
	return { boards, failures }
}

export async function pushDropboxBoard(editor: Editor | null, board: BoardMeta, accountId: string): Promise<NonNullable<BoardMeta['dropbox']>> {
	if (board.dropbox && board.dropbox.accountId !== accountId) throw new Error('Connect the Dropbox account linked to this board.')
	const id = board.dropbox?.id ?? (validId.test(board.id) ? board.id : crypto.randomUUID())
	const { manifest, parts } = await collectBoardBackup(editor, board)
	const hashes: string[] = []
	for (const part of parts) {
		const hash = await contentHash(part)
		const path = mediaPath(hash)
		const existing = await request('get_metadata', { path })
		if (existing.ok) {
			const file = await existing.json() as DropboxFile
			if (file.content_hash !== hash) throw new Error('Dropbox media was altered. Your local board is intact.')
		} else {
			if (existing.status !== 409) await requireSuccess(existing)
			const uploaded = await request('upload', { path, mode: 'add', autorename: false, strict_conflict: true }, part)
			if (uploaded.status === 409) {
				const file = await (await requireSuccess(await request('get_metadata', { path }))).json() as DropboxFile
				if (file.content_hash !== hash) throw new Error('Dropbox media was altered. Your local board is intact.')
			} else await requireSuccess(uploaded)
		}
		hashes.push(hash)
	}
	const body = new Blob([JSON.stringify({ manifest, hashes })])
	const mode = board.dropbox ? { '.tag': 'update', update: board.dropbox.rev } : 'add'
	const response = await request('upload', { path: documentPath(id), mode, autorename: false, strict_conflict: true }, body)
	if (response.status === 409) throw new Error('A newer revision exists in Dropbox. Your edits stayed local. Open the Dropbox revision from Home.')
	const file = await (await requireSuccess(response)).json() as DropboxFile
	return { id, rev: file.rev, accountId }
}

export async function pullDropboxBoard(remote: DropboxBoard, accountId: string): Promise<BoardMeta> {
	const response = await requireSuccess(await request('download', { path: documentPath(remote.id) }))
	const revision = JSON.parse(response.headers.get('Dropbox-API-Result') ?? 'null') as DropboxFile | null
	const { manifest, hashes } = await response.json() as { manifest?: BackupManifest; hashes?: string[] }
	if (!revision?.rev || !Array.isArray(hashes) || hashes.length !== manifest?.media?.length ||
		!hashes.every((hash) => typeof hash === 'string' && validHash.test(hash))) {
		throw new Error('This Dropbox board has incomplete media information.')
	}
	const local = await restoreBoardParts(manifest, async (entry, index) => {
		const hash = hashes[index]
		const file = await requireSuccess(await request('download', { path: mediaPath(hash) }))
		const media = await file.blob()
		if (media.size !== entry.size || await contentHash(media) !== hash) throw new Error('Dropbox media could not be verified.')
		return media
	})
	return { ...local, dropboxDirty: null, dropbox: { id: remote.id, rev: revision.rev, accountId } }
}
