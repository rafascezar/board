const MERGE_CONFLICT = Symbol('conflict')

function canonical(value) {
	if (Array.isArray(value)) return value.map(canonical)
	if (value && typeof value === 'object') {
		return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
	}
	return value
}

const equalValue = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

function mergeValue(base, local, remote) {
	if (equalValue(local, remote)) return local
	if (equalValue(base, local)) return remote
	if (equalValue(base, remote)) return local
	return MERGE_CONFLICT
}

function mergeEntries(base, local, remote) {
	const entries = []
	for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
		const result = mergeValue(base[key], local[key], remote[key])
		if (result === MERGE_CONFLICT) return null
		if (result !== undefined) entries.push([key, result])
	}
	return Object.fromEntries(entries)
}

function comparableBoard(data) {
	const { manifest, hashes } = data
	const { document, media, ...properties } = manifest
	const records = Object.fromEntries(Object.entries(document.store).map(([id, record]) => {
		if (record.typeName !== 'shape' || !['image', 'video'].includes(record.type)) return [id, record]
		const props = { ...record.props, playing: false }
		if (record.type === 'video') {
			props.autoplay = false
			props.time = 0
		}
		return [id, { ...record, props }]
	}))
	return {
		properties,
		schema: document.schema,
		records,
		media: Object.fromEntries(media.map((item, index) => [item.id, { item, hash: hashes[index] }])),
	}
}

function mergeBoardSnapshots(base, local, remote) {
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
		if (record.typeName === 'shape' && (!records[record.parentId] ||
			record.props.assetId && !records[record.props.assetId])) return null
		if (record.typeName === 'binding' && (!records[record.fromId] || !records[record.toId])) return null
		if (record.typeName === 'asset' && record.type !== 'bookmark' && !media[record.id]) return null
	}
	if (Object.keys(media).some(id => records[id]?.typeName !== 'asset')) return null
	const parts = Object.values(media)
	return {
		manifest: { ...properties, document: { schema, store: records }, media: parts.map(part => part.item) },
		hashes: parts.map(part => part.hash),
	}
}
