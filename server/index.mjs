const PREFIX = '/api/workspace/'
const ID = /^[A-Za-z0-9_-]{1,160}$/
const BOARD = /^[a-f0-9-]{36}$/
const MEDIA = /^[a-f0-9]{64}$/
const encode = new TextEncoder()
const decode = new TextDecoder()
const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })

async function licenseCrypto(env) {
	return crypto.subtle.importKey('raw', Uint8Array.from(atob(env.BOARD_SYNC_ENCRYPTION_KEY), c => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

async function licenseRequest(request, env, key) {
	const object = await env.BUCKET.get(key)
	if (object) {
		const bytes = await object.arrayBuffer()
		const license = decode.decode(await crypto.subtle.decrypt({
			name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: encode.encode(key),
		}, await licenseCrypto(env), bytes.slice(12)))
		return json({ license })
	}
	if (request.method === 'GET') return json({ license: null })
	if (request.method !== 'PUT') return json({ error: 'Invalid workspace request.' }, 405)
	const { license } = await request.json()
	if (typeof license !== 'string' || !license.trim() || license.length > 8192) return json({ error: 'Invalid tldraw license.' }, 400)
	const iv = crypto.getRandomValues(new Uint8Array(12))
	const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encode.encode(key) }, await licenseCrypto(env), encode.encode(license))
	const saved = await env.BUCKET.put(key, new Blob([iv, ciphertext]), { onlyIf: new Headers({ 'If-None-Match': '*' }) })
	return saved ? json({ license }) : licenseRequest(new Request(request.url), env, key)
}

async function api(request, env, url) {
	const user = request.headers.get('oai-authenticated-user-id')
	if (!user || !ID.test(user)) return json({ error: 'Sign into Board to sync.' }, 401)
	if (!env.BUCKET || !env.BOARD_SYNC_ENCRYPTION_KEY) return json({ error: 'Board cloud storage is unavailable.' }, 503)
	if (request.method !== 'GET' && request.method !== 'HEAD' &&
		(request.method !== 'PUT' || request.headers.get('Origin') !== url.origin)) {
		return json({ error: 'Invalid workspace request.' }, 403)
	}
	const root = 'workspace/' + user + '/'
	const [kind, id, extra] = url.pathname.slice(PREFIX.length).split('/')
	if (kind === 'license' && !id) return licenseRequest(request, env, root + 'license')

	if (kind === 'boards' && !id && request.method === 'GET') {
		const boards = []
		let cursor
		do {
			const page = await env.BUCKET.list({ prefix: root + 'boards/', include: ['customMetadata'], cursor })
			for (const item of page.objects) {
				const id = item.key.slice((root + 'boards/').length)
				if (BOARD.test(id) && item.customMetadata?.name) boards.push({ id, rev: item.etag, name: item.customMetadata.name })
			}
			cursor = page.truncated ? page.cursor : undefined
		} while (cursor)
		return json({ boards })
	}

	if (extra || !id || !(kind === 'boards' && BOARD.test(id) || kind === 'media' && MEDIA.test(id))) {
		return json({ error: 'Unknown workspace file.' }, 404)
	}
	const key = root + kind + '/' + id
	if (request.method === 'GET' || request.method === 'HEAD') {
		const object = request.method === 'HEAD' ? await env.BUCKET.head(key) : await env.BUCKET.get(key)
		const headers = { ETag: object?.httpEtag ?? '', 'Cache-Control': 'private, no-store', 'Content-Type': kind === 'boards' ? 'application/json' : 'application/octet-stream' }
		return new Response(object?.body ?? null, { status: object ? 200 : 404, headers })
	}
	if (!request.body) return json({ error: 'The workspace upload is empty.' }, 400)
	const match = request.headers.get('If-Match')
	const onlyIf = new Headers(match && kind === 'boards' ? { 'If-Match': match } : { 'If-None-Match': '*' })
	let customMetadata
	let data = request.body
	if (kind === 'boards') {
		const raw = await request.text()
		const { manifest, hashes } = JSON.parse(raw)
		if (manifest?.format !== 'board-backup' || typeof manifest.name !== 'string' || !manifest.name.trim() ||
			!Array.isArray(hashes) || !Array.isArray(manifest.media) || hashes.length !== manifest.media.length ||
			!hashes.every(hash => typeof hash === 'string' && MEDIA.test(hash))) return json({ error: 'Invalid workspace board.' }, 400)
		customMetadata = { name: manifest.name.slice(0, 240) }
		data = raw
	}
	const object = await env.BUCKET.put(key, data, { onlyIf, customMetadata })
	if (!object) {
		if (kind === 'media') return json({ exists: true })
		const current = await env.BUCKET.get(key)
		if (current && await current.text() === data) return json({ rev: current.etag })
		return json({ error: 'A newer cloud revision exists. Your edits are still local.' }, 409)
	}
	return json({ rev: object.etag })
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url)
		if (url.pathname.startsWith(PREFIX)) {
			try { return await api(request, env, url) }
			catch { return json({ error: 'Board could not access cloud storage. Try again.' }, 502) }
		}
		const asset = staticAssets[url.pathname === '/' ? '/index.html' : url.pathname]
		if (!Array.isArray(asset)) return new Response('Not found', { status: 404 })
		return new Response(Uint8Array.from(atob(asset[1]), c => c.charCodeAt(0)), {
			headers: { 'Content-Type': asset[0], 'Cache-Control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' },
		})
	},
}
