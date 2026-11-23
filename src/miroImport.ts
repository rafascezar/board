import { AssetRecordType, createShapeId, toRichText, type Editor, type TLAsset, type TLShapeId } from 'tldraw'

export type MiroItem = {
	id?: string
	type?: string
	parent?: { id?: string }
	parentId?: string
	data?: { content?: string; shape?: string; title?: string; url?: string; imageUrl?: string }
	geometry?: { width?: number; height?: number; rotation?: number }
	position?: { x?: number; y?: number; origin?: string; relativeTo?: string }
	style?: {
		fillColor?: string
		borderColor?: string
		borderWidth?: number
		color?: string
		fontSize?: number
		textAlign?: 'left' | 'center' | 'right'
		opacity?: number
	}
}

type Point = { x: number; y: number }
type Bounds = Point & { width: number; height: number; rotation: number }

const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '-')
const shapeId = (id: string) => createShapeId(`miro-${safeId(id)}`)

const htmlToText = (value = '') => {
	const container = document.createElement('div')
	container.innerHTML = value
	container.querySelectorAll('br').forEach((node) => node.replaceWith('\n'))
	container.querySelectorAll('p,div,li').forEach((node) => node.append('\n'))
	return (container.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

export function resolveMiroCenters(items: MiroItem[]) {
	const byId = new Map(items.filter((item) => item.id).map((item) => [item.id as string, item]))
	const centers = new Map<string, Point>()
	const unresolved = new Set<string>()
	const visiting = new Set<string>()
	const resolve = (item: MiroItem): Point => {
		if (!item.id) return { x: item.position?.x ?? 0, y: item.position?.y ?? 0 }
		const cached = centers.get(item.id)
		if (cached) return cached
		if (visiting.has(item.id)) {
			unresolved.add(item.id)
			return { x: item.position?.x ?? 0, y: item.position?.y ?? 0 }
		}
		visiting.add(item.id)
		let center = { x: item.position?.x ?? 0, y: item.position?.y ?? 0 }
		const parentId = item.parent?.id || item.parentId
		if (parentId && item.position?.relativeTo === 'parent_top_left') {
			const parent = byId.get(parentId)
			if (parent) {
				const parentCenter = resolve(parent)
				center = {
					x: parentCenter.x - (parent.geometry?.width ?? 0) / 2 + center.x,
					y: parentCenter.y - (parent.geometry?.height ?? 0) / 2 + center.y,
				}
			} else unresolved.add(item.id)
		} else if (parentId && item.position?.relativeTo === 'parent_center') {
			const parent = byId.get(parentId)
			if (parent) {
				const parentCenter = resolve(parent)
				center = { x: parentCenter.x + center.x, y: parentCenter.y + center.y }
			} else unresolved.add(item.id)
		}
		visiting.delete(item.id)
		centers.set(item.id, center)
		return center
	}
	items.forEach(resolve)
	return { centers, unresolved }
}

function verifyParentRelativeCoordinates() {
	const child = resolveMiroCenters([
		{ id: 'frame', geometry: { width: 400, height: 300 }, position: { x: 1000, y: 500, relativeTo: 'canvas_center' } },
		{ id: 'child', parent: { id: 'frame' }, geometry: { width: 40, height: 20 }, position: { x: 100, y: 75, relativeTo: 'parent_top_left' } },
	]).centers.get('child')
	if (!child || child.x !== 900 || child.y !== 425) throw new Error('Miro parent coordinate regression')
}
verifyParentRelativeCoordinates()

const bounds = (item: MiroItem, center: Point): Bounds => {
	const width = Math.max(item.geometry?.width ?? 180, 24)
	const height = Math.max(item.geometry?.height ?? 80, 24)
	return {
		x: center.x - width / 2,
		y: center.y - height / 2,
		width,
		height,
		rotation: ((item.geometry?.rotation ?? 0) * Math.PI) / 180,
	}
}

const geoType = (shape?: string) => {
	if (shape === 'circle' || shape === 'oval') return 'ellipse'
	if (shape === 'rhombus' || shape === 'diamond') return 'diamond'
	if (shape === 'triangle') return 'triangle'
	if (shape === 'star') return 'star'
	return 'rectangle'
}

const align = (style?: MiroItem['style']) =>
	style?.textAlign === 'left' ? 'start' : style?.textAlign === 'right' ? 'end' : 'middle'

const color = (item: MiroItem) => {
	const value = (item.style?.borderColor || item.style?.color || '').toLowerCase()
	if (value.includes('blue') || value.startsWith('#00') || value.startsWith('#1d4')) return 'blue'
	if (value.includes('red') || value.startsWith('#f') || value.startsWith('#e')) return 'red'
	if (value.includes('green') || value.startsWith('#1') || value.startsWith('#2')) return 'green'
	return 'black'
}

const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
	const reader = new FileReader()
	reader.onload = () => resolve(String(reader.result))
	reader.onerror = () => reject(reader.error)
	reader.readAsDataURL(blob)
})

async function fetchImageAsset(item: MiroItem, token: string, box: Bounds): Promise<TLAsset | null> {
	const imageUrl = item.data?.imageUrl || item.data?.url
	if (!imageUrl || !item.id) return null
	try {
		const response = await fetch(imageUrl, { headers: { Authorization: `Bearer ${token}` } })
		if (!response.ok) return null
		const blob = await response.blob()
		if (!blob.type.startsWith('image/')) return null
		return AssetRecordType.create({
			id: AssetRecordType.createId(`miro-${safeId(item.id)}`),
			type: 'image',
			props: {
				name: item.data?.title || `Miro image ${item.id}`,
				src: await blobToDataUrl(blob),
				w: box.width,
				h: box.height,
				mimeType: blob.type,
				isAnimated: false,
			},
			meta: { source: 'miro', sourceId: item.id },
		})
	} catch { return null }
}

const parentPlacement = (item: MiroItem, box: Bounds, frames: Map<string, { id: TLShapeId; item: MiroItem }>) => {
	const sourceParentId = item.parent?.id || item.parentId
	const parent = sourceParentId ? frames.get(sourceParentId) : undefined
	if (!parent) return { x: box.x, y: box.y }
	if (item.position?.relativeTo === 'parent_top_left') {
		return { parentId: parent.id, x: (item.position?.x ?? 0) - box.width / 2, y: (item.position?.y ?? 0) - box.height / 2 }
	}
	if (item.position?.relativeTo === 'parent_center') {
		return {
			parentId: parent.id,
			x: (parent.item.geometry?.width ?? 0) / 2 + (item.position?.x ?? 0) - box.width / 2,
			y: (parent.item.geometry?.height ?? 0) / 2 + (item.position?.y ?? 0) - box.height / 2,
		}
	}
	return { x: box.x, y: box.y }
}

export async function importMiroItems(editor: Editor, items: MiroItem[], token: string) {
	const previous = editor.getCurrentPageShapes().filter((shape) => shape.meta?.source === 'miro')
	if (previous.length) editor.deleteShapes(previous.map((shape) => shape.id))
	const coordinates = resolveMiroCenters(items)
	const frames = new Map<string, { id: TLShapeId; item: MiroItem }>()
	let imagePlaceholders = 0
	let imported = 0

	for (const item of items.filter((candidate) => candidate.type === 'frame' && candidate.id)) {
		const id = shapeId(item.id as string)
		const box = bounds(item, coordinates.centers.get(item.id as string) ?? { x: 0, y: 0 })
		editor.createShape({
			id, type: 'frame', x: box.x, y: box.y, rotation: box.rotation,
			props: { w: box.width, h: box.height, name: htmlToText(item.data?.content || item.data?.title || '') || 'Miro frame' },
			meta: { source: 'miro', sourceId: item.id },
		})
		frames.set(item.id as string, { id, item })
		imported += 1
	}

	for (const item of items) {
		if (!item.id || item.type === 'frame') continue
		const box = bounds(item, coordinates.centers.get(item.id) ?? { x: 0, y: 0 })
		const base = {
			id: shapeId(item.id), ...parentPlacement(item, box, frames), rotation: box.rotation,
			meta: { source: 'miro', sourceId: item.id, sourceType: item.type },
		}
		const content = htmlToText(item.data?.content || item.data?.title || '')

		if (item.type === 'image') {
			const asset = await fetchImageAsset(item, token, box)
			if (asset) {
				editor.createAssets([asset])
				editor.createShape({ ...base, type: 'image', props: { assetId: asset.id, w: box.width, h: box.height } })
				imported += 1
				continue
			}
			imagePlaceholders += 1
		}

		if (item.type === 'text') {
			editor.createShape({
				...base, type: 'text',
				props: { richText: toRichText(content || 'Text'), w: box.width, autoSize: false, font: 'sans', size: 'm', textAlign: align(item.style), color: color(item) },
			})
			imported += 1
			continue
		}

		const label = content || (item.type === 'image' ? 'Miro image' : item.type === 'embed' ? 'Miro embed' : item.type === 'data_table_format' ? 'Miro table' : '')
		editor.createShape({
			...base, type: 'geo',
			props: {
				w: box.width, h: box.height, geo: geoType(item.data?.shape), richText: toRichText(label),
				font: 'sans', align: align(item.style), verticalAlign: 'middle', color: color(item),
				fill: item.style?.fillColor && item.style.fillColor !== 'transparent' ? 'solid' : 'none', dash: 'solid',
			},
		})
		imported += 1
	}

	editor.zoomToFit({ animation: { duration: 200 } })
	return { imported, imagePlaceholders, coordinateFallbacks: coordinates.unresolved.size }
}
