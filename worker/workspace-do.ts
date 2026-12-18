import { DurableObject } from 'cloudflare:workers'
import { hashPassword, randomToken, randomUserCode, sha256Hex, verifyPassword } from './crypto'
import type { AuthStateSummary, PasskeySummary, SessionInfo, StoredPasskey, WorkerEnv } from './types'

const WEB_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days
const DEVICE_SESSION_TTL_MS = 180 * 24 * 60 * 60 * 1000 // 180 days
const CHALLENGE_TTL_MS = 5 * 60 * 1000 // 5 minutes
const DEVICE_CODE_TTL_MS = 10 * 60 * 1000 // 10 minutes
const WS_TICKET_TTL_MS = 60 * 1000 // 60 seconds
const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000 // 30 days
const MAX_FAILED_ATTEMPTS = 8
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000 // 15 minutes

export class WorkspaceDO extends DurableObject<WorkerEnv> {
	constructor(ctx: DurableObjectState, env: WorkerEnv) {
		super(ctx, env)
		ctx.blockConcurrencyWhile(async () => {
			this.ctx.storage.sql.exec(`
				CREATE TABLE IF NOT EXISTS owner (
					id INTEGER PRIMARY KEY CHECK (id = 1),
					password_hash TEXT NOT NULL,
					created_at TEXT NOT NULL,
					updated_at TEXT NOT NULL
				);
				CREATE TABLE IF NOT EXISTS passkeys (
					id TEXT PRIMARY KEY,
					name TEXT NOT NULL,
					public_key_jwk TEXT NOT NULL,
					alg INTEGER NOT NULL,
					counter INTEGER NOT NULL,
					transports TEXT NOT NULL,
					created_at TEXT NOT NULL,
					last_used_at TEXT
				);
				CREATE TABLE IF NOT EXISTS challenges (
					id TEXT PRIMARY KEY,
					kind TEXT NOT NULL,
					challenge TEXT NOT NULL,
					expires_at INTEGER NOT NULL
				);
				CREATE TABLE IF NOT EXISTS sessions (
					id TEXT PRIMARY KEY,
					token_hash TEXT UNIQUE NOT NULL,
					kind TEXT NOT NULL,
					device_name TEXT NOT NULL,
					created_at TEXT NOT NULL,
					last_seen_at TEXT NOT NULL,
					expires_at INTEGER NOT NULL,
					revoked_at TEXT
				);
				CREATE TABLE IF NOT EXISTS device_codes (
					device_code_hash TEXT PRIMARY KEY,
					user_code TEXT UNIQUE NOT NULL,
					device_name TEXT NOT NULL,
					status TEXT NOT NULL,
					session_id TEXT,
					one_time_token TEXT,
					created_at INTEGER NOT NULL,
					expires_at INTEGER NOT NULL
				);
				CREATE TABLE IF NOT EXISTS login_throttle (
					id INTEGER PRIMARY KEY CHECK (id = 1),
					failed_count INTEGER NOT NULL DEFAULT 0,
					window_start INTEGER NOT NULL DEFAULT 0
				);
				CREATE TABLE IF NOT EXISTS ws_tickets (
					ticket_hash TEXT PRIMARY KEY,
					board_id TEXT NOT NULL,
					session_id TEXT NOT NULL,
					expires_at INTEGER NOT NULL
				);
				CREATE TABLE IF NOT EXISTS board_trash (
					board_id TEXT PRIMARY KEY,
					name TEXT NOT NULL,
					deleted_at TEXT NOT NULL,
					expires_at INTEGER NOT NULL
				);
			`)
		})
	}

	private pruneExpired(now: number) {
		this.ctx.storage.sql.exec('DELETE FROM challenges WHERE expires_at <= ?', now)
		this.ctx.storage.sql.exec('DELETE FROM device_codes WHERE expires_at <= ?', now)
		this.ctx.storage.sql.exec('DELETE FROM ws_tickets WHERE expires_at <= ?', now)
	}

	private getThrottleState(now: number): { locked: boolean; retryAfterSeconds: number; failedCount: number } {
		const row = this.ctx.storage.sql
			.exec<{ failed_count: number; window_start: number }>('SELECT failed_count, window_start FROM login_throttle WHERE id = 1')
			.toArray()[0]
		if (!row || now - row.window_start > LOCKOUT_WINDOW_MS) {
			return { locked: false, retryAfterSeconds: 0, failedCount: 0 }
		}
		if (row.failed_count >= MAX_FAILED_ATTEMPTS) {
			const retryAfterSeconds = Math.max(1, Math.ceil((LOCKOUT_WINDOW_MS - (now - row.window_start)) / 1000))
			return { locked: true, retryAfterSeconds, failedCount: row.failed_count }
		}
		return { locked: false, retryAfterSeconds: 0, failedCount: row.failed_count }
	}

	private recordLoginFailure(now: number) {
		const row = this.ctx.storage.sql
			.exec<{ failed_count: number; window_start: number }>('SELECT failed_count, window_start FROM login_throttle WHERE id = 1')
			.toArray()[0]
		if (!row || now - row.window_start > LOCKOUT_WINDOW_MS) {
			this.ctx.storage.sql.exec(
				'INSERT OR REPLACE INTO login_throttle (id, failed_count, window_start) VALUES (1, 1, ?)',
				now,
			)
		} else {
			this.ctx.storage.sql.exec(
				'UPDATE login_throttle SET failed_count = ? WHERE id = 1',
				row.failed_count + 1,
			)
		}
	}

	private clearLoginFailures() {
		this.ctx.storage.sql.exec('DELETE FROM login_throttle WHERE id = 1')
	}

	async getAuthState(): Promise<AuthStateSummary> {
		const owner = this.ctx.storage.sql.exec<{ id: number }>('SELECT id FROM owner WHERE id = 1').toArray()[0]
		const passkeyRow = this.ctx.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM passkeys').one()
		return {
			initialized: Boolean(owner),
			passkeyCount: Number(passkeyRow.count ?? 0),
		}
	}

	async setupOwner(password: string, deviceName: string): Promise<{ ok: true; token: string; session: SessionInfo } | { ok: false; error: string }> {
		const existing = this.ctx.storage.sql.exec<{ id: number }>('SELECT id FROM owner WHERE id = 1').toArray()[0]
		if (existing) return { ok: false, error: 'Workspace owner is already configured.' }
		if (password.length < 10) return { ok: false, error: 'Password must be at least 10 characters.' }

		const passwordHash = await hashPassword(password)
		const nowIso = new Date().toISOString()
		this.ctx.storage.sql.exec(
			'INSERT INTO owner (id, password_hash, created_at, updated_at) VALUES (1, ?, ?, ?)',
			passwordHash,
			nowIso,
			nowIso,
		)
		const created = await this.createSession('web', deviceName)
		return { ok: true, token: created.token, session: created.session }
	}

	async loginWithPassword(
		password: string,
		kind: 'web' | 'device',
		deviceName: string,
	): Promise<{ ok: true; token: string; session: SessionInfo } | { ok: false; error: string; status: number }> {
		const now = Date.now()
		const throttle = this.getThrottleState(now)
		if (throttle.locked) {
			return {
				ok: false,
				error: `Too many failed attempts. Try again in ${throttle.retryAfterSeconds}s.`,
				status: 429,
			}
		}

		const owner = this.ctx.storage.sql
			.exec<{ password_hash: string }>('SELECT password_hash FROM owner WHERE id = 1')
			.toArray()[0]
		if (!owner) return { ok: false, error: 'Workspace is not set up yet.', status: 400 }

		const valid = await verifyPassword(password, owner.password_hash)
		if (!valid) {
			this.recordLoginFailure(now)
			return { ok: false, error: 'Incorrect password.', status: 401 }
		}

		this.clearLoginFailures()
		const created = await this.createSession(kind, deviceName)
		return { ok: true, token: created.token, session: created.session }
	}

	async createSession(kind: 'web' | 'device', deviceName: string): Promise<{ token: string; session: SessionInfo }> {
		const id = crypto.randomUUID()
		const token = randomToken(32)
		const tokenHash = await sha256Hex(token)
		const now = Date.now()
		const nowIso = new Date(now).toISOString()
		const expiresAt = now + (kind === 'device' ? DEVICE_SESSION_TTL_MS : WEB_SESSION_TTL_MS)
		const cleanName = deviceName.trim().slice(0, 80) || (kind === 'device' ? 'Board Desktop' : 'Web Browser')

		this.ctx.storage.sql.exec(
			'INSERT INTO sessions (id, token_hash, kind, device_name, created_at, last_seen_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
			id,
			tokenHash,
			kind,
			cleanName,
			nowIso,
			nowIso,
			expiresAt,
		)
		return {
			token,
			session: {
				id,
				kind,
				deviceName: cleanName,
				createdAt: nowIso,
				lastSeenAt: nowIso,
				expiresAt,
			},
		}
	}

	async validateSession(token: string): Promise<SessionInfo | null> {
		if (!token) return null
		const tokenHash = await sha256Hex(token)
		const now = Date.now()
		const row = this.ctx.storage.sql
			.exec<{
				id: string
				kind: 'web' | 'device'
				device_name: string
				created_at: string
				last_seen_at: string
				expires_at: number
				revoked_at: string | null
			}>(
				'SELECT id, kind, device_name, created_at, last_seen_at, expires_at, revoked_at FROM sessions WHERE token_hash = ?',
				tokenHash,
			)
			.toArray()[0]

		if (!row || row.revoked_at || row.expires_at <= now) return null

		const lastSeenMs = Date.parse(row.last_seen_at)
		let lastSeenAt = row.last_seen_at
		if (!Number.isFinite(lastSeenMs) || now - lastSeenMs > 5 * 60 * 1000) {
			lastSeenAt = new Date(now).toISOString()
			this.ctx.storage.sql.exec('UPDATE sessions SET last_seen_at = ? WHERE id = ?', lastSeenAt, row.id)
		}

		return {
			id: row.id,
			kind: row.kind,
			deviceName: row.device_name,
			createdAt: row.created_at,
			lastSeenAt,
			expiresAt: row.expires_at,
		}
	}

	async revokeSessionByToken(token: string): Promise<void> {
		if (!token) return
		const tokenHash = await sha256Hex(token)
		this.ctx.storage.sql.exec(
			'UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL',
			new Date().toISOString(),
			tokenHash,
		)
	}

	async revokeSessionById(sessionId: string): Promise<boolean> {
		const row = this.ctx.storage.sql
			.exec<{ id: string }>('SELECT id FROM sessions WHERE id = ? AND revoked_at IS NULL', sessionId)
			.toArray()[0]
		if (!row) return false
		this.ctx.storage.sql.exec(
			'UPDATE sessions SET revoked_at = ? WHERE id = ?',
			new Date().toISOString(),
			sessionId,
		)
		return true
	}

	async listSessions(): Promise<SessionInfo[]> {
		const now = Date.now()
		const rows = this.ctx.storage.sql
			.exec<{
				id: string
				kind: 'web' | 'device'
				device_name: string
				created_at: string
				last_seen_at: string
				expires_at: number
			}>(
				'SELECT id, kind, device_name, created_at, last_seen_at, expires_at FROM sessions WHERE revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC',
				now,
			)
			.toArray()
		return rows.map((row) => ({
			id: row.id,
			kind: row.kind,
			deviceName: row.device_name,
			createdAt: row.created_at,
			lastSeenAt: row.last_seen_at,
			expiresAt: row.expires_at,
		}))
	}

	async createChallenge(kind: 'register' | 'login'): Promise<{ id: string; challenge: string }> {
		const now = Date.now()
		this.pruneExpired(now)
		const id = crypto.randomUUID()
		const challenge = randomToken(32)
		this.ctx.storage.sql.exec(
			'INSERT INTO challenges (id, kind, challenge, expires_at) VALUES (?, ?, ?, ?)',
			id,
			kind,
			challenge,
			now + CHALLENGE_TTL_MS,
		)
		return { id, challenge }
	}

	async consumeChallenge(id: string, kind: 'register' | 'login'): Promise<string | null> {
		const now = Date.now()
		this.pruneExpired(now)
		const row = this.ctx.storage.sql
			.exec<{ challenge: string; expires_at: number }>(
				'SELECT challenge, expires_at FROM challenges WHERE id = ? AND kind = ?',
				id,
				kind,
			)
			.toArray()[0]
		this.ctx.storage.sql.exec('DELETE FROM challenges WHERE id = ?', id)
		if (!row || row.expires_at <= now) return null
		return row.challenge
	}

	async savePasskey(input: {
		id: string
		name: string
		publicKeyJwk: string
		alg: number
		counter: number
		transports: string[]
	}): Promise<PasskeySummary> {
		const nowIso = new Date().toISOString()
		const cleanName = input.name.trim().slice(0, 60) || 'Passkey'
		this.ctx.storage.sql.exec(
			'INSERT OR REPLACE INTO passkeys (id, name, public_key_jwk, alg, counter, transports, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
			input.id,
			cleanName,
			input.publicKeyJwk,
			input.alg,
			input.counter,
			JSON.stringify(input.transports),
			nowIso,
		)
		return {
			id: input.id,
			name: cleanName,
			createdAt: nowIso,
			lastUsedAt: null,
			transports: input.transports,
		}
	}

	async getPasskey(id: string): Promise<StoredPasskey | null> {
		const row = this.ctx.storage.sql
			.exec<{
				id: string
				name: string
				public_key_jwk: string
				alg: number
				counter: number
				transports: string
				created_at: string
				last_used_at: string | null
			}>(
				'SELECT id, name, public_key_jwk, alg, counter, transports, created_at, last_used_at FROM passkeys WHERE id = ?',
				id,
			)
			.toArray()[0]
		if (!row) return null
		let transports: string[] = []
		try {
			const parsed = JSON.parse(row.transports)
			if (Array.isArray(parsed)) transports = parsed.filter((v): v is string => typeof v === 'string')
		} catch {
			transports = []
		}
		return {
			id: row.id,
			name: row.name,
			publicKeyJwk: row.public_key_jwk,
			alg: row.alg,
			counter: row.counter,
			transports,
			createdAt: row.created_at,
			lastUsedAt: row.last_used_at,
		}
	}

	async updatePasskeyCounter(id: string, counter: number): Promise<void> {
		this.ctx.storage.sql.exec(
			'UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?',
			counter,
			new Date().toISOString(),
			id,
		)
	}

	async listPasskeys(): Promise<PasskeySummary[]> {
		const rows = this.ctx.storage.sql
			.exec<{
				id: string
				name: string
				transports: string
				created_at: string
				last_used_at: string | null
			}>('SELECT id, name, transports, created_at, last_used_at FROM passkeys ORDER BY created_at DESC')
			.toArray()
		return rows.map((row) => {
			let transports: string[] = []
			try {
				const parsed = JSON.parse(row.transports)
				if (Array.isArray(parsed)) transports = parsed.filter((v): v is string => typeof v === 'string')
			} catch {
				transports = []
			}
			return {
				id: row.id,
				name: row.name,
				createdAt: row.created_at,
				lastUsedAt: row.last_used_at,
				transports,
			}
		})
	}

	async deletePasskey(id: string): Promise<boolean> {
		const existing = this.ctx.storage.sql.exec<{ id: string }>('SELECT id FROM passkeys WHERE id = ?', id).toArray()[0]
		if (!existing) return false
		this.ctx.storage.sql.exec('DELETE FROM passkeys WHERE id = ?', id)
		return true
	}

	async startDeviceAuth(deviceName: string): Promise<{ deviceCode: string; userCode: string; expiresAt: number }> {
		const now = Date.now()
		this.pruneExpired(now)
		const deviceCode = randomToken(32)
		const deviceCodeHash = await sha256Hex(deviceCode)
		const userCode = randomUserCode()
		const expiresAt = now + DEVICE_CODE_TTL_MS
		const cleanName = deviceName.trim().slice(0, 80) || 'Board Desktop'

		this.ctx.storage.sql.exec(
			'INSERT INTO device_codes (device_code_hash, user_code, device_name, status, session_id, one_time_token, created_at, expires_at) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)',
			deviceCodeHash,
			userCode,
			cleanName,
			'pending',
			now,
			expiresAt,
		)
		return { deviceCode, userCode, expiresAt }
	}

	async approveDeviceAuth(userCode: string): Promise<{ ok: true; deviceName: string } | { ok: false; error: string }> {
		const now = Date.now()
		this.pruneExpired(now)
		const normalized = userCode.trim().toUpperCase()
		const row = this.ctx.storage.sql
			.exec<{ device_code_hash: string; device_name: string; status: string; expires_at: number }>(
				'SELECT device_code_hash, device_name, status, expires_at FROM device_codes WHERE user_code = ?',
				normalized,
			)
			.toArray()[0]
		if (!row || row.expires_at <= now) {
			return { ok: false, error: 'Pairing code expired or not found.' }
		}
		if (row.status !== 'pending') {
			return { ok: false, error: 'This pairing code has already been used.' }
		}

		const created = await this.createSession('device', row.device_name)
		this.ctx.storage.sql.exec(
			'UPDATE device_codes SET status = ?, session_id = ?, one_time_token = ? WHERE device_code_hash = ?',
			'approved',
			created.session.id,
			created.token,
			row.device_code_hash,
		)
		return { ok: true, deviceName: row.device_name }
	}

	async pollDeviceAuth(
		deviceCode: string,
	): Promise<{ status: 'pending' | 'expired' } | { status: 'approved'; token: string; deviceName: string }> {
		const now = Date.now()
		this.pruneExpired(now)
		const deviceCodeHash = await sha256Hex(deviceCode)
		const row = this.ctx.storage.sql
			.exec<{ status: string; one_time_token: string | null; device_name: string; expires_at: number }>(
				'SELECT status, one_time_token, device_name, expires_at FROM device_codes WHERE device_code_hash = ?',
				deviceCodeHash,
			)
			.toArray()[0]
		if (!row || row.expires_at <= now) return { status: 'expired' }
		if (row.status !== 'approved' || !row.one_time_token) return { status: 'pending' }

		const token = row.one_time_token
		this.ctx.storage.sql.exec('DELETE FROM device_codes WHERE device_code_hash = ?', deviceCodeHash)
		return { status: 'approved', token, deviceName: row.device_name }
	}

	async createWsTicket(boardId: string, sessionId: string): Promise<string> {
		const now = Date.now()
		this.pruneExpired(now)
		const ticket = randomToken(24)
		const ticketHash = await sha256Hex(ticket)
		this.ctx.storage.sql.exec(
			'INSERT INTO ws_tickets (ticket_hash, board_id, session_id, expires_at) VALUES (?, ?, ?, ?)',
			ticketHash,
			boardId,
			sessionId,
			now + WS_TICKET_TTL_MS,
		)
		return ticket
	}

	async consumeWsTicket(ticket: string, boardId: string): Promise<boolean> {
		if (!ticket) return false
		const now = Date.now()
		this.pruneExpired(now)
		const ticketHash = await sha256Hex(ticket)
		const row = this.ctx.storage.sql
			.exec<{ board_id: string; expires_at: number }>(
				'SELECT board_id, expires_at FROM ws_tickets WHERE ticket_hash = ?',
				ticketHash,
			)
			.toArray()[0]
		this.ctx.storage.sql.exec('DELETE FROM ws_tickets WHERE ticket_hash = ?', ticketHash)
		return Boolean(row && row.board_id === boardId && row.expires_at > now)
	}

	async trashBoard(boardId: string, name: string): Promise<{ id: string; name: string; deletedAt: string; expiresAt: number }> {
		const now = Date.now()
		const deletedAt = new Date(now).toISOString()
		const expiresAt = now + TRASH_RETENTION_MS
		const cleanName = name.trim().slice(0, 240) || 'Untitled board'
		this.ctx.storage.sql.exec(
			'INSERT OR REPLACE INTO board_trash (board_id, name, deleted_at, expires_at) VALUES (?, ?, ?, ?)',
			boardId,
			cleanName,
			deletedAt,
			expiresAt,
		)
		return { id: boardId, name: cleanName, deletedAt, expiresAt }
	}

	async restoreTrashedBoard(boardId: string): Promise<boolean> {
		const row = this.ctx.storage.sql
			.exec<{ board_id: string }>('SELECT board_id FROM board_trash WHERE board_id = ?', boardId)
			.toArray()[0]
		if (!row) return false
		this.ctx.storage.sql.exec('DELETE FROM board_trash WHERE board_id = ?', boardId)
		return true
	}

	async removeTrashEntry(boardId: string): Promise<void> {
		this.ctx.storage.sql.exec('DELETE FROM board_trash WHERE board_id = ?', boardId)
	}

	async listTrashedBoards(): Promise<Array<{ id: string; name: string; deletedAt: string; expiresAt: number }>> {
		const rows = this.ctx.storage.sql
			.exec<{ board_id: string; name: string; deleted_at: string; expires_at: number }>(
				'SELECT board_id, name, deleted_at, expires_at FROM board_trash ORDER BY deleted_at DESC',
			)
			.toArray()
		return rows.map((row) => ({
			id: row.board_id,
			name: row.name,
			deletedAt: row.deleted_at,
			expiresAt: row.expires_at,
		}))
	}

	async listExpiredTrashIds(now = Date.now()): Promise<string[]> {
		const rows = this.ctx.storage.sql
			.exec<{ board_id: string }>('SELECT board_id FROM board_trash WHERE expires_at <= ?', now)
			.toArray()
		return rows.map((row) => row.board_id)
	}
}
