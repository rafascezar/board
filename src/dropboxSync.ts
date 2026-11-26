import type { Editor } from 'tldraw'
import { collectBoardBackup, restoreBoardParts, type BackupManifest } from './boardBackup'
import type { BoardMeta } from './boards'

const AUTH_FLOW = 'board.dropbox.oauth'
const APP_KEY = 'board.dropbox.app-key'
const SESSION = 'board.dropbox.session'
const BLOCK_SIZE = 4 * 1024 * 1024
export type DropboxBoard = { id: string; rev: string; name: string }
type DropboxFile = { '.tag': string; name: string; rev: string; content_hash?: string }
type Session = { access_token: string; expires_at: number; accountId: string }

const redirectUri = () => location.origin + location.pathname
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')

export function dropboxAppKey() {
	return localStorage.getItem(APP_KEY) ?? ''
}

function currentSession() {
	const session = JSON.parse(sessionStorage.getItem(SESSION) ?? 'null') as Session | null
	return session && session.expires_at > Date.now() ? session : null
}

export const isDropboxConnected = () => !!currentSession()

export function disconnectDropbox() {
	sessionStorage.removeItem(SESSION)
}

export async function connectDropbox(key: string) {
	const verifier = hex(crypto.getRandomValues(new Uint8Array(32)).buffer)
	const state = crypto.randomUUID()
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
	const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
	localStorage.setItem(APP_KEY, key)
	sessionStorage.setItem(AUTH_FLOW, JSON.stringify({ verifier, state, key }))
	const params = new URLSearchParams({
		client_id: key, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256',
		state, redirect_uri: redirectUri(), scope: 'files.metadata.read files.content.read files.content.write',
	})
	location.assign('https://www.dropbox.com/oauth2/authorize?' + params)
}

export async function finishDropboxConnection() {
	const stored = sessionStorage.getItem(AUTH_FLOW)
	const callback = new URL(location.href)
	if (!stored || (!callback.searchParams.has('code') && !callback.searchParams.has('error'))) return false
	const { verifier, state, key } = JSON.parse(stored) as { verifier: string; state: string; key: string }
	const code = callback.searchParams.get('code')
	const returnedState = callback.searchParams.get('state')
	for (const param of ['code', 'state', 'error', 'error_description']) callback.searchParams.delete(param)
	history.replaceState(null, '', callback)
	sessionStorage.removeItem(AUTH_FLOW)
	if (!code || returnedState !== state) throw new Error('Dropbox authorization was cancelled or could not be verified.')
	const response = await fetch('https://api.dropboxapi.com/oauth2/token', {
		method: 'POST',
		body: new URLSearchParams({ code, client_id: key, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirectUri() }),
	})
	if (!response.ok) throw new Error('Dropbox authorization expired. Connect again.')
	const { access_token, expires_in, account_id } = await response.json()
	if (typeof access_token !== 'string' || typeof account_id !== 'string' || !Number.isFinite(expires_in)) throw new Error('Dropbox returned an invalid session.')
	sessionStorage.setItem(SESSION, JSON.stringify({ access_token, accountId: account_id, expires_at: Date.now() + expires_in * 1000 }))
	return true
}

async function request(route: string, args: object, body?: Blob) {
	const token = currentSession()?.access_token
	if (!token) throw new Error('Connect Dropbox to continue.')
	const content = route === 'download' || route === 'upload'
	const headers = new Headers({ Authorization: 'Bearer ' + token })
	if (content) headers.set('Dropbox-API-Arg', JSON.stringify(args))
	if (body || !content) headers.set('Content-Type', body ? 'application/octet-stream' : 'application/json')
	const host = content ? 'content.dropboxapi.com' : 'api.dropboxapi.com'
	return await fetch(`https://${host}/2/files/${route}`, {
		method: 'POST', headers, body: body ?? (content ? undefined : JSON.stringify(args)),
	})
}

async function requireSuccess(response: Response) {
	if (response.ok) return response
	if (response.status === 401) {
		disconnectDropbox()
		throw new Error('Dropbox session expired. Connect again.')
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

export async function listDropboxBoards(): Promise<DropboxBoard[]> {
	let page: { entries: DropboxFile[]; cursor: string; has_more: boolean } = await (await requireSuccess(await request('list_folder', { path: '' }))).json()
	const files = [...page.entries]
	while (page.has_more) {
		page = await (await requireSuccess(await request('list_folder/continue', { cursor: page.cursor }))).json()
		files.push(...page.entries)
	}
	const boards: DropboxBoard[] = []
	for (const file of files) {
		const id = file.name.replace(/\.board\.json$/, '')
		if (file['.tag'] !== 'file' || id === file.name || !validId.test(id)) continue
		const response = await requireSuccess(await request('download', { path: documentPath(id) }))
		const { manifest } = await response.json() as { manifest?: BackupManifest }
		const revision = JSON.parse(response.headers.get('Dropbox-API-Result') ?? 'null') as DropboxFile | null
		if (manifest?.format === 'board-backup' && revision?.rev) boards.push({ id, rev: revision.rev, name: manifest.name })
	}
	return boards
}

export async function pushDropboxBoard(editor: Editor, board: BoardMeta): Promise<NonNullable<BoardMeta['dropbox']>> {
	const accountId = currentSession()?.accountId
	if (!accountId) throw new Error('Connect Dropbox to continue.')
	if (board.dropbox && board.dropbox.accountId !== accountId) throw new Error('Connect the Dropbox account linked to this board.')
	const id = board.dropbox?.id ?? crypto.randomUUID()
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

export async function pullDropboxBoard(remote: DropboxBoard): Promise<BoardMeta> {
	const accountId = currentSession()?.accountId
	if (!accountId) throw new Error('Connect Dropbox to continue.')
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
	return { ...local, dropbox: { id: remote.id, rev: revision.rev, accountId } }
}
