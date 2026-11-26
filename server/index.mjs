const PREFIX = '/api/dropbox/'
const SCOPES = 'files.metadata.read files.content.read files.content.write'
const ID = /^[A-Za-z0-9_-]{1,160}$/
const FILE = /^\/(?:[a-f0-9-]{36}\.board\.json|[a-f0-9]{64}\.media)$/
const ROUTES = new Set(['list_folder', 'list_folder/continue', 'get_metadata', 'download', 'upload'])
const encode = new TextEncoder()
const decode = new TextDecoder()
const cache = new Map()

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
const url64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const random = () => url64(crypto.getRandomValues(new Uint8Array(32)))
const tokenRequest = (params) => fetch('https://api.dropboxapi.com/oauth2/token', {
	method: 'POST',
	headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
	body: new URLSearchParams(params).toString(),
	redirect: 'manual',
})

async function encryptionKey(env) {
	return crypto.subtle.importKey('raw', Uint8Array.from(atob(env.BOARD_SYNC_ENCRYPTION_KEY), c => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

async function putPrivate(env, key, value) {
	const iv = crypto.getRandomValues(new Uint8Array(12))
	const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encode.encode(key) }, await encryptionKey(env), encode.encode(JSON.stringify(value)))
	await env.BUCKET.put(key, new Blob([iv, ciphertext]))
}

async function getPrivate(env, key) {
	const object = await env.BUCKET.get(key)
	if (!object) return null
	const data = await object.arrayBuffer()
	return JSON.parse(decode.decode(await crypto.subtle.decrypt({
		name: 'AES-GCM', iv: data.slice(0, 12), additionalData: encode.encode(key),
	}, await encryptionKey(env), data.slice(12))))
}

async function accessToken(connection, cacheKey) {
	const existing = cache.get(cacheKey)
	if (existing && existing.refreshToken === connection.refreshToken && existing.expires > Date.now()) return existing.token
	const response = await tokenRequest({ grant_type: 'refresh_token', refresh_token: connection.refreshToken, client_id: connection.appKey })
	if (!response.ok) return null
	const value = await response.json()
	if (typeof value.access_token !== 'string' || !Number.isFinite(value.expires_in)) return null
	if (cache.size >= 32) cache.clear()
	cache.set(cacheKey, { refreshToken: connection.refreshToken, token: value.access_token, expires: Date.now() + Math.max(0, value.expires_in - 60) * 1000 })
	return value.access_token
}

function filesRequest(route, token, args, body) {
	const content = route === 'upload'
	const headers = new Headers({ Authorization: 'Bearer ' + token })
	if (body || !content) headers.set('Content-Type', body ? 'application/octet-stream' : 'application/json')
	const host = content ? 'content.dropboxapi.com' : 'api.dropboxapi.com'
	const target = new URL(`https://${host}/2/files/${route}`)
	if (content) target.searchParams.set('arg', JSON.stringify(args))
	return fetch(target.href, {
		method: 'POST',
		headers, body: body ?? (content ? undefined : JSON.stringify(args)), redirect: 'manual',
	})
}

function trustedDownloadUrl(value) {
	const url = new URL(value)
	if (url.protocol !== 'https:' || url.username || url.password || url.port ||
		!(url.hostname === 'dropboxusercontent.com' || url.hostname.endsWith('.dropboxusercontent.com'))) {
		throw new Error('Untrusted Dropbox download URL')
	}
	return url
}

async function downloadFile(token, args) {
	const result = await filesRequest('get_temporary_link', token, { path: args.path })
	if (!result.ok) return result
	const { link, metadata } = await result.json()
	if (typeof link !== 'string' || typeof metadata?.rev !== 'string') throw new Error('Invalid Dropbox download metadata')
	let url = trustedDownloadUrl(link)
	for (let redirects = 0; redirects < 3; redirects++) {
		const file = await fetch(url.href, { redirect: 'manual' })
		if (file.status >= 300 && file.status < 400) {
			url = trustedDownloadUrl(new URL(file.headers.get('Location'), url).href)
			continue
		}
		if (!file.ok) return file
		return new Response(file.body, { headers: {
			'Content-Type': file.headers.get('Content-Type') ?? 'application/octet-stream',
			'Dropbox-API-Result': JSON.stringify({ rev: metadata.rev }),
		} })
	}
	throw new Error('Too many Dropbox download redirects')
}

async function api(request, env, url) {
	if (url.pathname === PREFIX + 'health' && request.method === 'GET') {
		if (!env.BUCKET || !env.BOARD_SYNC_ENCRYPTION_KEY) return json({ storage: 'unavailable' }, 503)
		const key = 'dropbox/health/' + random()
		let storage = 'unavailable'
		let oauth = 'unreachable'
		try {
			await putPrivate(env, key, { healthy: true })
			if ((await getPrivate(env, key))?.healthy) storage = 'ok'
			await env.BUCKET.delete(key)
		} catch { /* Only return a coarse health status. */ }
		try {
			const response = await tokenRequest({ grant_type: 'authorization_code', code: 'invalid', client_id: 'invalid' })
			oauth = String(response.status)
		} catch { /* No request details or credentials in the result. */ }
		let files = 'unreachable'
		let download = 'unreachable'
		try {
			const response = await filesRequest('list_folder', 'invalid', { path: '' })
			files = String(response.status)
		} catch { /* No request details or credentials in the result. */ }
		try {
			const response = await downloadFile('invalid', { path: '/00000000-0000-0000-0000-000000000000.board.json' })
			download = String(response.status)
		} catch { /* No request details or credentials in the result. */ }
		return json({ storage, oauth, files, download })
	}
	const user = request.headers.get('oai-authenticated-user-id')
	if (!user || !ID.test(user)) return json({ error: 'Sign into Board first.' }, 401)
	if (!env.BUCKET || !env.BOARD_SYNC_ENCRYPTION_KEY) return json({ error: 'Dropbox account storage is unavailable.' }, 503)
	const connectionKey = 'dropbox/account/' + user
	const endpoint = url.pathname.slice(PREFIX.length)
	const redirectUri = url.origin + '/'
	if (request.method === 'GET' && endpoint === 'status') {
		const connection = await getPrivate(env, connectionKey)
		return json({ accountId: connection?.accountId ?? null, appKey: connection?.appKey ?? null })
	}
	if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin) {
		return json({ error: 'Invalid Dropbox request.' }, 403)
	}
	if (endpoint === 'connect') {
		const { key } = await request.json()
		if (typeof key !== 'string' || !ID.test(key)) return json({ error: 'Enter a valid Dropbox App Key.' }, 400)
		const verifier = random()
		const state = random()
		const challenge = url64(new Uint8Array(await crypto.subtle.digest('SHA-256', encode.encode(verifier))))
		await putPrivate(env, 'dropbox/pending/' + user, { key, verifier, state, expires: Date.now() + 10 * 60 * 1000 })
		const params = new URLSearchParams({
			client_id: key, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256',
			state, redirect_uri: redirectUri, scope: SCOPES, token_access_type: 'offline',
		})
		return json({ authorize: 'https://www.dropbox.com/oauth2/authorize?' + params })
	}
	if (endpoint === 'finish') {
		const { code, state } = await request.json()
		const pendingKey = 'dropbox/pending/' + user
		let pending
		try { pending = await getPrivate(env, pendingKey) }
		catch { return json({ error: 'Board could not read the pending Dropbox authorization.' }, 502) }
		if (!pending || pending.state !== state || pending.expires < Date.now() || typeof code !== 'string') {
			return json({ error: 'Dropbox authorization expired or could not be verified.' }, 400)
		}
		let response
		try {
			response = await tokenRequest({ code, client_id: pending.key, code_verifier: pending.verifier, grant_type: 'authorization_code', redirect_uri: redirectUri })
		} catch {
			return json({ error: 'The Board server could not reach Dropbox to finish authorization.' }, 502)
		}
		if (!response.ok) return json({ error: `Dropbox rejected authorization (HTTP ${response.status}). Connect again.` }, 400)
		let value
		try { value = await response.json() }
		catch { return json({ error: 'Dropbox returned an unreadable authorization response.' }, 502) }
		if (typeof value.refresh_token !== 'string' || typeof value.account_id !== 'string') {
			return json({ error: 'Dropbox did not grant persistent access. Connect again.' }, 400)
		}
		try {
			await putPrivate(env, connectionKey, { appKey: pending.key, accountId: value.account_id, refreshToken: value.refresh_token })
		} catch {
			return json({ error: 'Dropbox authorized Board, but Board could not save the connection.' }, 502)
		}
		try { await env.BUCKET.delete(pendingKey) } catch { /* The single-use code has already been redeemed. */ }
		return json({ accountId: value.account_id })
	}

	const route = endpoint.startsWith('files/') ? endpoint.slice(6) : ''
	if (!ROUTES.has(route)) return json({ error: 'Unknown Dropbox route.' }, 404)
	const connection = await getPrivate(env, connectionKey)
	if (!connection) return json({ error: 'Connect Dropbox to continue.' }, 401)
	const body = route === 'upload' ? request.body : undefined
	const args = JSON.parse(request.headers.get('Board-Dropbox-Args') ?? '{}')
	const valid = route === 'list_folder' ? args.path === ''
		: route === 'list_folder/continue' ? typeof args.cursor === 'string' && args.cursor.length < 8192
		: typeof args.path === 'string' && FILE.test(args.path)
	if (!valid) return json({ error: 'Invalid Board file path.' }, 400)
	let token
	try { token = await accessToken(connection, connectionKey) }
	catch { return json({ error: 'Board could not renew its Dropbox connection.' }, 502) }
	if (!token) return json({ error: 'Dropbox authorization expired. Reconnect Dropbox.' }, 401)
	let response
	try { response = route === 'download' ? await downloadFile(token, args) : await filesRequest(route, token, args, body) }
	catch { return json({ error: 'Board could not reach Dropbox to sync files.' }, 502) }
	if (response.status >= 300 && response.status < 400) {
		return json({ error: 'Dropbox redirected the sync request unexpectedly.' }, 502)
	}
	if (response.status === 401) cache.delete(connectionKey)
	if (response.status === 400) {
		const action = route === 'download' ? 'download the board file' : route === 'upload' ? 'upload the board file' : 'read the board list'
		return json({ error: `Dropbox rejected the request to ${action} (HTTP 400).` }, 400)
	}
	const out = new Headers({ 'Cache-Control': 'no-store' })
	for (const name of ['Content-Type', 'Dropbox-API-Result']) {
		const value = response.headers.get(name)
		if (value) out.set(name, value)
	}
	return new Response(response.body, { status: response.status, headers: out })
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url)
		if (url.pathname.startsWith(PREFIX)) {
			try { return await api(request, env, url) }
			catch { return json({ error: 'Board could not reach Dropbox. Try again.' }, 502) }
		}
		const asset = staticAssets[url.pathname === '/' ? '/index.html' : url.pathname]
		if (!Array.isArray(asset)) return new Response('Not found', { status: 404 })
		return new Response(Uint8Array.from(atob(asset[1]), c => c.charCodeAt(0)), {
			headers: { 'Content-Type': asset[0], 'Cache-Control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' },
		})
	},
}
