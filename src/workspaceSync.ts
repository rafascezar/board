import type { Editor } from 'tldraw'
import { collectBoardBackup, restoreBoardParts, type BackupManifest } from './boardBackup'
import type { BoardMeta } from './boards'

const base = '/api/workspace/'
const boardPath = (id: string) => base + 'boards/' + id
const mediaPath = (hash: string) => base + 'media/' + hash
const validHash = /^[a-f0-9]{64}$/
const blockSize = 4 * 1024 * 1024
const confirmedMedia = new Map<string, Promise<void>>()
const mediaConcurrency = 3
export type CloudBoard = { id: string; rev: string; name: string }

export class CloudRevisionConflict extends Error {}

async function requireSuccess(response: Response) {
	if (response.ok) return response
	const data = await response.json().catch(() => null)
	throw new Error(typeof data?.error === 'string' ? data.error : `Board cloud sync failed (HTTP ${response.status}).`)
}

export async function getCloudLicense(): Promise<string | null> {
	const response = await requireSuccess(await fetch(base + 'license'))
	return (await response.json()).license
}

export async function saveCloudLicense(license: string): Promise<string> {
	const response = await requireSuccess(await fetch(base + 'license', {
		method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ license }),
	}))
	return (await response.json()).license
}

async function contentHash(blob: Blob) {
	const hashes = new Uint8Array(Math.ceil(blob.size / blockSize) * 32)
	for (let offset = 0; offset < blob.size; offset += blockSize) {
		const bytes = await blob.slice(offset, offset + blockSize).arrayBuffer()
		hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), offset / blockSize * 32)
	}
	const digest = await crypto.subtle.digest('SHA-256', hashes)
	return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function listCloudBoards(): Promise<CloudBoard[]> {
	const response = await requireSuccess(await fetch(base + 'boards'))
	return (await response.json()).boards
}

function ensureCloudMedia(hash: string, part: Blob) {
	const known = confirmedMedia.get(hash)
	if (known) return known
	const pending = (async () => {
		const existing = await fetch(mediaPath(hash), { method: 'HEAD' })
		if (existing.status === 404) {
			await requireSuccess(await fetch(mediaPath(hash), { method: 'PUT', body: part }))
		} else await requireSuccess(existing)
	})().catch((error: unknown) => {
		confirmedMedia.delete(hash)
		throw error
	})
	confirmedMedia.set(hash, pending)
	return pending
}

export async function pushCloudBoard(
	editor: Editor | null,
	board: BoardMeta,
	onMediaProgress?: (completed: number, total: number) => void,
): Promise<CloudBoard & { localRev?: string }> {
	const id = board.cloud?.id ?? board.cloudId ?? board.id
	const { manifest, parts } = await collectBoardBackup(editor, board)
	const hashes: string[] = new Array(parts.length)
	let completed = 0
	let next = 0
	let failure: unknown
	onMediaProgress?.(0, parts.length)
	const transfer = async () => {
		while (next < parts.length && !failure) {
			const index = next++
			try {
				const part = parts[index]
				const hash = await contentHash(part)
				await ensureCloudMedia(hash, part)
				hashes[index] = hash
				onMediaProgress?.(++completed, parts.length)
			} catch (error) {
				failure = error ?? new Error('Media sync failed.')
			}
		}
	}
	await Promise.all(Array.from({ length: Math.min(mediaConcurrency, parts.length) }, transfer))
	if (failure) throw failure
	const response = await fetch(boardPath(id), {
		method: 'PUT', headers: board.cloud ? { 'Board-Base-Revision': board.cloud.rev } : undefined,
		body: JSON.stringify({ manifest, hashes }),
	})
	if (response.status === 409) throw new CloudRevisionConflict('A newer cloud revision exists. Your edits are still local.')
	await requireSuccess(response)
	const { rev, localRev, name } = await response.json()
	return { id, rev, localRev, name: name ?? board.name }
}

export async function pullCloudBoard(remote: CloudBoard): Promise<BoardMeta> {
	const response = await requireSuccess(await fetch(boardPath(remote.id)))
	const rev = response.headers.get('Board-Revision') ||
		response.headers.get('ETag')?.replace(/^(?:W\/)?"/, '').replace(/"$/, '')
	const { manifest, hashes } = await response.json() as { manifest?: BackupManifest; hashes?: string[] }
	if (!rev || !Array.isArray(hashes) || hashes.length !== manifest?.media?.length ||
		!hashes.every(hash => typeof hash === 'string' && validHash.test(hash))) {
		throw new Error('This cloud board has incomplete media information.')
	}
	const local = await restoreBoardParts(manifest, async (entry, index) => {
		const file = await requireSuccess(await fetch(mediaPath(hashes[index])))
		const media = await file.blob()
		if (media.size !== entry.size || await contentHash(media) !== hashes[index]) throw new Error('Cloud media could not be verified.')
		return media
	})
	return { ...local, cloudDirty: null, cloud: { id: remote.id, rev } }
}
