import type { BoardManifestMedia, BoardPayload, BoardRecord } from './types'

const MERGE_CONFLICT = Symbol('conflict')

function canonical(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonical)
	if (value && typeof value === 'object') {
		const obj = value as Record<string, unknown>
		return Object.fromEntries(Object.keys(obj).sort().map((key) => [key, canonical(obj[key])]))
	}
	return value
}

export function equalValue(a: unknown, b: unknown): boolean {
	return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
}

function mergeValue<T>(base: T, local: T, remote: T): T | typeof MERGE_CONFLICT {
	if (equalValue(local, remote)) return local
	if (equalValue(base, local)) return remote
	if (equalValue(base, remote)) return local
	return MERGE_CONFLICT
}

function mergeEntries<T>(
	base: Record<string, T>,
	local: Record<string, T>,
	remote: Record<string, T>,
): Record<string, T> | null {
	const entries: Array<[string, T]> = []
	for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
		const result = mergeValue(base[key], local[key], remote[key])
		if (result === MERGE_CONFLICT) return null
		if (result !== undefined) entries.push([key, result])
	}
	return Object.fromEntries(entries)
}

interface ComparableMediaEntry {
	item: BoardManifestMedia
	hash: string
}

interface ComparableBoard {
	properties: Record<string, unknown>
	schema: unknown
	records: Record<string, BoardRecord>
	media: Record<string, ComparableMediaEntry>
}

export function comparableBoard(data: BoardPayload): ComparableBoard {
	const { manifest, hashes } = data
	const { document, media, ...properties } = manifest
	const records = Object.fromEntries(
		Object.entries(document.store).map(([id, record]) => {
			if (record.typeName !== 'shape' || !record.type || !['image', 'video'].includes(record.type)) {
				return [id, record]
			}
			const props: Record<string, unknown> = { ...(record.props ?? {}), playing: false }
			if (record.type === 'video') {
				props.autoplay = false
				props.time = 0
			}
			return [id, { ...record, props }]
		}),
	)
	return {
		properties,
		schema: document.schema,
		records,
		media: Object.fromEntries(media.map((item, index) => [item.id, { item, hash: hashes[index] }])),
	}
}

export function mergeBoardSnapshots(base: BoardPayload, local: BoardPayload, remote: BoardPayload): BoardPayload | null {
	const original = comparableBoard(base)
	const ours = comparableBoard(local)
	const theirs = comparableBoard(remote)
	const properties = mergeEntries(original.properties, ours.properties, theirs.properties)
	const schema = mergeValue(original.schema, ours.schema, theirs.schema)
	const records = mergeEntries(original.records, ours.records, theirs.records)
	const media = mergeEntries(original.media, ours.media, theirs.media)
	if (!properties || schema === MERGE_CONFLICT || !records || !media) return null

	// Cross-record deletes can invalidate the other device's additions even when
	// each record merged independently.
	for (const record of Object.values(records)) {
		if (record.typeName === 'shape') {
			const parentId = typeof record.parentId === 'string' ? record.parentId : ''
			const assetId = typeof record.props?.assetId === 'string' ? record.props.assetId : ''
			if (!records[parentId] || (assetId && !records[assetId])) return null
		}
		if (record.typeName === 'binding') {
			const fromId = typeof record.fromId === 'string' ? record.fromId : ''
			const toId = typeof record.toId === 'string' ? record.toId : ''
			if (!records[fromId] || !records[toId]) return null
		}
		if (record.typeName === 'asset' && record.type !== 'bookmark') {
			const id = typeof record.id === 'string' ? record.id : ''
			if (!media[id]) return null
		}
	}
	if (Object.keys(media).some((id) => records[id]?.typeName !== 'asset')) return null

	const parts = Object.values(media)
	return {
		manifest: {
			...properties,
			format: 'board-backup',
			name: String(properties.name ?? local.manifest.name),
			document: { schema, store: records },
			media: parts.map((part) => part.item),
		},
		hashes: parts.map((part) => part.hash),
	}
}
