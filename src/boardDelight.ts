// Phase 5 Delight: Tags & search, offline auto-tagging, perceptual dHash similarity & duplicate detection.
import { type Editor, type TLAssetId, type TLImageShape, type TLShape, type TLShapeId } from 'tldraw'
import { isAnimatedImage } from './BoardImageShape'

export function getShapeTags(shape: TLShape): string[] {
	const meta = (shape.meta ?? {}) as Record<string, unknown>
	if (!Array.isArray(meta.boardTags)) return []
	return meta.boardTags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
}

export function addTagToShapes(editor: Editor, shapeIds: TLShapeId[], rawTag: string) {
	const tag = rawTag.trim().toLowerCase()
	if (!tag || !shapeIds.length || editor.getIsReadonly()) return
	const updates: Array<Record<string, unknown>> = []
	for (const id of shapeIds) {
		const shape = editor.getShape(id)
		if (!shape) continue
		const existing = getShapeTags(shape)
		if (existing.includes(tag)) continue
		updates.push({
			id: shape.id,
			type: shape.type,
			meta: { ...shape.meta, boardTags: [...existing, tag] },
		})
	}
	if (updates.length) {
		editor.markHistoryStoppingPoint(`Add tag ${tag}`)
		editor.updateShapes(updates as never)
	}
}

export function removeTagFromShapes(editor: Editor, shapeIds: TLShapeId[], tag: string) {
	if (!shapeIds.length || editor.getIsReadonly()) return
	const updates: Array<Record<string, unknown>> = []
	for (const id of shapeIds) {
		const shape = editor.getShape(id)
		if (!shape) continue
		const existing = getShapeTags(shape)
		if (!existing.includes(tag)) continue
		updates.push({
			id: shape.id,
			type: shape.type,
			meta: { ...shape.meta, boardTags: existing.filter((t) => t !== tag) },
		})
	}
	if (updates.length) {
		editor.markHistoryStoppingPoint(`Remove tag ${tag}`)
		editor.updateShapes(updates as never)
	}
}

/** Names tools give files that aren't real names (tldraw calls every pasted blob "tldrawFile"). */
const PLACEHOLDER_NAMES = new Set(['tldrawfile', 'image', 'image.png', 'blob', 'untitled'])
const isRealName = (value: unknown): value is string =>
	typeof value === 'string' && value.trim() !== '' && !PLACEHOLDER_NAMES.has(value.trim().toLowerCase())

const GEO_NAMES: Record<string, string> = {
	rectangle: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', diamond: 'Diamond', star: 'Star', cloud: 'Cloud',
	hexagon: 'Hexagon', oval: 'Oval', 'arrow-right': 'Arrow shape', 'check-box': 'Checkbox', 'x-box': 'Cross box', heart: 'Heart',
}
const TYPE_NAMES: Record<string, string> = {
	image: 'Image', video: 'Video', draw: 'Drawing', highlight: 'Highlight', arrow: 'Arrow', line: 'Line', note: 'Sticky note',
	text: 'Text', frame: 'Frame', group: 'Group', embed: 'Embed', bookmark: 'Link', 'board-link': 'Link',
}

/** A readable fallback name for a shape with no title, text or file name: "Image", "Drawing", "Rectangle". */
export function getShapeKindName(shape: TLShape): string {
	if (shape.type === 'geo') return GEO_NAMES[String((shape.props as { geo?: string }).geo)] ?? 'Shape'
	return TYPE_NAMES[shape.type] ?? shape.type.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase())
}

export function getShapeSearchLabel(editor: Editor, shape: TLShape): string {
	const meta = (shape.meta ?? {}) as Record<string, unknown>
	if (typeof meta.boardName === 'string' && meta.boardName.trim()) return meta.boardName.trim()
	if (isRealName(meta.boardFileName)) return meta.boardFileName
	const props = shape.props as Record<string, unknown>
	if (typeof props.title === 'string' && props.title) return props.title
	if (typeof props.name === 'string' && props.name) return props.name
	if (typeof props.altText === 'string' && props.altText) return props.altText
	if (typeof props.text === 'string' && props.text) return props.text.slice(0, 60)
	if (props.richText && typeof props.richText === 'object') {
		const text = extractPlainRichText(props.richText)
		if (text) return text.slice(0, 60)
	}
	if (typeof props.assetId === 'string') {
		const asset = editor.getAsset(props.assetId as TLAssetId)
		if (asset && 'name' in asset.props && isRealName(asset.props.name)) return asset.props.name
	}
	return getShapeKindName(shape)
}

function extractPlainRichText(node: unknown): string {
	if (!node || typeof node !== 'object') return ''
	const rec = node as { text?: unknown; content?: unknown[] }
	let out = typeof rec.text === 'string' ? rec.text : ''
	if (Array.isArray(rec.content)) {
		out += rec.content.map(extractPlainRichText).join(' ')
	}
	return out.trim()
}

export type SearchResult = {
	id: TLShapeId
	type: string
	label: string
	tags: string[]
}

export function searchBoardShapes(editor: Editor, query: string, activeTag: string | null): SearchResult[] {
	const q = query.trim().toLowerCase()
	const shapes = editor.getCurrentPageShapes()
	const results: SearchResult[] = []
	for (const shape of shapes) {
		const tags = getShapeTags(shape)
		if (activeTag && !tags.includes(activeTag)) continue
		const label = getShapeSearchLabel(editor, shape)
		const props = shape.props as Record<string, unknown>
		const haystack = [
			label,
			shape.type,
			tags.join(' '),
			typeof props.url === 'string' ? props.url : '',
			typeof props.description === 'string' ? props.description : '',
			typeof props.siteName === 'string' ? props.siteName : '',
		]
			.join(' ')
			.toLowerCase()
		if (!q || haystack.includes(q)) {
			results.push({ id: shape.id, type: shape.type, label, tags })
		}
	}
	return results
}

function classifyColorTags(r: number, g: number, b: number): string[] {
	const rn = r / 255, gn = g / 255, bn = b / 255
	const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn)
	const l = (max + min) / 2
	const d = max - min
	const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
	const tags: string[] = []
	if (l < 0.25) tags.push('dark')
	else if (l > 0.78) tags.push('bright')
	if (s < 0.14) {
		tags.push('monochrome')
		return tags
	}
	let h = 0
	if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60
	else if (max === gn) h = ((bn - rn) / d + 2) * 60
	else h = ((rn - gn) / d + 4) * 60

	if (h < 18 || h >= 342) tags.push('red', 'warm')
	else if (h < 45) tags.push('orange', 'warm')
	else if (h < 70) tags.push('yellow', 'warm')
	else if (h < 165) tags.push('green', 'cool')
	else if (h < 250) tags.push('blue', 'cool')
	else if (h < 305) tags.push('purple', 'cool')
	else tags.push('pink', 'warm')
	return tags
}

/** 100% offline auto-tagging using local pixel color, aspect ratio, resolution, and format analysis. */
export async function autoTagShapesOffline(editor: Editor, shapes: TLShape[]): Promise<number> {
	if (!shapes.length || editor.getIsReadonly()) return 0
	const updates: Array<Record<string, unknown>> = []

	for (const shape of shapes) {
		const tags = new Set<string>(getShapeTags(shape))
		if (shape.type === 'video') {
			tags.add('video')
		} else if (shape.type === 'board-link') {
			tags.add('link')
			const provider = (shape.props as { provider?: string }).provider
			if (provider && provider !== 'link') tags.add(provider)
		} else if (shape.type === 'image') {
			const img = shape as TLImageShape
			if (isAnimatedImage(editor, img)) tags.add('gif')
			const asset = img.props.assetId ? editor.getAsset(img.props.assetId) : undefined
			const w = (asset?.type === 'image' ? asset.props.w : img.props.w) || img.props.w
			const h = (asset?.type === 'image' ? asset.props.h : img.props.h) || img.props.h
			const ratio = w / Math.max(h, 1)
			if (ratio > 1.85) tags.add('panoramic')
			else if (ratio > 1.15) tags.add('landscape')
			else if (ratio < 0.85) tags.add('portrait')
			else tags.add('square')
			if (Math.max(w, h) >= 3200) tags.add('4k')
			else if (Math.max(w, h) >= 1600) tags.add('high-res')
			else if (Math.max(w, h) <= 256) tags.add('icon')

			if (img.props.assetId) {
				try {
					const url = await editor.resolveAssetUrl(img.props.assetId, { screenScale: 0.15 })
					if (url) {
						const blob = await (await fetch(url)).blob()
						const bmp = await createImageBitmap(blob, { resizeWidth: 24, resizeHeight: 24 })
						const canvas = document.createElement('canvas')
						canvas.width = 24
						canvas.height = 24
						const ctx = canvas.getContext('2d')
						if (ctx) {
							ctx.drawImage(bmp, 0, 0)
							const data = ctx.getImageData(0, 0, 24, 24).data
							let r = 0, g = 0, b = 0, n = 0, transparentPx = 0
							for (let i = 0; i < data.length; i += 4) {
								if (data[i + 3] < 200) { transparentPx++; continue }
								r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
							}
							if (transparentPx > 24) tags.add('transparent')
							if (n > 0) {
								classifyColorTags(r / n, g / n, b / n).forEach((t) => tags.add(t))
							}
						}
						bmp.close()
					}
				} catch {
					// Ignore individual decode failure
				}
			}
		} else {
			continue
		}

		updates.push({
			id: shape.id,
			type: shape.type,
			meta: { ...shape.meta, boardTags: Array.from(tags) },
		})
	}

	if (updates.length) {
		editor.markHistoryStoppingPoint('Offline auto-tag')
		editor.updateShapes(updates as never)
	}
	return updates.length
}

/** 64-bit perceptual difference hash (dHash) over a 9x8 grayscale sample. */
async function computeDHash(editor: Editor, shape: TLImageShape): Promise<bigint | null> {
	if (!shape.props.assetId) return null
	try {
		const url = await editor.resolveAssetUrl(shape.props.assetId, { screenScale: 0.15 })
		if (!url) return null
		const blob = await (await fetch(url)).blob()
		const bmp = await createImageBitmap(blob, { resizeWidth: 9, resizeHeight: 8 })
		const canvas = document.createElement('canvas')
		canvas.width = 9
		canvas.height = 8
		const ctx = canvas.getContext('2d')
		if (!ctx) { bmp.close(); return null }
		ctx.drawImage(bmp, 0, 0)
		bmp.close()
		const data = ctx.getImageData(0, 0, 9, 8).data
		let hash = 0n
		let bit = 0n
		for (let y = 0; y < 8; y++) {
			for (let x = 0; x < 8; x++) {
				const i1 = (y * 9 + x) * 4
				const i2 = (y * 9 + x + 1) * 4
				const l1 = data[i1] * 0.299 + data[i1 + 1] * 0.587 + data[i1 + 2] * 0.114
				const l2 = data[i2] * 0.299 + data[i2 + 1] * 0.587 + data[i2 + 2] * 0.114
				if (l1 > l2) hash |= 1n << bit
				bit++
			}
		}
		return hash
	} catch {
		return null
	}
}

function hammingDistance(a: bigint, b: bigint): number {
	let x = a ^ b
	let count = 0
	while (x > 0n) {
		x &= x - 1n
		count++
	}
	return count
}

export type DuplicateGroup = {
	ids: TLShapeId[]
	labels: string[]
	distance: number
}

/** Find exact & near-duplicate images on the current page (Hamming distance <= 6). */
export async function findDuplicateImages(editor: Editor): Promise<DuplicateGroup[]> {
	const images = editor.getCurrentPageShapes().filter((s): s is TLImageShape => s.type === 'image')
	const hashed: Array<{ shape: TLImageShape; hash: bigint }> = []
	for (const img of images) {
		const hash = await computeDHash(editor, img)
		if (hash !== null) hashed.push({ shape: img, hash })
	}

	const visited = new Set<string>()
	const groups: DuplicateGroup[] = []
	for (let i = 0; i < hashed.length; i++) {
		if (visited.has(hashed[i].shape.id)) continue
		const members = [hashed[i]]
		let maxDist = 0
		for (let j = i + 1; j < hashed.length; j++) {
			if (visited.has(hashed[j].shape.id)) continue
			const dist = hammingDistance(hashed[i].hash, hashed[j].hash)
			if (dist <= 6) {
				members.push(hashed[j])
				visited.add(hashed[j].shape.id)
				maxDist = Math.max(maxDist, dist)
			}
		}
		if (members.length > 1) {
			visited.add(hashed[i].shape.id)
			groups.push({
				ids: members.map((m) => m.shape.id),
				labels: members.map((m) => getShapeSearchLabel(editor, m.shape)),
				distance: maxDist,
			})
		}
	}
	return groups
}

export type SimilarMatch = {
	id: TLShapeId
	label: string
	similarity: number
}

/** Find images visually similar to a target image on the current page. */
export async function findSimilarImages(editor: Editor, target: TLImageShape): Promise<SimilarMatch[]> {
	const targetHash = await computeDHash(editor, target)
	if (targetHash === null) return []
	const images = editor.getCurrentPageShapes().filter((s): s is TLImageShape => s.type === 'image' && s.id !== target.id)
	const matches: SimilarMatch[] = []
	for (const img of images) {
		const hash = await computeDHash(editor, img)
		if (hash === null) continue
		const dist = hammingDistance(targetHash, hash)
		if (dist <= 18) {
			matches.push({
				id: img.id,
				label: getShapeSearchLabel(editor, img),
				similarity: Math.round(((64 - dist) / 64) * 100),
			})
		}
	}
	matches.sort((a, b) => b.similarity - a.similarity)
	return matches.slice(0, 24)
}
