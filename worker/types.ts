import type { WorkspaceDO } from './workspace-do'

export interface WorkerEnv {
	BUCKET: R2Bucket
	ASSETS?: Fetcher
	BOARD_SYNC_ENCRYPTION_KEY?: string
	BOARD_BOOTSTRAP_SECRET?: string
}

export interface WorkerExports {
	WorkspaceDO: DurableObjectNamespace<WorkspaceDO>
}

export interface SessionInfo {
	id: string
	kind: 'web' | 'device'
	deviceName: string
	createdAt: string
	lastSeenAt: string
	expiresAt: number
}

export interface PasskeySummary {
	id: string
	name: string
	createdAt: string
	lastUsedAt: string | null
	transports: string[]
}

export interface AuthStateSummary {
	initialized: boolean
	passkeyCount: number
}

export interface StoredPasskey {
	id: string
	name: string
	publicKeyJwk: string
	alg: number
	counter: number
	transports: string[]
	createdAt: string
	lastUsedAt: string | null
}

export interface BoardRecord {
	typeName?: string
	type?: string
	parentId?: string
	fromId?: string
	toId?: string
	props?: Record<string, unknown>
	[key: string]: unknown
}

export interface BoardManifestMedia {
	id: string
	name: string
	type: string
	size: number
	[key: string]: unknown
}

export interface BoardManifest {
	format: 'board-backup'
	version?: number
	name: string
	document: {
		schema: unknown
		store: Record<string, BoardRecord>
	}
	media: BoardManifestMedia[]
	[key: string]: unknown
}

export interface BoardPayload {
	manifest: BoardManifest
	hashes: string[]
}
