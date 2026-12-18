import type { Editor } from 'tldraw'
import { collectBoardBackup, listLocalMediaIds, restoreBoardParts, writeLocalMediaFiles, type BackupManifest } from './boardBackup'
import type { BoardMeta } from './boards'
import { getLazyAssetMap, registerHydratedAssetFile, setLazyAssetMap, upsertLazyAssetEntries, type LazyAssetEntry } from './lazyMedia'
import { buildPreviewTiers } from './previewTiers'
import { getBoardThumbnail, saveBoardThumbnail } from './boardThumbnails'

export const CLOUD_CLIENT_ID = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
	? crypto.randomUUID()
	: `client-${Math.random().toString(36).slice(2)}`

export const DEFAULT_CLOUD_ENDPOINT = 'https://board.orafacezar.workers.dev'

const ENDPOINT_STORAGE_KEY = 'board.cloud-endpoint.v1'
const DEV_TOKEN_STORAGE_KEY = 'board.cloud-dev-token.v1'
const validHash = /^[a-f0-9]{64}$/
const blockSize = 4 * 1024 * 1024
const confirmedMedia = new Map<string, Promise<void>>()
const mediaConcurrency = 3

export type CloudBoard = { id: string; rev: string; name: string; coverRev?: string; coverBackground?: string }
export type CloudTrashBoard = { id: string; name: string; deletedAt: string; expiresAt: number }
export type CloudNamedVersionSummary = {
	id: string
	name: string
	createdAt: number
	shapeCount: number
	pageCount: number
	summary?: string
	detail?: string
	thumbAssetId?: string
}
export type CloudGcResult = {
	expiredBoardsPurged: number
	orphanMediaDeleted: number
	orphanPreviewsDeleted: number
}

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
	const { protocol, hostname } = window.location
	const host = hostname.toLowerCase()
	if (host === 'localhost' || host === '127.0.0.1' || host === 'tauri.localhost' || protocol === 'tauri:') {
		return true
	}
	return false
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
const previewPath = (hash: string, tier: 'sm' | 'md') => `${workspaceBase}previews/${hash}/${tier}`
const confirmedPreviews = new Set<string>()
const PREVIEWABLE_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp'])

export async function createBoardWsUrl(cloudBoardId: string): Promise<string> {
	const endpoint = getCloudEndpoint()
	const remoteMode = isRemoteTokenClient() && Boolean(endpoint)
	const baseHttp = remoteMode ? endpoint : window.location.origin
	const wsBase = baseHttp.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://')
	const params = new URLSearchParams({ clientId: CLOUD_CLIENT_ID })

	if (remoteMode) {
		const res = await requireSuccess(await cloudFetch(`${boardPath(cloudBoardId)}/ws-ticket`, { method: 'POST' }))
		const { ticket } = await res.json() as { ticket: string }
		params.set('ticket', ticket)
	}
	return `${wsBase}${boardPath(cloudBoardId)}/live?${params.toString()}`
}

async function readDesktopOriginal(hash: string): Promise<ArrayBuffer | null> {
	const invoke = getTauriInvoke()
	if (!invoke) return null
	try {
		const res = await invoke<ArrayBuffer | Uint8Array | number[]>('read_media_original', { hash })
		if (res instanceof ArrayBuffer && res.byteLength > 0) return res
		if (res instanceof Uint8Array && res.byteLength > 0) {
			return res.buffer.slice(res.byteOffset, res.byteOffset + res.byteLength) as ArrayBuffer
		}
		if (Array.isArray(res) && res.length > 0) return new Uint8Array(res).buffer
	} catch {
		// Fall back to R2 fetch.
	}
	return null
}

async function cacheDesktopOriginal(blob: Blob, mimeType: string): Promise<void> {
	const invoke = getTauriInvoke()
	if (!invoke) return
	try {
		const bytes = await blob.arrayBuffer()
		const internals = (window as unknown as {
			__TAURI_INTERNALS__?: {
				invoke: (cmd: string, args: ArrayBuffer, opts?: { headers?: Record<string, string> }) => Promise<unknown>
			}
		}).__TAURI_INTERNALS__
		await internals?.invoke('store_media_bytes', bytes, {
			headers: { 'x-mime-type': mimeType || blob.type || 'application/octet-stream' },
		})
	} catch {
		// Non-fatal: IndexedDB still holds the original.
	}
}

export async function fetchCloudMediaOriginal(
	hash: string,
	expectedSize: number,
	mimeType: string,
): Promise<Blob> {
	// 1. Check Tauri's content-addressed disk store first (zero network when already cached on disk).
	const localBytes = await readDesktopOriginal(hash)
	if (localBytes && localBytes.byteLength === expectedSize) {
		const localBlob = new Blob([localBytes], { type: mimeType })
		if (await contentHash(localBlob) === hash) return localBlob
	}

	// 2. Fetch original from Cloudflare R2 and verify content hash.
	const file = await requireSuccess(await cloudFetch(mediaPath(hash)))
	const media = await file.blob()
	if (media.size !== expectedSize || await contentHash(media) !== hash) {
		throw new Error('Cloud media could not be verified.')
	}
	const typed = media.type ? media : new Blob([media], { type: mimeType })
	void ensureCloudPreviews(hash, typed, mimeType)
	if (isTauriDesktop()) {
		void cacheDesktopOriginal(typed, mimeType)
	}
	return typed
}

async function ensureCloudPreviews(hash: string, part: Blob, mimeType: string): Promise<void> {
	if (!PREVIEWABLE_IMAGE_MIMES.has(mimeType.toLowerCase())) return
	if (confirmedPreviews.has(hash)) return
	try {
		const head = await cloudFetch(previewPath(hash, 'md'), { method: 'HEAD' })
		if (head.ok) {
			confirmedPreviews.add(hash)
			return
		}
		if (head.status !== 404) return
		const built = await buildPreviewTiers(part)
		const uploads: Promise<unknown>[] = []
		if (built.tiers.md) {
			uploads.push(cloudFetch(previewPath(hash, 'md'), { method: 'PUT', body: built.tiers.md }))
		}
		if (built.tiers.sm) {
			uploads.push(cloudFetch(previewPath(hash, 'sm'), { method: 'PUT', body: built.tiers.sm }))
		}
		await Promise.all(uploads)
		confirmedPreviews.add(hash)
	} catch {
		// Previews are an optimization; never fail an original upload because of preview generation.
	}
}

async function fetchCloudPreviewMd(hash: string): Promise<Blob | null> {
	try {
		const res = await cloudFetch(previewPath(hash, 'md'))
		if (!res.ok) return null
		return await res.blob()
	} catch {
		return null
	}
}

export async function fetchCloudCoverImageBlob(hash: string, type: string, size: number): Promise<Blob | null> {
	const mime = type.toLowerCase()
	if (!PREVIEWABLE_IMAGE_MIMES.has(mime)) return null
	try {
		const sm = await cloudFetch(previewPath(hash, 'sm'))
		if (sm.ok) return await sm.blob()
		const md = await cloudFetch(previewPath(hash, 'md'))
		if (md.ok) return await md.blob()
		// Pre-Milestone 2 images have no preview yet; fall back to originals <= 3 MB and backfill previews.
		if (size > 0 && size <= 3 * 1024 * 1024) {
			const original = await fetchCloudMediaOriginal(hash, size, type)
			void ensureCloudPreviews(hash, original, type)
			return original
		}
		return null
	} catch {
		return null
	}
}

export async function uploadCloudBoardCover(cloudBoardId: string, blob: Blob, background: string): Promise<string | null> {
	const response = await cloudFetch(`${boardPath(cloudBoardId)}/cover`, {
		method: 'PUT',
		headers: {
			'Content-Type': blob.type || 'image/webp',
			'X-Board-Background': background || '#f6f6f4',
		},
		body: blob,
	})
	if (!response.ok) return null
	const data = await response.json().catch(() => ({})) as { rev?: string }
	return typeof data.rev === 'string' && data.rev ? data.rev : null
}

export async function deleteCloudBoardCover(cloudBoardId: string): Promise<void> {
	await cloudFetch(`${boardPath(cloudBoardId)}/cover`, { method: 'DELETE' }).catch(() => undefined)
}

export async function fetchCloudBoardCover(
	cloudBoardId: string,
	cacheBustRev?: string,
): Promise<{ blob: Blob; background: string; rev: string } | null> {
	const suffix = cacheBustRev ? `?v=${encodeURIComponent(cacheBustRev)}` : ''
	const response = await cloudFetch(`${boardPath(cloudBoardId)}/cover${suffix}`)
	if (response.status === 404 || !response.ok) return null
	const blob = await response.blob()
	if (!blob.size) return null
	const background = response.headers.get('X-Board-Background')?.trim() || '#f6f6f4'
	const rev = response.headers.get('Board-Revision')
		|| response.headers.get('ETag')?.replace(/^(?:W\/)?"/, '').replace(/"$/, '')
		|| cacheBustRev
		|| ''
	return { blob, background, rev }
}

export async function fetchCloudBoardPayload(
	cloudBoardId: string,
): Promise<{ manifest: BackupManifest; hashes: string[]; rev: string } | null> {
	const response = await cloudFetch(boardPath(cloudBoardId))
	if (!response.ok) return null
	const rev = response.headers.get('Board-Revision')
		|| response.headers.get('ETag')?.replace(/^(?:W\/)?"/, '').replace(/"$/, '')
		|| ''
	const { manifest, hashes } = await response.json() as { manifest?: BackupManifest; hashes?: string[] }
	if (!manifest || !Array.isArray(hashes) || !Array.isArray(manifest.media) || hashes.length !== manifest.media.length) {
		return null
	}
	return { manifest, hashes, rev }
}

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

export async function listCloudBoardsWithTrash(): Promise<{ boards: CloudBoard[]; trashedIds: string[] }> {
	const response = await requireSuccess(await cloudFetch(`${workspaceBase}boards`))
	const data = await response.json() as { boards?: CloudBoard[]; trashedIds?: string[] }
	return {
		boards: Array.isArray(data.boards) ? data.boards : [],
		trashedIds: Array.isArray(data.trashedIds) ? data.trashedIds : [],
	}
}

export async function listCloudBoards(): Promise<CloudBoard[]> {
	const { boards } = await listCloudBoardsWithTrash()
	return boards
}

export async function trashCloudBoard(cloudBoardId: string, name: string): Promise<CloudTrashBoard> {
	const response = await requireSuccess(await cloudFetch(
		`${boardPath(cloudBoardId)}?name=${encodeURIComponent(name)}`,
		{ method: 'DELETE' },
	))
	return (await response.json()).trashed as CloudTrashBoard
}

export async function listCloudTrash(): Promise<CloudTrashBoard[]> {
	const response = await requireSuccess(await cloudFetch(`${workspaceBase}trash`))
	return ((await response.json()).trash ?? []) as CloudTrashBoard[]
}

export async function restoreCloudTrashBoard(cloudBoardId: string): Promise<void> {
	await requireSuccess(await cloudFetch(`${workspaceBase}trash/${cloudBoardId}/restore`, { method: 'POST' }))
}

export async function permanentlyDeleteCloudTrashBoard(cloudBoardId: string): Promise<void> {
	await requireSuccess(await cloudFetch(`${workspaceBase}trash/${cloudBoardId}`, { method: 'DELETE' }))
}

export async function runCloudGarbageCollection(): Promise<CloudGcResult> {
	const response = await requireSuccess(await cloudFetch(`${workspaceBase}gc`, { method: 'POST' }))
	return response.json() as Promise<CloudGcResult>
}

export async function listCloudNamedVersions(cloudBoardId: string): Promise<CloudNamedVersionSummary[]> {
	const response = await requireSuccess(await cloudFetch(`${boardPath(cloudBoardId)}/versions`))
	return ((await response.json()).versions ?? []) as CloudNamedVersionSummary[]
}

export async function pushCloudNamedVersion(
	cloudBoardId: string,
	versionId: string,
	payload: { summary: CloudNamedVersionSummary; schema: unknown; records: unknown[]; assetIds: string[]; hashes: string[] },
): Promise<void> {
	await requireSuccess(await cloudFetch(`${boardPath(cloudBoardId)}/versions/${encodeURIComponent(versionId)}`, {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(payload),
	}))
}

export async function pullCloudNamedVersion(
	cloudBoardId: string,
	versionId: string,
): Promise<{ summary: CloudNamedVersionSummary; schema: unknown; records: unknown[]; assetIds: string[]; hashes: string[] }> {
	const response = await requireSuccess(await cloudFetch(`${boardPath(cloudBoardId)}/versions/${encodeURIComponent(versionId)}`))
	return response.json()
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
	const lazyMap = getLazyAssetMap(board.persistenceKey)
	const hashes: string[] = new Array(parts.length)
	let completed = 0
	let next = 0
	let failure: unknown
	onMediaProgress?.(0, parts.length)
	const transfer = async () => {
		while (next < parts.length && !failure) {
			const index = next++
			try {
				const entry = manifest.media[index]
				const lazy = lazyMap[entry.id]
				if (lazy?.previewOnly && validHash.test(lazy.hash)) {
					// Never overwrite a cloud original with a locally cached preview!
					entry.size = lazy.size
					entry.type = lazy.type
					hashes[index] = lazy.hash
					onMediaProgress?.(++completed, parts.length)
					continue
				}
				const part = parts[index]
				const hash = await contentHash(part)
				await ensureCloudMedia(hash, part)
				void ensureCloudPreviews(hash, part, entry.type)
				hashes[index] = hash
				onMediaProgress?.(++completed, parts.length)
			} catch (error) {
				failure = error ?? new Error('Media sync failed.')
			}
		}
	}
	await Promise.all(Array.from({ length: Math.min(mediaConcurrency, parts.length) }, transfer))
	if (failure) throw failure
	const headers: Record<string, string> = { 'X-Board-Client-Id': CLOUD_CLIENT_ID }
	if (board.cloud) headers['Board-Base-Revision'] = board.cloud.rev
	const response = await cloudFetch(boardPath(id), {
		method: 'PUT',
		headers,
		body: JSON.stringify({ manifest, hashes }),
	})
	if (response.status === 409) throw new CloudRevisionConflict('A newer cloud revision exists. Your edits are still local.')
	await requireSuccess(response)
	const { rev, localRev, name } = await response.json()
	return { id, rev, localRev, name: name ?? board.name }
}

/**
 * Fast preview-first cloud pull:
 * - Static images fetch lightweight ~15 KB `md` previews from R2 (8x parallel) so the board opens in ~1-2s.
 * - Videos, GIFs, and images without previews yet open immediately with lazy entries and hydrate full
 *   originals on demand / in the background (checking Tauri's disk store first when on desktop).
 */
export async function pullCloudBoard(
	remote: CloudBoard,
	onMediaProgress?: (completed: number, total: number) => void,
): Promise<BoardMeta> {
	const response = await requireSuccess(await cloudFetch(boardPath(remote.id)))
	const rev = response.headers.get('Board-Revision')
		|| response.headers.get('ETag')?.replace(/^(?:W\/)?"/, '').replace(/"$/, '')
	const { manifest, hashes } = await response.json() as { manifest?: BackupManifest; hashes?: string[] }
	if (!rev || !manifest || !Array.isArray(hashes) || hashes.length !== manifest.media?.length
		|| !hashes.every((hash) => typeof hash === 'string' && validHash.test(hash))) {
		throw new Error('This cloud board has incomplete media information.')
	}

	const total = manifest.media.length
	const blobs = new Array<Blob>(total)
	const lazyEntries: Record<string, LazyAssetEntry> = {}
	let completed = 0
	let next = 0
	let failure: unknown
	onMediaProgress?.(0, total)

	const worker = async () => {
		while (next < total && !failure) {
			const index = next++
			try {
				const entry = manifest.media[index]
				const hash = hashes[index]
				const assetRecord = manifest.document.store[entry.id as keyof typeof manifest.document.store] as
					| { props?: { name?: string } }
					| undefined
				const name = assetRecord?.props?.name || entry.id

				// On desktop, reuse already-cached disk originals instantaneously (0ms network!).
				const diskBytes = await readDesktopOriginal(hash)
				if (diskBytes && diskBytes.byteLength === entry.size) {
					blobs[index] = new Blob([diskBytes], { type: entry.type })
					lazyEntries[entry.id] = { hash, size: entry.size, type: entry.type, name, previewOnly: false }
					onMediaProgress?.(++completed, total)
					continue
				}

				// For static images, grab the tiny `md` preview (~15 KB) so the canvas renders right away.
				if (PREVIEWABLE_IMAGE_MIMES.has(entry.type.toLowerCase())) {
					const preview = await fetchCloudPreviewMd(hash)
					if (preview) {
						blobs[index] = preview
						lazyEntries[entry.id] = { hash, size: entry.size, type: entry.type, name, previewOnly: true }
						onMediaProgress?.(++completed, total)
						continue
					}
					// No preview uploaded yet for an older image: download typical images (<= 2 MB) directly
					// and backfill previews; defer larger images to background hydration.
					if (entry.size <= 2 * 1024 * 1024) {
						const original = await fetchCloudMediaOriginal(hash, entry.size, entry.type)
						blobs[index] = original
						lazyEntries[entry.id] = { hash, size: entry.size, type: entry.type, name, previewOnly: false }
						void ensureCloudPreviews(hash, original, entry.type)
						onMediaProgress?.(++completed, total)
						continue
					}
				}

				// Defer heavy videos, GIFs, and un-previewed large images so opening the board never stalls.
				blobs[index] = new Blob([], { type: entry.type })
				lazyEntries[entry.id] = { hash, size: entry.size, type: entry.type, name, previewOnly: true }
				onMediaProgress?.(++completed, total)
			} catch (error) {
				failure = error ?? new Error('Cloud media download failed.')
			}
		}
	}

	const pullConcurrency = 8
	await Promise.all(Array.from({ length: Math.min(pullConcurrency, total) }, worker))
	if (failure) throw failure

	const local = await restoreBoardParts(manifest, async (_entry, index) => blobs[index], () => true, { allowLazySizes: true })
	setLazyAssetMap(local.persistenceKey, lazyEntries)
	// Reuse the already-cached cloud cover immediately so Home & header avatar never flash blank.
	const cachedCover = await getBoardThumbnail(`cloud:${remote.id}`).catch(() => null)
	if (cachedCover) {
		await saveBoardThumbnail(local.id, cachedCover).catch(() => undefined)
	}
	return { ...local, cloudDirty: null, cloud: { id: remote.id, rev } }
}

/**
 * Fetches a newer cloud revision for a board already on this device,
 * downloading ONLY media blobs that are not yet cached in the board's IndexedDB
 * (preview-first for new static images, lazy hydration for heavy videos/GIFs).
 */
export async function pullCloudBoardDelta(
	remote: CloudBoard,
	board: BoardMeta,
	onMediaProgress?: (completed: number, total: number) => void,
): Promise<{ rev: string; manifest: BackupManifest; downloadedAssetIds: string[] }> {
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

	const downloadedAssetIds: string[] = []
	if (missingIndexes.length > 0) {
		const downloaded = new Map<string, File>()
		const newLazyEntries: Record<string, LazyAssetEntry> = {}
		let completed = 0
		let next = 0
		let failure: unknown
		onMediaProgress?.(0, missingIndexes.length)

		const worker = async () => {
			while (next < missingIndexes.length && !failure) {
				const idx = missingIndexes[next++]
				try {
					const entry = manifest.media[idx]
					const hash = hashes[idx]
					const assetRecord = manifest.document.store[entry.id as keyof typeof manifest.document.store] as
						| { props?: { name?: string } }
						| undefined
					const fileName = assetRecord?.props?.name || entry.id

					if (PREVIEWABLE_IMAGE_MIMES.has(entry.type.toLowerCase())) {
						const preview = await fetchCloudPreviewMd(hash)
						if (preview) {
							const file = new File([preview], fileName, { type: 'image/jpeg' })
							downloaded.set(entry.id, file)
							newLazyEntries[entry.id] = { hash, size: entry.size, type: entry.type, name: fileName, previewOnly: true }
							onMediaProgress?.(++completed, missingIndexes.length)
							continue
						}
					}

					const media = await fetchCloudMediaOriginal(hash, entry.size, entry.type)
					const file = new File([media], fileName, { type: entry.type })
					downloaded.set(entry.id, file)
					newLazyEntries[entry.id] = { hash, size: entry.size, type: entry.type, name: fileName, previewOnly: false }
					void ensureCloudPreviews(hash, media, entry.type)
					onMediaProgress?.(++completed, missingIndexes.length)
				} catch (error) {
					failure = error ?? new Error('Cloud media download failed.')
				}
			}
		}

		await Promise.all(Array.from({ length: Math.min(8, missingIndexes.length) }, worker))
		if (failure) throw failure
		await writeLocalMediaFiles(board.persistenceKey, downloaded)
		upsertLazyAssetEntries(board.persistenceKey, newLazyEntries)
		for (const [assetId, file] of downloaded) {
			registerHydratedAssetFile(board.persistenceKey, assetId, file)
			downloadedAssetIds.push(assetId)
		}
	}

	return { rev, manifest, downloadedAssetIds }
}
