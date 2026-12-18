import type { Editor, TLRecord } from 'tldraw'
import { CLOUD_CLIENT_ID, createBoardWsUrl } from './workspaceSync'

export type LiveSyncStatus = 'disconnected' | 'connecting' | 'live'

interface LivePatchPayload {
	type: 'patch'
	seq?: number
	clientId?: string
	added?: TLRecord[]
	updated?: TLRecord[]
	removed?: string[]
}

interface LiveRevPayload {
	type: 'rev'
	rev?: string
	clientId?: string
}

interface LiveConnectedPayload {
	type: 'connected'
	seq?: number
	rev?: string | null
	peers?: number
}

type IncomingMessage = LivePatchPayload | LiveRevPayload | LiveConnectedPayload | { type: 'pong' }

function isPlaybackOnlyDiff(before: TLRecord, after: TLRecord): boolean {
	if (before.typeName !== 'shape' || after.typeName !== 'shape') return false
	if ((before.type !== 'image' && before.type !== 'video') || before.type !== after.type) return false
	const strip = (rec: typeof before) => {
		const props: Record<string, unknown> = { ...rec.props }
		delete props.playing
		delete props.autoplay
		delete props.time
		return { ...rec, props }
	}
	return JSON.stringify(strip(before)) === JSON.stringify(strip(after))
}

/**
 * Connects an open tldraw Editor to its Cloudflare Durable Object (`BoardRoomDO`)
 * for sub-second live record-diff sync across Desktop, Web, and Phone while
 * preserving 100% local-first IndexedDB persistence and offline safety.
 */
export function connectLiveBoardSync(params: {
	editor: Editor
	cloudBoardId: string
	onStatus?: (status: LiveSyncStatus, peers: number) => void
	onRemoteRevision?: (rev: string) => void
	onNeedDeltaPull?: () => void
}): () => void {
	const { editor, cloudBoardId, onStatus, onRemoteRevision, onNeedDeltaPull } = params
	let disposed = false
	let ws: WebSocket | null = null
	let reconnectTimer: ReturnType<typeof setTimeout> | null = null
	let pingTimer: ReturnType<typeof setInterval> | null = null
	let flushTimer: ReturnType<typeof setTimeout> | null = null
	let backoffMs = 1000
	let peers = 0

	// Coalesce rapid pointer drags (~70ms window) into clean record batches.
	const pendingAdded = new Map<string, TLRecord>()
	const pendingUpdated = new Map<string, TLRecord>()
	const pendingRemoved = new Set<string>()

	const flushPatch = () => {
		flushTimer = null
		if (disposed || !ws || ws.readyState !== WebSocket.OPEN) return
		if (pendingAdded.size === 0 && pendingUpdated.size === 0 && pendingRemoved.size === 0) return

		const payload = {
			type: 'patch',
			clientId: CLOUD_CLIENT_ID,
			added: [...pendingAdded.values()],
			updated: [...pendingUpdated.values()],
			removed: [...pendingRemoved],
		}
		pendingAdded.clear()
		pendingUpdated.clear()
		pendingRemoved.clear()

		try {
			ws.send(JSON.stringify(payload))
		} catch {
			// Socket closed mid-send; normal R2 snapshot push still reconciles.
		}
	}

	const scheduleFlush = () => {
		if (flushTimer) return
		flushTimer = setTimeout(flushPatch, 70)
	}

	const unsubscribeStore = editor.store.listen(
		({ changes }) => {
			let hasChanges = false
			for (const rec of Object.values(changes.added)) {
				pendingRemoved.delete(rec.id)
				pendingAdded.set(rec.id, rec)
				hasChanges = true
			}
			for (const [before, after] of Object.values(changes.updated)) {
				if (isPlaybackOnlyDiff(before, after)) continue
				pendingRemoved.delete(after.id)
				if (pendingAdded.has(after.id)) pendingAdded.set(after.id, after)
				else pendingUpdated.set(after.id, after)
				hasChanges = true
			}
			for (const rec of Object.values(changes.removed)) {
				pendingAdded.delete(rec.id)
				pendingUpdated.delete(rec.id)
				pendingRemoved.add(rec.id)
				hasChanges = true
			}
			if (hasChanges) scheduleFlush()
		},
		{ scope: 'document', source: 'user' },
	)

	const cleanupSocket = () => {
		if (pingTimer) {
			clearInterval(pingTimer)
			pingTimer = null
		}
		if (ws) {
			try {
				ws.close(1000, 'Closing')
			} catch {
				// Ignore close errors.
			}
			ws = null
		}
	}

	const scheduleReconnect = () => {
		if (disposed || reconnectTimer) return
		onStatus?.('disconnected', 0)
		const wait = backoffMs
		backoffMs = Math.min(15_000, backoffMs * 2)
		reconnectTimer = setTimeout(() => {
			reconnectTimer = null
			void openSocket()
		}, wait)
	}

	const openSocket = async () => {
		if (disposed) return
		cleanupSocket()
		onStatus?.('connecting', peers)

		let wsUrl: string
		try {
			wsUrl = await createBoardWsUrl(cloudBoardId)
		} catch {
			scheduleReconnect()
			return
		}
		if (disposed) return

		const socket = new WebSocket(wsUrl)
		ws = socket

		socket.onopen = () => {
			if (disposed || ws !== socket) return
			backoffMs = 1000
			onStatus?.('live', peers)
			pingTimer = setInterval(() => {
				if (socket.readyState === WebSocket.OPEN) {
					try {
						socket.send(JSON.stringify({ type: 'ping' }))
					} catch {
						// Ignore ping send errors.
					}
				}
			}, 25_000)
			if (pendingAdded.size || pendingUpdated.size || pendingRemoved.size) {
				scheduleFlush()
			}
		}

		socket.onmessage = (event) => {
			if (disposed || typeof event.data !== 'string') return
			let msg: IncomingMessage
			try {
				msg = JSON.parse(event.data) as IncomingMessage
			} catch {
				return
			}

			if (msg.type === 'connected') {
				peers = msg.peers ?? 0
				onStatus?.('live', peers)
				if (msg.rev) onRemoteRevision?.(msg.rev)
				return
			}

			if (msg.type === 'rev' && msg.rev && msg.clientId !== CLOUD_CLIENT_ID) {
				onRemoteRevision?.(msg.rev)
				return
			}

			if (msg.type === 'patch' && msg.clientId !== CLOUD_CLIENT_ID) {
				const added = Array.isArray(msg.added) ? msg.added : []
				const updated = Array.isArray(msg.updated) ? msg.updated : []
				const removed = Array.isArray(msg.removed) ? msg.removed : []
				let introducedExternalAsset = false

				const toPut: TLRecord[] = []
				for (const rec of [...added, ...updated]) {
					if (!rec || typeof rec !== 'object' || typeof rec.id !== 'string' || typeof rec.typeName !== 'string') continue
					if (editor.store.schema.types[rec.typeName]?.scope !== 'document') continue
					if (rec.typeName === 'asset' && !editor.store.has(rec.id)) {
						introducedExternalAsset = true
					}
					toPut.push(rec)
				}
				const toRemove = removed.filter((id) => editor.store.has(id as TLRecord['id']))

				if (toPut.length > 0 || toRemove.length > 0) {
					editor.store.mergeRemoteChanges(() => {
						if (toPut.length > 0) editor.store.put(toPut)
						if (toRemove.length > 0) editor.store.remove(toRemove as TLRecord['id'][])
					})
				}

				// If another device pasted/dropped a brand-new image or video, trigger a delta pull to fetch its preview/media bytes.
				if (introducedExternalAsset) {
					onNeedDeltaPull?.()
				}
			}
		}

		socket.onerror = () => {
			// onclose handles reconnect cleanly.
		}

		socket.onclose = () => {
			if (ws === socket) ws = null
			if (pingTimer) {
				clearInterval(pingTimer)
				pingTimer = null
			}
			scheduleReconnect()
		}
	}

	const onOnline = () => {
		if (!disposed && (!ws || ws.readyState !== WebSocket.OPEN)) {
			backoffMs = 1000
			if (reconnectTimer) {
				clearTimeout(reconnectTimer)
				reconnectTimer = null
			}
			void openSocket()
		}
	}
	window.addEventListener('online', onOnline)

	void openSocket()

	return () => {
		disposed = true
		window.removeEventListener('online', onOnline)
		unsubscribeStore()
		if (reconnectTimer) clearTimeout(reconnectTimer)
		if (flushTimer) clearTimeout(flushTimer)
		cleanupSocket()
		onStatus?.('disconnected', 0)
	}
}
