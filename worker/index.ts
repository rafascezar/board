import {
	decryptLicense,
	encryptLicense,
	sha256Hex,
	timingSafeEqualText,
} from './crypto'
import { comparableBoard, equalValue, mergeBoardSnapshots } from './merge'
import type { BoardPayload, SessionInfo, WorkerEnv } from './types'
import { verifyPasskeyAssertion, verifyPasskeyRegistration } from './webauthn'
import { BoardRoomDO } from './board-room-do'
import { WorkspaceDO } from './workspace-do'

export { BoardRoomDO, WorkspaceDO }

declare global {
	namespace Cloudflare {
		interface GlobalProps {
			mainModule: {
				WorkspaceDO: typeof WorkspaceDO
				BoardRoomDO: typeof BoardRoomDO
			}
			durableNamespaces: 'WorkspaceDO' | 'BoardRoomDO'
		}
	}
}

const AUTH_PREFIX = '/api/auth/'
const WORKSPACE_PREFIX = '/api/workspace/'
const LEGACY_USER_ID = /^[A-Za-z0-9_-]{1,160}$/
const BOARD_ID = /^[a-f0-9-]{36}$/
const VERSION_ID = /^[A-Za-z0-9_-]{4,120}$/
const MEDIA_HASH = /^[a-f0-9]{64}$/
const PREVIEW_TIER = /^(?:sm|md)$/
const VALID_REVISION = /^[!-~]{1,256}$/
const ORPHAN_MEDIA_GRACE_MS = 24 * 60 * 60 * 1000 // 24 hours
const OWNER_WORKSPACE_ROOT = 'workspace/owner/'

const ALLOWED_CROSS_ORIGINS = new Set([
	'http://tauri.localhost',
	'https://tauri.localhost',
	'tauri://localhost',
	'http://localhost:5173',
	'http://127.0.0.1:5173',
])

function corsHeadersFor(request: Request, url: URL): Headers {
	const headers = new Headers()
	const origin = request.headers.get('Origin')
	if (origin && (origin === url.origin || ALLOWED_CROSS_ORIGINS.has(origin))) {
		headers.set('Access-Control-Allow-Origin', origin)
		headers.set('Vary', 'Origin')
		headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, Board-Base-Revision, If-Match, X-Board-Client-Id, X-Board-Background')
		headers.set('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, DELETE, OPTIONS')
		headers.set('Access-Control-Expose-Headers', 'Board-Revision, ETag, X-Board-Background')
		if (origin === url.origin) {
			headers.set('Access-Control-Allow-Credentials', 'true')
		}
	}
	return headers
}

function jsonResponse(
	value: unknown,
	status = 200,
	extraHeaders?: HeadersInit,
): Response {
	const headers = new Headers(extraHeaders)
	headers.set('Cache-Control', 'no-store')
	headers.set('Content-Type', 'application/json; charset=utf-8')
	return new Response(JSON.stringify(value), { status, headers })
}

function sessionCookieName(url: URL): string {
	return url.protocol === 'https:' ? '__Host-board_session' : 'board_session'
}

function buildSessionCookie(url: URL, token: string, maxAgeSeconds: number): string {
	const name = sessionCookieName(url)
	const parts = [
		`${name}=${encodeURIComponent(token)}`,
		'Path=/',
		'HttpOnly',
		'SameSite=Lax',
		`Max-Age=${maxAgeSeconds}`,
	]
	if (url.protocol === 'https:') parts.push('Secure')
	return parts.join('; ')
}

function parseCookies(header: string | null): Record<string, string> {
	if (!header) return {}
	const result: Record<string, string> = {}
	for (const chunk of header.split(';')) {
		const idx = chunk.indexOf('=')
		if (idx <= 0) continue
		const key = chunk.slice(0, idx).trim()
		const value = chunk.slice(idx + 1).trim()
		if (key) {
			try {
				result[key] = decodeURIComponent(value)
			} catch {
				result[key] = value
			}
		}
	}
	return result
}

function extractAuthToken(request: Request, url: URL): { token: string; transport: 'bearer' | 'cookie' } | null {
	const authHeader = request.headers.get('Authorization')
	if (authHeader?.startsWith('Bearer ')) {
		const token = authHeader.slice(7).trim()
		if (token) return { token, transport: 'bearer' }
	}
	const cookies = parseCookies(request.headers.get('Cookie'))
	const cookieToken = cookies[sessionCookieName(url)] || cookies.board_session
	if (cookieToken) return { token: cookieToken, transport: 'cookie' }
	return null
}

function isSameOriginMutationAllowed(request: Request, url: URL, transport: 'bearer' | 'cookie' | 'legacy'): boolean {
	if (request.method === 'GET' || request.method === 'HEAD') return true
	// Bearer token auth (Tauri desktop) is immune to CSRF because browsers never attach Authorization automatically.
	if (transport === 'bearer') return true
	const origin = request.headers.get('Origin')
	if (!origin) return false
	return origin === url.origin
}

function inferDeviceName(request: Request, fallback: string): string {
	const ua = request.headers.get('User-Agent') ?? ''
	if (/iPhone/i.test(ua)) return 'iPhone Browser'
	if (/iPad/i.test(ua)) return 'iPad Browser'
	if (/Android/i.test(ua)) return 'Android Browser'
	if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac Browser'
	if (/Windows/i.test(ua)) return 'Windows Browser'
	if (/Linux/i.test(ua)) return 'Linux Browser'
	return fallback
}

function logEvent(event: string, data: Record<string, unknown>) {
	console.log(JSON.stringify({ event, ts: new Date().toISOString(), ...data }))
}

interface AuthenticatedPrincipal {
	workspaceRoot: string
	session: SessionInfo | null
	transport: 'bearer' | 'cookie' | 'legacy'
}

async function resolvePrincipal(
	request: Request,
	url: URL,
	workspace: DurableObjectStub<WorkspaceDO>,
): Promise<AuthenticatedPrincipal | null> {
	const extracted = extractAuthToken(request, url)
	if (extracted) {
		const session = await workspace.validateSession(extracted.token)
		if (session) {
			return {
				workspaceRoot: OWNER_WORKSPACE_ROOT,
				session,
				transport: extracted.transport,
			}
		}
	}
	const legacyUser = request.headers.get('oai-authenticated-user-id')
	if (legacyUser && LEGACY_USER_ID.test(legacyUser)) {
		return {
			workspaceRoot: `workspace/${legacyUser}/`,
			session: null,
			transport: 'legacy',
		}
	}
	return null
}

async function handleAuth(
	request: Request,
	env: WorkerEnv,
	url: URL,
	workspace: DurableObjectStub<WorkspaceDO>,
	cors: Headers,
): Promise<Response> {
	const subpath = url.pathname.slice(AUTH_PREFIX.length)
	const extracted = extractAuthToken(request, url)
	const session = extracted ? await workspace.validateSession(extracted.token) : null

	if (subpath === 'status' && request.method === 'GET') {
		const state = await workspace.getAuthState()
		return jsonResponse({
			initialized: state.initialized,
			passkeyCount: state.passkeyCount,
			requiresBootstrapSecret: Boolean(env.BOARD_BOOTSTRAP_SECRET),
			authenticated: Boolean(session),
			session,
		}, 200, cors)
	}

	if (subpath === 'setup' && request.method === 'POST') {
		const origin = request.headers.get('Origin')
		if (origin && origin !== url.origin) {
			return jsonResponse({ error: 'Setup must run on the Board web origin.' }, 403, cors)
		}
		const body = await request.json().catch(() => null) as {
			password?: unknown
			bootstrapSecret?: unknown
			deviceName?: unknown
		} | null
		if (env.BOARD_BOOTSTRAP_SECRET) {
			const provided = typeof body?.bootstrapSecret === 'string' ? body.bootstrapSecret : ''
			const matches = await timingSafeEqualText(provided, env.BOARD_BOOTSTRAP_SECRET)
			if (!matches) {
				return jsonResponse({ error: 'Invalid setup secret.' }, 403, cors)
			}
		}
		const password = typeof body?.password === 'string' ? body.password : ''
		const deviceName = typeof body?.deviceName === 'string' ? body.deviceName : inferDeviceName(request, 'Web Browser')
		const result = await workspace.setupOwner(password, deviceName)
		if (!result.ok) return jsonResponse({ error: result.error }, 400, cors)

		const headers = new Headers(cors)
		headers.append('Set-Cookie', buildSessionCookie(url, result.token, 30 * 24 * 60 * 60))
		logEvent('auth.setup', { sessionId: result.session.id })
		return jsonResponse({ authenticated: true, session: result.session }, 200, headers)
	}

	if (subpath === 'login' && request.method === 'POST') {
		const origin = request.headers.get('Origin')
		if (origin && origin !== url.origin) {
			return jsonResponse({ error: 'Invalid login origin.' }, 403, cors)
		}
		const body = await request.json().catch(() => null) as {
			password?: unknown
			deviceName?: unknown
		} | null
		const password = typeof body?.password === 'string' ? body.password : ''
		const deviceName = typeof body?.deviceName === 'string' ? body.deviceName : inferDeviceName(request, 'Web Browser')
		const result = await workspace.loginWithPassword(password, 'web', deviceName)
		if (!result.ok) {
			logEvent('auth.login_failed', { status: result.status })
			return jsonResponse({ error: result.error }, result.status, cors)
		}
		const headers = new Headers(cors)
		headers.append('Set-Cookie', buildSessionCookie(url, result.token, 30 * 24 * 60 * 60))
		logEvent('auth.login', { method: 'password', sessionId: result.session.id })
		return jsonResponse({ authenticated: true, session: result.session }, 200, headers)
	}

	if (subpath === 'logout' && request.method === 'POST') {
		if (extracted && !isSameOriginMutationAllowed(request, url, extracted.transport)) {
			return jsonResponse({ error: 'Invalid request origin.' }, 403, cors)
		}
		if (extracted) await workspace.revokeSessionByToken(extracted.token)
		const headers = new Headers(cors)
		headers.append('Set-Cookie', buildSessionCookie(url, '', 0))
		logEvent('auth.logout', { sessionId: session?.id ?? null })
		return jsonResponse({ ok: true }, 200, headers)
	}

	// --- Passkey Registration (requires active authenticated session) ---
	if (subpath === 'passkey/register/options' && request.method === 'POST') {
		if (!session || !extracted || !isSameOriginMutationAllowed(request, url, extracted.transport)) {
			return jsonResponse({ error: 'Sign in first to register a passkey.' }, 401, cors)
		}
		const challenge = await workspace.createChallenge('register')
		const existing = await workspace.listPasskeys()
		return jsonResponse({
			challengeId: challenge.id,
			publicKey: {
				challenge: challenge.challenge,
				rp: { name: 'Board', id: url.hostname },
				user: {
					id: 'Ym9hcmQtb3duZXI', // base64url("board-owner")
					name: 'owner@board',
					displayName: 'Board Owner',
				},
				pubKeyCredParams: [
					{ type: 'public-key', alg: -7 },
					{ type: 'public-key', alg: -257 },
				],
				timeout: 60_000,
				attestation: 'none',
				excludeCredentials: existing.map((item) => ({
					type: 'public-key',
					id: item.id,
					transports: item.transports,
				})),
				authenticatorSelection: {
					residentKey: 'preferred',
					userVerification: 'preferred',
				},
			},
		}, 200, cors)
	}

	if (subpath === 'passkey/register/verify' && request.method === 'POST') {
		if (!session || !extracted || !isSameOriginMutationAllowed(request, url, extracted.transport)) {
			return jsonResponse({ error: 'Sign in first to register a passkey.' }, 401, cors)
		}
		const body = await request.json().catch(() => null) as {
			challengeId?: unknown
			name?: unknown
			transports?: unknown
			response?: {
				attestationObject?: unknown
				clientDataJSON?: unknown
			}
		} | null
		const challengeId = typeof body?.challengeId === 'string' ? body.challengeId : ''
		const expectedChallenge = challengeId ? await workspace.consumeChallenge(challengeId, 'register') : null
		if (!expectedChallenge) return jsonResponse({ error: 'Passkey registration expired. Try again.' }, 400, cors)

		const attestationObjectB64 = typeof body?.response?.attestationObject === 'string' ? body.response.attestationObject : ''
		const clientDataJSONB64 = typeof body?.response?.clientDataJSON === 'string' ? body.response.clientDataJSON : ''
		if (!attestationObjectB64 || !clientDataJSONB64) {
			return jsonResponse({ error: 'Incomplete passkey response.' }, 400, cors)
		}

		try {
			const verified = await verifyPasskeyRegistration({
				attestationObjectB64,
				clientDataJSONB64,
				expectedChallenge,
				expectedOrigin: url.origin,
				expectedRpId: url.hostname,
			})
			const transports = Array.isArray(body?.transports)
				? body.transports.filter((v): v is string => typeof v === 'string')
				: []
			const name = typeof body?.name === 'string' && body.name.trim()
				? body.name.trim()
				: inferDeviceName(request, 'Passkey')
			const saved = await workspace.savePasskey({
				id: verified.credentialId,
				name,
				publicKeyJwk: verified.publicKeyJwk,
				alg: verified.alg,
				counter: verified.counter,
				transports,
			})
			logEvent('auth.passkey_registered', { passkeyId: saved.id })
			return jsonResponse({ passkey: saved }, 200, cors)
		} catch (error) {
			return jsonResponse({
				error: error instanceof Error ? error.message : 'Passkey registration verification failed.',
			}, 400, cors)
		}
	}

	// --- Passkey Login ---
	if (subpath === 'passkey/login/options' && request.method === 'POST') {
		const origin = request.headers.get('Origin')
		if (origin && origin !== url.origin) {
			return jsonResponse({ error: 'Invalid login origin.' }, 403, cors)
		}
		const passkeys = await workspace.listPasskeys()
		if (passkeys.length === 0) {
			return jsonResponse({ error: 'No passkeys are registered on this workspace yet.' }, 400, cors)
		}
		const challenge = await workspace.createChallenge('login')
		return jsonResponse({
			challengeId: challenge.id,
			publicKey: {
				challenge: challenge.challenge,
				rpId: url.hostname,
				timeout: 60_000,
				userVerification: 'preferred',
				allowCredentials: passkeys.map((item) => ({
					type: 'public-key',
					id: item.id,
					transports: item.transports,
				})),
			},
		}, 200, cors)
	}

	if (subpath === 'passkey/login/verify' && request.method === 'POST') {
		const origin = request.headers.get('Origin')
		if (origin && origin !== url.origin) {
			return jsonResponse({ error: 'Invalid login origin.' }, 403, cors)
		}
		const body = await request.json().catch(() => null) as {
			challengeId?: unknown
			credentialId?: unknown
			deviceName?: unknown
			response?: {
				authenticatorData?: unknown
				clientDataJSON?: unknown
				signature?: unknown
			}
		} | null
		const challengeId = typeof body?.challengeId === 'string' ? body.challengeId : ''
		const expectedChallenge = challengeId ? await workspace.consumeChallenge(challengeId, 'login') : null
		if (!expectedChallenge) return jsonResponse({ error: 'Passkey sign-in expired. Try again.' }, 400, cors)

		const credentialId = typeof body?.credentialId === 'string' ? body.credentialId : ''
		const stored = credentialId ? await workspace.getPasskey(credentialId) : null
		if (!stored) return jsonResponse({ error: 'Unknown passkey.' }, 401, cors)

		const authenticatorDataB64 = typeof body?.response?.authenticatorData === 'string' ? body.response.authenticatorData : ''
		const clientDataJSONB64 = typeof body?.response?.clientDataJSON === 'string' ? body.response.clientDataJSON : ''
		const signatureB64 = typeof body?.response?.signature === 'string' ? body.response.signature : ''
		if (!authenticatorDataB64 || !clientDataJSONB64 || !signatureB64) {
			return jsonResponse({ error: 'Incomplete passkey assertion.' }, 400, cors)
		}

		try {
			const verified = await verifyPasskeyAssertion({
				authenticatorDataB64,
				clientDataJSONB64,
				signatureB64,
				expectedChallenge,
				expectedOrigin: url.origin,
				expectedRpId: url.hostname,
				publicKeyJwk: stored.publicKeyJwk,
				alg: stored.alg,
				previousCounter: stored.counter,
			})
			await workspace.updatePasskeyCounter(stored.id, verified.newCounter)
			const deviceName = typeof body?.deviceName === 'string' && body.deviceName.trim()
				? body.deviceName.trim()
				: inferDeviceName(request, 'Web Browser')
			const created = await workspace.createSession('web', deviceName)
			const headers = new Headers(cors)
			headers.append('Set-Cookie', buildSessionCookie(url, created.token, 30 * 24 * 60 * 60))
			logEvent('auth.login', { method: 'passkey', sessionId: created.session.id })
			return jsonResponse({ authenticated: true, session: created.session }, 200, headers)
		} catch (error) {
			logEvent('auth.passkey_login_failed', { reason: error instanceof Error ? error.message : 'unknown' })
			return jsonResponse({
				error: error instanceof Error ? error.message : 'Passkey verification failed.',
			}, 401, cors)
		}
	}

	// --- Tauri Desktop Device Pairing & Direct Password Login ---
	if (subpath === 'device/login' && request.method === 'POST') {
		const origin = request.headers.get('Origin')
		if (origin && origin !== url.origin && !ALLOWED_CROSS_ORIGINS.has(origin)) {
			return jsonResponse({ error: 'Invalid login origin.' }, 403, cors)
		}
		const body = await request.json().catch(() => null) as {
			password?: unknown
			deviceName?: unknown
		} | null
		const password = typeof body?.password === 'string' ? body.password : ''
		const deviceName = typeof body?.deviceName === 'string' ? body.deviceName : 'Board Desktop'
		const result = await workspace.loginWithPassword(password, 'device', deviceName)
		if (!result.ok) {
			logEvent('auth.device_login_failed', { status: result.status })
			return jsonResponse({ error: result.error }, result.status, cors)
		}
		logEvent('auth.device_login', { method: 'password', sessionId: result.session.id })
		return jsonResponse({ authenticated: true, token: result.token, session: result.session }, 200, cors)
	}

	if (subpath === 'device/start' && request.method === 'POST') {
		const body = await request.json().catch(() => null) as { deviceName?: unknown } | null
		const deviceName = typeof body?.deviceName === 'string' ? body.deviceName : 'Board Desktop'
		const started = await workspace.startDeviceAuth(deviceName)
		const verifyUrl = `${url.origin}/?pair=${encodeURIComponent(started.userCode)}`
		logEvent('auth.device_pair_started', { userCodePrefix: started.userCode.slice(0, 4) })
		return jsonResponse({ ...started, verifyUrl }, 200, cors)
	}

	if (subpath === 'device/approve' && request.method === 'POST') {
		if (!session || !extracted || !isSameOriginMutationAllowed(request, url, extracted.transport)) {
			return jsonResponse({ error: 'Sign in first to approve a device.' }, 401, cors)
		}
		const body = await request.json().catch(() => null) as { userCode?: unknown } | null
		const userCode = typeof body?.userCode === 'string' ? body.userCode : ''
		if (!userCode.trim()) return jsonResponse({ error: 'Enter the device pairing code.' }, 400, cors)
		const result = await workspace.approveDeviceAuth(userCode)
		if (!result.ok) return jsonResponse({ error: result.error }, 400, cors)
		logEvent('auth.device_pair_approved', { approvedBySession: session.id })
		return jsonResponse({ ok: true, deviceName: result.deviceName }, 200, cors)
	}

	if (subpath === 'device/poll' && request.method === 'POST') {
		const body = await request.json().catch(() => null) as { deviceCode?: unknown } | null
		const deviceCode = typeof body?.deviceCode === 'string' ? body.deviceCode : ''
		if (!deviceCode) return jsonResponse({ error: 'Missing deviceCode.' }, 400, cors)
		const polled = await workspace.pollDeviceAuth(deviceCode)
		return jsonResponse(polled, 200, cors)
	}

	// --- Connected Devices & Passkeys Management ---
	if (subpath === 'devices' && request.method === 'GET') {
		if (!session) return jsonResponse({ error: 'Sign in to view connected devices.' }, 401, cors)
		const [sessions, passkeys] = await Promise.all([
			workspace.listSessions(),
			workspace.listPasskeys(),
		])
		return jsonResponse({
			currentSessionId: session.id,
			sessions,
			passkeys,
		}, 200, cors)
	}

	if (subpath.startsWith('devices/') && request.method === 'DELETE') {
		if (!session || !extracted || !isSameOriginMutationAllowed(request, url, extracted.transport)) {
			return jsonResponse({ error: 'Unauthorized.' }, 401, cors)
		}
		const targetId = subpath.slice('devices/'.length)
		if (!targetId) return jsonResponse({ error: 'Missing session ID.' }, 400, cors)
		const revoked = await workspace.revokeSessionById(targetId)
		return jsonResponse({ revoked }, revoked ? 200 : 404, cors)
	}

	if (subpath.startsWith('passkeys/') && request.method === 'DELETE') {
		if (!session || !extracted || !isSameOriginMutationAllowed(request, url, extracted.transport)) {
			return jsonResponse({ error: 'Unauthorized.' }, 401, cors)
		}
		const targetId = decodeURIComponent(subpath.slice('passkeys/'.length))
		if (!targetId) return jsonResponse({ error: 'Missing passkey ID.' }, 400, cors)
		const deleted = await workspace.deletePasskey(targetId)
		return jsonResponse({ deleted }, deleted ? 200 : 404, cors)
	}

	return jsonResponse({ error: 'Unknown auth endpoint.' }, 404, cors)
}

async function handleLicenseRequest(
	request: Request,
	env: WorkerEnv,
	key: string,
	cors: Headers,
): Promise<Response> {
	if (!env.BOARD_SYNC_ENCRYPTION_KEY) {
		return jsonResponse({ error: 'Board license encryption key is not configured.' }, 503, cors)
	}
	if (request.method === 'GET') {
		const object = await env.BUCKET.get(key)
		if (!object) return jsonResponse({ license: null }, 200, cors)
		const license = await decryptLicense(env.BOARD_SYNC_ENCRYPTION_KEY, key, await object.arrayBuffer())
		return jsonResponse({ license }, 200, cors)
	}
	if (request.method !== 'PUT') return jsonResponse({ error: 'Invalid workspace request.' }, 405, cors)
	const body = await request.json().catch(() => null) as { license?: unknown } | null
	const license = typeof body?.license === 'string' ? body.license.trim() : ''
	if (!license || license.length > 8192) {
		return jsonResponse({ error: 'Invalid tldraw license.' }, 400, cors)
	}
	const encrypted = await encryptLicense(env.BOARD_SYNC_ENCRYPTION_KEY, key, license)
	await env.BUCKET.put(key, encrypted)
	logEvent('workspace.license_updated', {})
	return jsonResponse({ license }, 200, cors)
}

const revisionKey = (key: string, rev: string) => `${key}/revisions/${encodeURIComponent(rev)}`

async function storeBoard(
	bucket: R2Bucket,
	key: string,
	raw: string,
	revision: string | null,
	cors: Headers,
): Promise<Response> {
	const staleBoard = () => jsonResponse({ error: 'A newer cloud revision exists. Your edits are still local.' }, 409, cors)
	const local = JSON.parse(raw) as BoardPayload
	for (let attempt = 0; attempt < 3; attempt += 1) {
		const current = await bucket.get(key)
		const currentRaw = current ? await current.text() : null
		let merged: BoardPayload = local
		let localRev: string | undefined

		if (current && currentRaw && revision !== current.etag) {
			const remote = JSON.parse(currentRaw) as BoardPayload
			if (equalValue(comparableBoard(local), comparableBoard(remote))) {
				return jsonResponse({ rev: current.etag }, 200, cors)
			}
			const base = revision ? await bucket.get(revisionKey(key, revision)) : null
			if (!base) return staleBoard()
			const mergedResult = mergeBoardSnapshots(await base.json() as BoardPayload, local, remote)
			if (!mergedResult) return staleBoard()
			merged = mergedResult
			if (!equalValue(comparableBoard(merged), comparableBoard(local))) {
				localRev = await sha256Hex(raw)
				await bucket.put(revisionKey(key, localRev), raw, {
					onlyIf: new Headers({ 'If-None-Match': '*' }),
				})
			}
			if (equalValue(comparableBoard(merged), comparableBoard(remote))) {
				return jsonResponse({ rev: current.etag, localRev, name: merged.manifest.name }, 200, cors)
			}
		} else if (!current && revision) {
			return staleBoard()
		}

		if (current && currentRaw === raw) return jsonResponse({ rev: current.etag }, 200, cors)
		if (current && currentRaw !== null) {
			await bucket.put(revisionKey(key, current.etag), currentRaw, {
				onlyIf: new Headers({ 'If-None-Match': '*' }),
			})
		}
		const object = await bucket.put(key, merged === local ? raw : JSON.stringify(merged), {
			onlyIf: new Headers(current ? { 'If-Match': current.httpEtag } : { 'If-None-Match': '*' }),
			customMetadata: { name: merged.manifest.name.slice(0, 240) },
		})
		if (object) {
			return jsonResponse({ rev: object.etag, localRev, name: merged.manifest.name }, 200, cors)
		}
	}
	return jsonResponse({ error: 'Cloud board changed during sync. Try again shortly.' }, 503, cors)
}

async function deleteR2Prefix(bucket: R2Bucket, prefix: string): Promise<number> {
	let deleted = 0
	let cursor: string | undefined
	do {
		const page = await bucket.list({ prefix, cursor })
		const keys = page.objects.map((o) => o.key)
		if (keys.length > 0) {
			await bucket.delete(keys)
			deleted += keys.length
		}
		cursor = page.truncated ? page.cursor : undefined
	} while (cursor)
	return deleted
}

async function purgeBoardData(bucket: R2Bucket, root: string, boardId: string): Promise<void> {
	await bucket.delete(`${root}boards/${boardId}`)
	await bucket.delete(`${root}covers/${boardId}`)
	await deleteR2Prefix(bucket, `${root}boards/${boardId}/revisions/`)
	await deleteR2Prefix(bucket, `${root}versions/${boardId}/`)
}

async function runWorkspaceGarbageCollection(
	bucket: R2Bucket,
	workspace: DurableObjectStub<WorkspaceDO>,
	root = OWNER_WORKSPACE_ROOT,
): Promise<{ expiredBoardsPurged: number; orphanMediaDeleted: number; orphanPreviewsDeleted: number }> {
	const now = Date.now()
	// 1. Purge expired 30-day Trash boards first.
	const expiredIds = await workspace.listExpiredTrashIds(now)
	for (const boardId of expiredIds) {
		await purgeBoardData(bucket, root, boardId)
		await workspace.removeTrashEntry(boardId)
	}

	// 2. Collect all media hashes referenced by active boards, remaining Trash boards, and synced named versions.
	const referencedHashes = new Set<string>()
	const collectHashesFromKey = async (key: string) => {
		const obj = await bucket.get(key)
		if (!obj) return
		try {
			const data = await obj.json() as { hashes?: unknown }
			if (Array.isArray(data.hashes)) {
				for (const h of data.hashes) {
					if (typeof h === 'string' && MEDIA_HASH.test(h)) referencedHashes.add(h)
				}
			}
		} catch {
			// Skip unreadable JSON safely.
		}
	}

	let cursor: string | undefined
	do {
		const page = await bucket.list({ prefix: `${root}boards/`, cursor })
		for (const item of page.objects) {
			const suffix = item.key.slice(`${root}boards/`.length)
			if (BOARD_ID.test(suffix)) await collectHashesFromKey(item.key)
		}
		cursor = page.truncated ? page.cursor : undefined
	} while (cursor)

	cursor = undefined
	do {
		const page = await bucket.list({ prefix: `${root}versions/`, cursor })
		for (const item of page.objects) {
			if (item.key.endsWith('.json')) await collectHashesFromKey(item.key)
		}
		cursor = page.truncated ? page.cursor : undefined
	} while (cursor)

	// 3. Delete unreferenced originals & previews older than 24h grace window.
	let orphanMediaDeleted = 0
	const cutoff = now - ORPHAN_MEDIA_GRACE_MS
	cursor = undefined
	do {
		const page = await bucket.list({ prefix: `${root}media/`, cursor })
		const staleKeys: string[] = []
		for (const item of page.objects) {
			const hash = item.key.slice(`${root}media/`.length)
			if (!MEDIA_HASH.test(hash)) continue
			if (referencedHashes.has(hash)) continue
			if (item.uploaded.getTime() < cutoff) staleKeys.push(item.key)
		}
		if (staleKeys.length > 0) {
			await bucket.delete(staleKeys)
			orphanMediaDeleted += staleKeys.length
		}
		cursor = page.truncated ? page.cursor : undefined
	} while (cursor)

	let orphanPreviewsDeleted = 0
	cursor = undefined
	do {
		const page = await bucket.list({ prefix: `${root}previews/`, cursor })
		const staleKeys: string[] = []
		for (const item of page.objects) {
			const rest = item.key.slice(`${root}previews/`.length)
			const hash = rest.split('/')[0] ?? ''
			if (!MEDIA_HASH.test(hash)) continue
			if (referencedHashes.has(hash)) continue
			if (item.uploaded.getTime() < cutoff) staleKeys.push(item.key)
		}
		if (staleKeys.length > 0) {
			await bucket.delete(staleKeys)
			orphanPreviewsDeleted += staleKeys.length
		}
		cursor = page.truncated ? page.cursor : undefined
	} while (cursor)

	logEvent('workspace.gc', {
		expiredBoardsPurged: expiredIds.length,
		orphanMediaDeleted,
		orphanPreviewsDeleted,
		referencedCount: referencedHashes.size,
	})
	return {
		expiredBoardsPurged: expiredIds.length,
		orphanMediaDeleted,
		orphanPreviewsDeleted,
	}
}

async function handleWorkspace(
	request: Request,
	env: WorkerEnv,
	ctx: ExecutionContext,
	url: URL,
	workspace: DurableObjectStub<WorkspaceDO>,
	cors: Headers,
): Promise<Response> {
	const segments = url.pathname.slice(WORKSPACE_PREFIX.length).split('/').filter(Boolean)
	const [kind, id, sub, subId] = segments

	// WebSocket live room upgrade: supports cookie auth OR short-lived single-use ?ticket= for Tauri desktop.
	if (kind === 'boards' && id && BOARD_ID.test(id) && sub === 'live' && !subId && request.method === 'GET') {
		let authorized = false
		const principal = await resolvePrincipal(request, url, workspace)
		if (principal) {
			authorized = true
		} else {
			const ticket = url.searchParams.get('ticket') ?? ''
			if (ticket) authorized = await workspace.consumeWsTicket(ticket, id)
		}
		if (!authorized) return jsonResponse({ error: 'Unauthorized live session.' }, 401, cors)
		const room = ctx.exports.BoardRoomDO.getByName(id)
		return room.fetch(request)
	}

	const principal = await resolvePrincipal(request, url, workspace)
	if (!principal) return jsonResponse({ error: 'Sign into Board to sync.' }, 401, cors)
	if (!env.BUCKET) return jsonResponse({ error: 'Board cloud storage is unavailable.' }, 503, cors)
	if (!isSameOriginMutationAllowed(request, url, principal.transport)) {
		return jsonResponse({ error: 'Invalid workspace request.' }, 403, cors)
	}

	const root = principal.workspaceRoot

	if (kind === 'license' && !id) {
		return handleLicenseRequest(request, env, `${root}license`, cors)
	}

	// Mint a short-lived WS ticket so Tauri desktop (Bearer auth) can connect to BoardRoomDO WebSockets.
	if (kind === 'boards' && id && BOARD_ID.test(id) && sub === 'ws-ticket' && !subId && request.method === 'POST') {
		const ticket = await workspace.createWsTicket(id, principal.session?.id ?? 'legacy')
		return jsonResponse({ ticket }, 200, cors)
	}

	// --- Preview tiers (Milestone 2): /api/workspace/previews/<sha256>/<sm|md> ---
	if (kind === 'previews' && id && MEDIA_HASH.test(id) && sub && PREVIEW_TIER.test(sub) && !subId) {
		const previewKey = `${root}previews/${id}/${sub}.jpg`
		if (request.method === 'GET' || request.method === 'HEAD') {
			const object = request.method === 'HEAD' ? await env.BUCKET.head(previewKey) : await env.BUCKET.get(previewKey)
			const headers = new Headers(cors)
			headers.set('ETag', object?.httpEtag ?? '')
			headers.set('Cache-Control', 'private, max-age=31536000, immutable')
			headers.set('Content-Type', 'image/jpeg')
			const body = request.method === 'HEAD' ? null : (object as R2ObjectBody | null)?.body ?? null
			return new Response(body, { status: object ? 200 : 404, headers })
		}
		if (request.method === 'PUT') {
			if (!request.body) return jsonResponse({ error: 'Preview upload is empty.' }, 400, cors)
			await env.BUCKET.put(previewKey, request.body, {
				onlyIf: new Headers({ 'If-None-Match': '*' }),
				httpMetadata: { contentType: 'image/jpeg' },
			})
			return jsonResponse({ saved: true }, 200, cors)
		}
		return jsonResponse({ error: 'Method not allowed.' }, 405, cors)
	}

	// --- Synced 30-day Trash (Milestone 4) ---
	if (kind === 'trash' && !id && request.method === 'GET') {
		const trash = await workspace.listTrashedBoards()
		return jsonResponse({ trash }, 200, cors)
	}
	if (kind === 'trash' && id && BOARD_ID.test(id) && sub === 'restore' && !subId && request.method === 'POST') {
		const restored = await workspace.restoreTrashedBoard(id)
		return jsonResponse({ restored }, restored ? 200 : 404, cors)
	}
	if (kind === 'trash' && id && BOARD_ID.test(id) && !sub && request.method === 'DELETE') {
		await purgeBoardData(env.BUCKET, root, id)
		await workspace.removeTrashEntry(id)
		return jsonResponse({ deleted: true }, 200, cors)
	}

	// --- Orphan media & expired Trash GC trigger (Milestone 4) ---
	if (kind === 'gc' && !id && request.method === 'POST') {
		const result = await runWorkspaceGarbageCollection(env.BUCKET, workspace, root)
		return jsonResponse(result, 200, cors)
	}

	// --- Board cover thumbnail: /api/workspace/boards/<id>/cover ---
	if (kind === 'boards' && id && BOARD_ID.test(id) && sub === 'cover' && !subId) {
		const coverKey = `${root}covers/${id}`
		if (request.method === 'GET' || request.method === 'HEAD') {
			const object = request.method === 'HEAD' ? await env.BUCKET.head(coverKey) : await env.BUCKET.get(coverKey)
			const headers = new Headers(cors)
			headers.set('ETag', object?.httpEtag ?? '')
			headers.set('Board-Revision', object?.etag ?? '')
			headers.set('Cache-Control', 'private, no-cache')
			headers.set('Content-Type', object?.httpMetadata?.contentType || 'image/webp')
			if (object?.customMetadata?.background) {
				headers.set('X-Board-Background', object.customMetadata.background)
			}
			const body = request.method === 'HEAD' ? null : (object as R2ObjectBody | null)?.body ?? null
			return new Response(body, { status: object ? 200 : 404, headers })
		}
		if (request.method === 'PUT') {
			const contentType = (request.headers.get('Content-Type') || 'image/webp').split(';')[0].trim().toLowerCase()
			if (contentType !== 'image/webp' && contentType !== 'image/jpeg' && contentType !== 'image/png') {
				return jsonResponse({ error: 'Unsupported cover image type.' }, 415, cors)
			}
			const rawBytes = await request.arrayBuffer()
			if (rawBytes.byteLength === 0 || rawBytes.byteLength > 512 * 1024) {
				return jsonResponse({ error: 'Cover image must be between 1 byte and 512 KB.' }, 400, cors)
			}
			const rawBg = (request.headers.get('X-Board-Background') || '#f6f6f4').trim()
			const background = /^#[0-9a-fA-F]{3,8}$/.test(rawBg) ? rawBg : '#f6f6f4'
			const stored = await env.BUCKET.put(coverKey, rawBytes, {
				httpMetadata: { contentType },
				customMetadata: { background },
			})
			return jsonResponse({ saved: true, rev: stored?.etag ?? '' }, 200, cors)
		}
		if (request.method === 'DELETE') {
			await env.BUCKET.delete(coverKey)
			return jsonResponse({ deleted: true }, 200, cors)
		}
		return jsonResponse({ error: 'Method not allowed.' }, 405, cors)
	}

	// --- Named version snapshots (Milestone 4): /api/workspace/boards/<id>/versions[/<versionId>] ---
	if (kind === 'boards' && id && BOARD_ID.test(id) && sub === 'versions') {
		const versionPrefix = `${root}versions/${id}/`
		if (!subId && request.method === 'GET') {
			const versions: Array<{
				id: string
				name: string
				createdAt: number
				shapeCount: number
				pageCount: number
				summary?: string
				detail?: string
				thumbAssetId?: string
			}> = []
			let cursor: string | undefined
			do {
				const page = await env.BUCKET.list({
					prefix: versionPrefix,
					include: ['customMetadata'],
					cursor,
				})
				for (const item of page.objects) {
					if (!item.key.endsWith('.json')) continue
					const vId = item.key.slice(versionPrefix.length, -'.json'.length)
					if (!VERSION_ID.test(vId)) continue
					const m = item.customMetadata ?? {}
					versions.push({
						id: vId,
						name: m.name || 'Named version',
						createdAt: Number(m.createdAt || item.uploaded.getTime()),
						shapeCount: Number(m.shapeCount || 0),
						pageCount: Number(m.pageCount || 1),
						summary: m.summary || undefined,
						detail: m.detail || undefined,
						thumbAssetId: m.thumbAssetId || undefined,
					})
				}
				cursor = page.truncated ? page.cursor : undefined
			} while (cursor)
			versions.sort((a, b) => b.createdAt - a.createdAt)
			return jsonResponse({ versions }, 200, cors)
		}
		if (subId && VERSION_ID.test(subId)) {
			const vKey = `${versionPrefix}${subId}.json`
			if (request.method === 'GET') {
				const obj = await env.BUCKET.get(vKey)
				if (!obj) return jsonResponse({ error: 'Version not found.' }, 404, cors)
				const headers = new Headers(cors)
				headers.set('Content-Type', 'application/json; charset=utf-8')
				headers.set('Cache-Control', 'private, no-store')
				return new Response(obj.body, { status: 200, headers })
			}
			if (request.method === 'PUT') {
				const raw = await request.text()
				let body: {
					summary?: {
						id?: string
						name?: string
						createdAt?: number
						shapeCount?: number
						pageCount?: number
						summary?: string
						detail?: string
						thumbAssetId?: string
					}
					hashes?: string[]
				}
				try {
					body = JSON.parse(raw)
				} catch {
					return jsonResponse({ error: 'Invalid version JSON.' }, 400, cors)
				}
				const hashes = Array.isArray(body.hashes) ? body.hashes : []
				if (!hashes.every((h) => typeof h === 'string' && MEDIA_HASH.test(h))) {
					return jsonResponse({ error: 'Invalid version media hashes.' }, 400, cors)
				}
				const s = body.summary ?? {}
				await env.BUCKET.put(vKey, raw, {
					customMetadata: {
						name: String(s.name ?? 'Named version').slice(0, 160),
						createdAt: String(Number(s.createdAt) || Date.now()),
						shapeCount: String(Number(s.shapeCount) || 0),
						pageCount: String(Number(s.pageCount) || 1),
						summary: String(s.summary ?? '').slice(0, 160),
						detail: String(s.detail ?? '').slice(0, 160),
						thumbAssetId: String(s.thumbAssetId ?? '').slice(0, 160),
					},
				})
				return jsonResponse({ saved: true, id: subId }, 200, cors)
			}
			if (request.method === 'DELETE') {
				await env.BUCKET.delete(vKey)
				return jsonResponse({ deleted: true }, 200, cors)
			}
		}
		return jsonResponse({ error: 'Unknown version route.' }, 404, cors)
	}

	// --- Board listing (excludes 30-day trashed boards, returns trashedIds and cover metadata) ---
	if (kind === 'boards' && !id && request.method === 'GET') {
		const [trashed, covers] = await Promise.all([
			workspace.listTrashedBoards(),
			(async () => {
				const map = new Map<string, { rev: string; background?: string }>()
				let c: string | undefined
				do {
					const page = await env.BUCKET.list({
						prefix: `${root}covers/`,
						include: ['customMetadata'],
						cursor: c,
					})
					for (const item of page.objects) {
						const boardId = item.key.slice(`${root}covers/`.length)
						if (BOARD_ID.test(boardId)) {
							map.set(boardId, { rev: item.etag, background: item.customMetadata?.background })
						}
					}
					c = page.truncated ? page.cursor : undefined
				} while (c)
				return map
			})(),
		])
		const trashedSet = new Set(trashed.map((t) => t.id))
		const boards: Array<{ id: string; rev: string; name: string; coverRev?: string; coverBackground?: string }> = []
		let cursor: string | undefined
		do {
			const page = await env.BUCKET.list({
				prefix: `${root}boards/`,
				include: ['customMetadata'],
				cursor,
			})
			for (const item of page.objects) {
				const boardId = item.key.slice(`${root}boards/`.length)
				if (BOARD_ID.test(boardId) && item.customMetadata?.name && !trashedSet.has(boardId)) {
					const cover = covers.get(boardId)
					boards.push({
						id: boardId,
						rev: item.etag,
						name: item.customMetadata.name,
						...(cover ? { coverRev: cover.rev, coverBackground: cover.background } : {}),
					})
				}
			}
			cursor = page.truncated ? page.cursor : undefined
		} while (cursor)
		return jsonResponse({ boards, trashedIds: [...trashedSet] }, 200, cors)
	}

	// --- Move board to 30-day Trash ---
	if (kind === 'boards' && id && BOARD_ID.test(id) && !sub && request.method === 'DELETE') {
		const existing = await env.BUCKET.head(`${root}boards/${id}`)
		const fallbackName = url.searchParams.get('name') || existing?.customMetadata?.name || 'Untitled board'
		const trashed = await workspace.trashBoard(id, fallbackName)
		logEvent('workspace.board_trashed', { boardId: id })
		return jsonResponse({ trashed }, 200, cors)
	}

	if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'PUT') {
		return jsonResponse({ error: 'Method not allowed.' }, 405, cors)
	}

	if (sub || !id || !((kind === 'boards' && BOARD_ID.test(id)) || (kind === 'media' && MEDIA_HASH.test(id)))) {
		return jsonResponse({ error: 'Unknown workspace file.' }, 404, cors)
	}

	const key = `${root}${kind}/${id}`
	if (request.method === 'GET' || request.method === 'HEAD') {
		const object = request.method === 'HEAD' ? await env.BUCKET.head(key) : await env.BUCKET.get(key)
		const headers = new Headers(cors)
		headers.set('Board-Revision', object?.etag ?? '')
		headers.set('ETag', object?.httpEtag ?? '')
		headers.set('Cache-Control', kind === 'media' ? 'private, max-age=31536000, immutable' : 'private, no-store')
		headers.set('Content-Type', kind === 'boards' ? 'application/json' : 'application/octet-stream')
		const body = request.method === 'HEAD' ? null : (object as R2ObjectBody | null)?.body ?? null
		return new Response(body, { status: object ? 200 : 404, headers })
	}

	if (!request.body) return jsonResponse({ error: 'The workspace upload is empty.' }, 400, cors)
	if (kind === 'media') {
		// Stream original media bytes directly to R2 without buffering in Worker memory.
		await env.BUCKET.put(key, request.body, {
			onlyIf: new Headers({ 'If-None-Match': '*' }),
		})
		return jsonResponse({ saved: true }, 200, cors)
	}

	const revision = request.headers.get('Board-Base-Revision')
		?? request.headers.get('If-Match')?.replace(/^(?:W\/)?"/, '').replace(/"$/, '')
		?? null
	if (revision && !VALID_REVISION.test(revision)) {
		return jsonResponse({ error: 'Invalid workspace revision.' }, 400, cors)
	}
	const raw = await request.text()
	let parsed: Partial<BoardPayload>
	try {
		parsed = JSON.parse(raw) as Partial<BoardPayload>
	} catch {
		return jsonResponse({ error: 'Invalid workspace JSON.' }, 400, cors)
	}
	const manifest = parsed.manifest
	const hashes = parsed.hashes
	if (
		manifest?.format !== 'board-backup'
		|| typeof manifest.name !== 'string'
		|| !manifest.name.trim()
		|| !manifest.document?.store
		|| !manifest.document.schema
		|| !Array.isArray(hashes)
		|| !Array.isArray(manifest.media)
		|| hashes.length !== manifest.media.length
		|| !hashes.every((hash) => typeof hash === 'string' && MEDIA_HASH.test(hash))
	) {
		return jsonResponse({ error: 'Invalid workspace board.' }, 400, cors)
	}

	const result = await storeBoard(env.BUCKET, key, raw, revision, cors)
	if (result.ok) {
		// Notify any live WebSocket peers on this board that a new R2 revision is available.
		const clone = result.clone()
		ctx.waitUntil(
			clone.json()
				.then((body) => {
					const rev = (body as { rev?: string }).rev
					if (rev) {
						const senderId = request.headers.get('X-Board-Client-Id') ?? undefined
						return ctx.exports.BoardRoomDO.getByName(id).notifyRevision(rev, senderId)
					}
				})
				.catch(() => undefined),
		)
	}
	return result
}

export default {
	async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url)
		const cors = corsHeadersFor(request, url)

		if (request.method === 'OPTIONS' && (url.pathname.startsWith(AUTH_PREFIX) || url.pathname.startsWith(WORKSPACE_PREFIX))) {
			return new Response(null, { status: 204, headers: cors })
		}

		if (url.pathname.startsWith(AUTH_PREFIX) || url.pathname.startsWith(WORKSPACE_PREFIX)) {
			try {
				const workspace = ctx.exports.WorkspaceDO.getByName('owner')
				if (url.pathname.startsWith(AUTH_PREFIX)) {
					return await handleAuth(request, env, url, workspace, cors)
				}
				return await handleWorkspace(request, env, ctx, url, workspace, cors)
			} catch (error) {
				logEvent('worker.api_error', {
					path: url.pathname,
					method: request.method,
					message: error instanceof Error ? error.message : 'unknown',
				})
				return jsonResponse({ error: 'Board could not access cloud storage. Try again.' }, 502, cors)
			}
		}

		if (env.ASSETS) {
			return env.ASSETS.fetch(request)
		}
		return new Response('Not found', { status: 404 })
	},

	async scheduled(_controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
		if (!env.BUCKET) return
		const workspace = ctx.exports.WorkspaceDO.getByName('owner')
		ctx.waitUntil(runWorkspaceGarbageCollection(env.BUCKET, workspace, OWNER_WORKSPACE_ROOT))
	},
} satisfies ExportedHandler<WorkerEnv>
