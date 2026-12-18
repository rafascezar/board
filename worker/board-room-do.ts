import { DurableObject } from 'cloudflare:workers'
import type { WorkerEnv } from './types'

interface LivePatchMessage {
	type: 'patch'
	clientId: string
	added?: unknown[]
	updated?: unknown[]
	removed?: string[]
}

interface LiveRevMessage {
	type: 'rev'
	clientId: string
	rev: string
}

interface LivePingMessage {
	type: 'ping'
}

type IncomingLiveMessage = LivePatchMessage | LiveRevMessage | LivePingMessage

export class BoardRoomDO extends DurableObject<WorkerEnv> {
	constructor(ctx: DurableObjectState, env: WorkerEnv) {
		super(ctx, env)
		ctx.blockConcurrencyWhile(async () => {
			this.ctx.storage.sql.exec(`
				CREATE TABLE IF NOT EXISTS room_state (
					id INTEGER PRIMARY KEY CHECK (id = 1),
					seq INTEGER NOT NULL DEFAULT 0,
					last_rev TEXT
				);
				INSERT OR IGNORE INTO room_state (id, seq, last_rev) VALUES (1, 0, NULL);
			`)
		})
	}

	private nextSeq(): number {
		const row = this.ctx.storage.sql
			.exec<{ seq: number }>('UPDATE room_state SET seq = seq + 1 WHERE id = 1 RETURNING seq')
			.one()
		return Number(row.seq)
	}

	private getState(): { seq: number; lastRev: string | null } {
		const row = this.ctx.storage.sql
			.exec<{ seq: number; last_rev: string | null }>('SELECT seq, last_rev FROM room_state WHERE id = 1')
			.one()
		return { seq: Number(row.seq), lastRev: row.last_rev }
	}

	private broadcast(payload: string, excludeSocket?: WebSocket, excludeClientId?: string) {
		for (const ws of this.ctx.getWebSockets()) {
			if (ws === excludeSocket) continue
			if (excludeClientId && this.ctx.getTags(ws).includes(excludeClientId)) continue
			try {
				ws.send(payload)
			} catch {
				// Ignore broken sockets; Cloudflare cleans them up via webSocketClose/webSocketError.
			}
		}
	}

	async fetch(request: Request): Promise<Response> {
		if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
			return new Response('Expected WebSocket upgrade.', { status: 426 })
		}
		const url = new URL(request.url)
		const rawClientId = url.searchParams.get('clientId')?.trim() || crypto.randomUUID()
		const clientId = rawClientId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || crypto.randomUUID()

		const pair = new WebSocketPair()
		const [client, server] = Object.values(pair)
		this.ctx.acceptWebSocket(server, [clientId])

		const state = this.getState()
		const peers = Math.max(0, this.ctx.getWebSockets().length - 1)
		server.send(JSON.stringify({
			type: 'connected',
			seq: state.seq,
			rev: state.lastRev,
			peers,
		}))

		return new Response(null, { status: 101, webSocket: client })
	}

	async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		if (typeof message !== 'string') return
		let parsed: IncomingLiveMessage
		try {
			parsed = JSON.parse(message) as IncomingLiveMessage
		} catch {
			return
		}

		if (parsed.type === 'ping') {
			ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }))
			return
		}

		if (parsed.type === 'patch') {
			const added = Array.isArray(parsed.added) ? parsed.added : []
			const updated = Array.isArray(parsed.updated) ? parsed.updated : []
			const removed = Array.isArray(parsed.removed)
				? parsed.removed.filter((id): id is string => typeof id === 'string')
				: []
			if (added.length === 0 && updated.length === 0 && removed.length === 0) return

			const seq = this.nextSeq()
			const senderId = typeof parsed.clientId === 'string' ? parsed.clientId : ''
			this.broadcast(
				JSON.stringify({
					type: 'patch',
					seq,
					clientId: senderId,
					added,
					updated,
					removed,
				}),
				ws,
				senderId || undefined,
			)
			return
		}

		if (parsed.type === 'rev' && typeof parsed.rev === 'string' && parsed.rev) {
			this.ctx.storage.sql.exec('UPDATE room_state SET last_rev = ? WHERE id = 1', parsed.rev)
			const senderId = typeof parsed.clientId === 'string' ? parsed.clientId : ''
			this.broadcast(
				JSON.stringify({ type: 'rev', rev: parsed.rev, clientId: senderId }),
				ws,
				senderId || undefined,
			)
		}
	}

	async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
		try {
			ws.close(code, reason)
		} catch {
			// Already closed.
		}
	}

	async webSocketError(ws: WebSocket): Promise<void> {
		try {
			ws.close(1011, 'Socket error')
		} catch {
			// Already closed.
		}
	}

	async notifyRevision(rev: string, senderClientId?: string): Promise<void> {
		if (!rev) return
		this.ctx.storage.sql.exec('UPDATE room_state SET last_rev = ? WHERE id = 1', rev)
		this.broadcast(
			JSON.stringify({ type: 'rev', rev, clientId: senderClientId ?? '' }),
			undefined,
			senderClientId || undefined,
		)
	}
}
