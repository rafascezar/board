import type { Editor } from 'tldraw'
import { collectBoardBackup, listLocalMediaIds, restoreBoardParts, writeLocalMediaFiles, type BackupManifest } from './boardBackup'
import type { BoardMeta } from './boards'

export const DEFAULT_CLOUD_ENDPOINT = 'https://board.orafacezar.workers.dev'

const ENDPOINT_STORAGE_KEY = 'board.cloud-endpoint.v1'
const DEV_TOKEN_STORAGE_KEY = 'board.cloud-dev-token.v1'
const validHash = /^[a-f0-9]{64}$/
const blockSize = 4 * 1024 * 1024
const confirmedMedia = new Map<string, Promise<void>>()
const mediaConcurrency = 3

export type CloudBoard = { id: string; rev: string; name: string }

export type CloudSessionInfo = {
	id: string
	kind: 'web' | 'device'
	deviceName: string
	createdAt: string
	lastSeenAt: string
	expiresAt: number
}

export type CloudPasskeySummary = {
	id: string
	name: string
	createdAt: string
	lastUsedAt: string | null
	transports: string[]
}

export type CloudAuthStatus = {
	initialized: boolean
	passkeyCount: number
	requiresBootstrapSecret: boolean
	authenticated: boolean
	session: CloudSessionInfo | null
}

export type CloudDevicesResponse = {
	currentSessionId: string
	sessions: CloudSessionInfo[]
	passkeys: CloudPasskeySummary[]
}

export class CloudRevisionConflict extends Error {}
export class CloudAuthError extends Error {}

function isTauriDesktop(): boolean {
	return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export function isRemoteTokenClient(): boolean {
	if (typeof window === 'undefined') return false
	if (isTauriDesktop()) return true
	const host = window.location.hostname
	return host === 'localhost' || host === '127.0.0.1'
}

export function normalizeEndpoint(raw: string): string {
	const trimmed = raw.trim().replace(/\/+$/, '')
	if (!trimmed) return ''
	if (!/^https?:\/\//i.test(trimmed)) {
		return `https://${trimmed}`
	}
	return trimmed
}

/**
 * Returns the base origin for cloud API requests.
 * On hosted web origins this returns `''` (same-origin cookie auth).
 * On Tauri desktop or localhost dev it returns the configured Worker origin.
 */
export function getCloudEndpoint(): string {
	if (!isRemoteTokenClient()) return ''
	const saved = localStorage.getItem(ENDPOINT_STORAGE_KEY)
	return saved ? normalizeEndpoint(saved) : DEFAULT_CLOUD_ENDPOINT
}

export function setCloudEndpoint(endpoint: string): string {
	const normalized = normalizeEndpoint(endpoint) || DEFAULT_CLOUD_ENDPOINT
	localStorage.setItem(ENDPOINT_STORAGE_KEY, normalized)
	confirmedMedia.clear()
	return normalized
}

type TauriInvoke = <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>

function getTauriInvoke(): TauriInvoke | null {
	if (!isTauriDesktop()) return null
	const internals = (window as unknown as { __TAURI_INTERNALS__?: { invoke?: TauriInvoke } }).__TAURI_INTERNALS__
	return typeof internals?.invoke === 'function' ? internals.invoke : null
}

let cachedBearerToken: string | null = null
let cachedBearerEndpoint: string | null = null

export async function loadDeviceToken(endpoint = getCloudEndpoint()): Promise<string | null> {
	if (!isRemoteTokenClient() || !endpoint) return null
	if (cachedBearerToken && cachedBearerEndpoint === endpoint) return cachedBearerToken
	const invoke = getTauriInvoke()
	if (invoke) {
		try {
			const token = await invoke<string | null>('load_cloud_token', { endpoint })
			cachedBearerToken = token || null
			cachedBearerEndpoint = endpoint
			return cachedBearerToken
		} catch {
			return null
		}
	}
	// Localhost browser dev fallback (never used on production web origins which use HttpOnly cookies).
	const raw = sessionStorage.getItem(`${DEV_TOKEN_STORAGE_KEY}:${endpoint}`)
	cachedBearerToken = raw || null
	cachedBearerEndpoint = endpoint
	return cachedBearerToken
}

export async function saveDeviceToken(token: string, endpoint = getCloudEndpoint()): Promise<void> {
	cachedBearerToken = token
	cachedBearerEndpoint = endpoint
	const invoke = getTauriInvoke()
	if (invoke) {
		await invoke('save_cloud_token', { endpoint, token })
		return
	}
	sessionStorage.setItem(`${DEV_TOKEN_STORAGE_KEY}:${endpoint}`, token)
}

export async function clearDeviceToken(endpoint = getCloudEndpoint()): Promise<void> {
	cachedBearerToken = null
	cachedBearerEndpoint = null
	confirmedMedia.clear()
	const invoke = getTauriInvoke()
	if (invoke) {
		await invoke('delete_cloud_token', { endpoint }).catch(() => undefined)
		return
	}
	sessionStorage.removeItem(`${DEV_TOKEN_STORAGE_KEY}:${endpoint}`)
}

export async function openExternalUrl(url: string): Promise<void> {
	const invoke = getTauriInvoke()
	if (invoke) {
		await invoke('open_external_url', { url })
		return
	}
	window.open(url, '_blank', 'noopener,noreferrer')
}

function apiUrl(path: string, endpoint = getCloudEndpoint()): string {
	return `${endpoint}${path}`
}

async function cloudFetch(
	path: string,
	init: RequestInit = {},
	options?: { endpoint?: string; skipAuthToken?: boolean },
): Promise<Response> {
	const endpoint = options?.endpoint ?? getCloudEndpoint()
	const headers = new Headers(init.headers)
	const remoteMode = isRemoteTokenClient() && Boolean(endpoint)
	if (remoteMode && !options?.skipAuthToken) {
		const token = await loadDeviceToken(endpoint)
		if (token) headers.set('Authorization', `Bearer ${token}`)
	}
	return fetch(apiUrl(path, endpoint), {
		...init,
		headers,
		credentials: remoteMode ? 'omit' : 'include',
	})
}

async function requireSuccess(response: Response): Promise<Response> {
	if (response.ok) return response
	const data = await response.json().catch(() => null)
	const message = typeof data?.error === 'string'
		? data.error
		: `Board cloud sync failed (HTTP ${response.status}).`
	if (response.status === 401) throw new CloudAuthError(message)
	throw new Error(message)
}

// ---- Auth & Passkey helpers -----------------------------------------------------------------

function base64UrlToUint8Array(value: string): Uint8Array<ArrayBuffer> {
	const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
	const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4))
	const binary = atob(normalized + padding)
	const buffer = new ArrayBuffer(binary.length)
	const bytes = new Uint8Array(buffer)
	for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
	return bytes
}

function bufferToBase64Url(input: ArrayBuffer | Uint8Array): string {
	const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
	let binary = ''
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function supportsPasskeys(): boolean {
	return typeof window !== 'undefined'
		&& !isRemoteTokenClient()
		&& typeof window.PublicKeyCredential !== 'undefined'
		&& Boolean(navigator.credentials?.create)
}

export async function getCloudAuthStatus(endpoint = getCloudEndpoint()): Promise<CloudAuthStatus> {
	const response = await requireSuccess(await cloudFetch('/api/auth/status', { method: 'GET' }, { endpoint }))
	return response.json() as Promise<CloudAuthStatus>
}

export async function setupWorkspaceOwner(
	password: string,
	bootstrapSecret?: string,
	deviceName?: string,
): Promise<{ authenticated: boolean; session: CloudSessionInfo }> {
	const response = await requireSuccess(await cloudFetch('/api/auth/setup', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ password, bootstrapSecret, deviceName }),
	}))
	return response.json() as Promise<{ authenticated: boolean; session: CloudSessionInfo }>
}

export async function loginWithPassword(
	password: string,
	deviceName?: string,
): Promise<{ authenticated: boolean; session: CloudSessionInfo }> {
	const response = await requireSuccess(await cloudFetch('/api/auth/login', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ password, deviceName }),
	}))
	return response.json() as Promise<{ authenticated: boolean; session: CloudSessionInfo }>
}

export async function registerPasskey(name?: string): Promise<CloudPasskeySummary> {
	if (!supportsPasskeys()) throw new Error('Passkeys are not available in this browser context.')
	const optRes = await requireSuccess(await cloudFetch('/api/auth/passkey/register/options', { method: 'POST' }))
	const opts = await optRes.json() as {
		challengeId: string
		publicKey: {
			challenge: string
			rp: { name: string; id: string }
			user: { id: string; name: string; displayName: string }
			pubKeyCredParams: PublicKeyCredentialParameters[]
			timeout: number
			attestation: AttestationConveyancePreference
			excludeCredentials: Array<{ type: 'public-key'; id: string; transports?: AuthenticatorTransport[] }>
			authenticatorSelection: AuthenticatorSelectionCriteria
		}
	}

	const credential = await navigator.credentials.create({
		publicKey: {
			...opts.publicKey,
			challenge: base64UrlToUint8Array(opts.publicKey.challenge),
			user: {
				...opts.publicKey.user,
				id: base64UrlToUint8Array(opts.publicKey.user.id),
			},
			excludeCredentials: opts.publicKey.excludeCredentials.map((cred) => ({
				...cred,
				id: base64UrlToUint8Array(cred.id),
			})),
		},
	}) as PublicKeyCredential | null

	if (!credential) throw new Error('Passkey creation was cancelled.')
	const response = credential.response as AuthenticatorAttestationResponse
	const transports = typeof response.getTransports === 'function' ? response.getTransports() : []
	const verifyRes = await requireSuccess(await cloudFetch('/api/auth/passkey/register/verify', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			challengeId: opts.challengeId,
			name,
			transports,
			response: {
				attestationObject: bufferToBase64Url(response.attestationObject),
				clientDataJSON: bufferToBase64Url(response.clientDataJSON),
			},
		}),
	}))
	const data = await verifyRes.json() as { passkey: CloudPasskeySummary }
	return data.passkey
}

export async function loginWithPasskey(deviceName?: string): Promise<{ authenticated: boolean; session: CloudSessionInfo }> {
	if (!supportsPasskeys()) throw new Error('Passkeys are not available in this browser context.')
	const optRes = await requireSuccess(await cloudFetch('/api/auth/passkey/login/options', { method: 'POST' }))
	const opts = await optRes.json() as {
		challengeId: string
		publicKey: {
			challenge: string
			rpId: string
			timeout: number
			userVerification: UserVerificationRequirement
			allowCredentials: Array<{ type: 'public-key'; id: string; transports?: AuthenticatorTransport[] }>
		}
	}

	const credential = await navigator.credentials.get({
		publicKey: {
			...opts.publicKey,
			challenge: base64UrlToUint8Array(opts.publicKey.challenge),
			allowCredentials: opts.publicKey.allowCredentials.map((cred) => ({
				...cred,
				id: base64UrlToUint8Array(cred.id),
			})),
		},
	}) as PublicKeyCredential | null

	if (!credential) throw new Error('Passkey sign-in was cancelled.')
	const response = credential.response as AuthenticatorAssertionResponse
	const verifyRes = await requireSuccess(await cloudFetch('/api/auth/passkey/login/verify', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			challengeId: opts.challengeId,
			credentialId: bufferToBase64Url(credential.rawId),
			deviceName,
			response: {
				authenticatorData: bufferToBase64Url(response.authenticatorData),
				clientDataJSON: bufferToBase64Url(response.clientDataJSON),
				signature: bufferToBase64Url(response.signature),
			},
		}),
	}))
	return verifyRes.json() as Promise<{ authenticated: boolean; session: CloudSessionInfo }>
}

export async function logoutCloud(): Promise<void> {
	const endpoint = getCloudEndpoint()
	await cloudFetch('/api/auth/logout', { method: 'POST' }, { endpoint }).catch(() => undefined)
	if (isRemoteTokenClient()) {
		await clearDeviceToken(endpoint)
	}
	confirmedMedia.clear()
}

export async function listAuthDevices(): Promise<CloudDevicesResponse> {
	const response = await requireSuccess(await cloudFetch('/api/auth/devices', { method: 'GET' }))
	return response.json() as Promise<CloudDevicesResponse>
}

export async function revokeAuthDevice(sessionId: string): Promise<void> {
	await requireSuccess(await cloudFetch(`/api/auth/devices/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }))
}

export async function deletePasskey(passkeyId: string): Promise<void> {
	await requireSuccess(await cloudFetch(`/api/auth/passkeys/${encodeURIComponent(passkeyId)}`, { method: 'DELETE' }))
}

export async function loginDesktopWithPassword(
	endpoint: string,
	password: string,
	deviceName: string,
): Promise<{ authenticated: boolean; session: CloudSessionInfo }> {
	const clean = normalizeEndpoint(endpoint)
	const response = await requireSuccess(await cloudFetch('/api/auth/device/login', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ password, deviceName }),
	}, { endpoint: clean, skipAuthToken: true }))
	const data = await response.json() as { authenticated: boolean; token: string; session: CloudSessionInfo }
	if (!data.token) throw new Error('Server did not return a device token.')
	await saveDeviceToken(data.token, clean)
	return { authenticated: data.authenticated, session: data.session }
}

export async function startDesktopDeviceAuth(
	endpoint: string,
	deviceName: string,
): Promise<{ deviceCode: string; userCode: string; verifyUrl: string; expiresAt: number }> {
	const clean = normalizeEndpoint(endpoint)
	const response = await requireSuccess(await cloudFetch('/api/auth/device/start', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ deviceName }),
	}, { endpoint: clean, skipAuthToken: true }))
	return response.json() as Promise<{ deviceCode: string; userCode: string; verifyUrl: string; expiresAt: number }>
}

export async function pollDesktopDeviceAuth(
	endpoint: string,
	deviceCode: string,
): Promise<{ status: 'pending' | 'expired' } | { status: 'approved'; token: string; deviceName: string }> {
	const clean = normalizeEndpoint(endpoint)
	const response = await requireSuccess(await cloudFetch('/api/auth/device/poll', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ deviceCode }),
	}, { endpoint: clean, skipAuthToken: true }))
	return response.json() as Promise<{ status: 'pending' | 'expired' } | { status: 'approved'; token: string; deviceName: string }>
}

export async function approveDesktopDeviceAuth(userCode: string): Promise<{ ok: true; deviceName: string }> {
	const response = await requireSuccess(await cloudFetch('/api/auth/device/approve', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ userCode }),
	}))
	return response.json() as Promise<{ ok: true; deviceName: string }>
}

// ---- Workspace boards, media & license sync -------------------------------------------------

const workspaceBase = '/api/workspace/'
const boardPath = (id: string) => `${workspaceBase}boards/${id}`
const mediaPath = (hash: string) => `${workspaceBase}media/${hash}`

export async function getCloudLicense(): Promise<string | null> {
	const response = await requireSuccess(await cloudFetch(`${workspaceBase}license`))
	return (await response.json()).license
}

export async function saveCloudLicense(license: string): Promise<string> {
	const response = await requireSuccess(await cloudFetch(`${workspaceBase}license`, {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ license }),
	}))
	return (await response.json()).license
}

async function contentHash(blob: Blob) {
	const hashes = new Uint8Array(Math.ceil(blob.size / blockSize) * 32)
	for (let offset = 0; offset < blob.size; offset += blockSize) {
		const bytes = await blob.slice(offset, offset + blockSize).arrayBuffer()
		hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (offset / blockSize) * 32)
	}
	const digest = await crypto.subtle.digest('SHA-256', hashes)
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function listCloudBoards(): Promise<CloudBoard[]> {
	const response = await requireSuccess(await cloudFetch(`${workspaceBase}boards`))
	return (await response.json()).boards
}

function ensureCloudMedia(hash: string, part: Blob) {
	const known = confirmedMedia.get(hash)
	if (known) return known
	const pending = (async () => {
		const existing = await cloudFetch(mediaPath(hash), { method: 'HEAD' })
		if (existing.status === 404) {
			await requireSuccess(await cloudFetch(mediaPath(hash), { method: 'PUT', body: part }))
		} else {
			await requireSuccess(existing)
		}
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
	const response = await cloudFetch(boardPath(id), {
		method: 'PUT',
		headers: board.cloud ? { 'Board-Base-Revision': board.cloud.rev } : undefined,
		body: JSON.stringify({ manifest, hashes }),
	})
	if (response.status === 409) throw new CloudRevisionConflict('A newer cloud revision exists. Your edits are still local.')
	await requireSuccess(response)
	const { rev, localRev, name } = await response.json()
	return { id, rev, localRev, name: name ?? board.name }
}

export async function pullCloudBoard(
	remote: CloudBoard,
	onMediaProgress?: (completed: number, total: number) => void,
): Promise<BoardMeta> {
	const response = await requireSuccess(await cloudFetch(boardPath(remote.id)))
	const rev = response.headers.get('Board-Revision')
		|| response.headers.get('ETag')?.replace(/^(?:W\/)?"/, '').replace(/"$/, '')
	const { manifest, hashes } = await response.json() as { manifest?: BackupManifest; hashes?: string[] }
	if (!rev || !Array.isArray(hashes) || hashes.length !== manifest?.media?.length
		|| !hashes.every((hash) => typeof hash === 'string' && validHash.test(hash))) {
		throw new Error('This cloud board has incomplete media information.')
	}

	// Download and verify media in parallel (6x) instead of 1-by-1 inside restoreBoardParts.
	const total = manifest.media.length
	const blobs = new Array<Blob>(total)
	let completed = 0
	let next = 0
	let failure: unknown
	onMediaProgress?.(0, total)

	const worker = async () => {
		while (next < total && !failure) {
			const index = next++
			try {
				const entry = manifest.media[index]
				const file = await requireSuccess(await cloudFetch(mediaPath(hashes[index])))
				const media = await file.blob()
				if (media.size !== entry.size || await contentHash(media) !== hashes[index]) {
					throw new Error('Cloud media could not be verified.')
				}
				blobs[index] = media
				onMediaProgress?.(++completed, total)
			} catch (error) {
				failure = error ?? new Error('Cloud media download failed.')
			}
		}
	}

	const pullConcurrency = 6
	await Promise.all(Array.from({ length: Math.min(pullConcurrency, total) }, worker))
	if (failure) throw failure

	const local = await restoreBoardParts(manifest, async (_entry, index) => blobs[index])
	return { ...local, cloudDirty: null, cloud: { id: remote.id, rev } }
}

/**
 * Fetches a newer cloud revision for a board already on this device,
 * downloading ONLY media blobs that are not yet cached in the board's IndexedDB.
 */
export async function pullCloudBoardDelta(
	remote: CloudBoard,
	board: BoardMeta,
	onMediaProgress?: (completed: number, total: number) => void,
): Promise<{ rev: string; manifest: BackupManifest }> {
	const response = await requireSuccess(await cloudFetch(boardPath(remote.id)))
	const rev = response.headers.get('Board-Revision')
		|| response.headers.get('ETag')?.replace(/^(?:W\/)?"/, '').replace(/"$/, '')
	const { manifest, hashes } = await response.json() as { manifest?: BackupManifest; hashes?: string[] }
	if (!rev || !manifest || !Array.isArray(hashes) || hashes.length !== manifest.media?.length
		|| !hashes.every((hash) => typeof hash === 'string' && validHash.test(hash))) {
		throw new Error('This cloud board has incomplete media information.')
	}

	const existing = await listLocalMediaIds(board.persistenceKey)
	const missingIndexes: number[] = []
	for (let i = 0; i < manifest.media.length; i += 1) {
		if (!existing.has(manifest.media[i].id)) missingIndexes.push(i)
	}

	if (missingIndexes.length > 0) {
		const downloaded = new Map<string, File>()
		let completed = 0
		let next = 0
		let failure: unknown
		onMediaProgress?.(0, missingIndexes.length)

		const worker = async () => {
			while (next < missingIndexes.length && !failure) {
				const idx = missingIndexes[next++]
				try {
					const entry = manifest.media[idx]
					const file = await requireSuccess(await cloudFetch(mediaPath(hashes[idx])))
					const media = await file.blob()
					if (media.size !== entry.size || await contentHash(media) !== hashes[idx]) {
						throw new Error('Cloud media could not be verified.')
					}
					const assetRecord = manifest.document.store[entry.id as keyof typeof manifest.document.store] as
						| { props?: { name?: string } }
						| undefined
					const fileName = assetRecord?.props?.name || entry.id
					downloaded.set(entry.id, new File([media], fileName, { type: entry.type }))
					onMediaProgress?.(++completed, missingIndexes.length)
				} catch (error) {
					failure = error ?? new Error('Cloud media download failed.')
				}
			}
		}

		await Promise.all(Array.from({ length: Math.min(6, missingIndexes.length) }, worker))
		if (failure) throw failure
		await writeLocalMediaFiles(board.persistenceKey, downloaded)
	}

	return { rev, manifest }
}
