import { convertToExcalidrawElements } from '@excalidraw/excalidraw'
import type { BinaryFileData, DataURL } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement, FileId } from '@excalidraw/excalidraw/element/types'

export type MiroItem = {
	id?: string
	type?: string
	parent?: { id?: string }
	parentId?: string
	data?: {
		content?: string
		shape?: string
		title?: string
		url?: string
		imageUrl?: string
	}
	geometry?: {
		width?: number
		height?: number
		rotation?: number
	}
	position?: {
		x?: number
		y?: number
		origin?: string
		relativeTo?: string
	}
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

type Skeleton = Parameters<typeof convertToExcalidrawElements>[0] extends (infer T)[] | null ? T : never

const safeId = (id: string) => `miro-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`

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
		if (item.position?.relativeTo === 'parent_top_left' && parentId) {
			const parent = byId.get(parentId)
			if (parent) {
				const parentCenter = resolve(parent)
				center = {
					x: parentCenter.x - (parent.geometry?.width ?? 0) / 2 + center.x,
					y: parentCenter.y - (parent.geometry?.height ?? 0) / 2 + center.y,
				}
			} else unresolved.add(item.id)
		} else if (item.position?.relativeTo === 'parent_center' && parentId) {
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

// Regression guard for Miro's documented parent_top_left coordinate contract.
// Frame center (1000,500), 400x300; child local center (100,75) => (900,425).
function verifyParentRelativeCoordinates() {
	const result = resolveMiroCenters([
		{ id: 'frame', geometry: { width: 400, height: 300 }, position: { x: 1000, y: 500, relativeTo: 'canvas_center' } },
		{ id: 'child', parent: { id: 'frame' }, geometry: { width: 40, height: 20 }, position: { x: 100, y: 75, relativeTo: 'parent_top_left' } },
	]).centers.get('child')
	if (!result || result.x !== 900 || result.y !== 425) throw new Error('Miro parent coordinate regression')
}

verifyParentRelativeCoordinates()

const geometry = (item: MiroItem, center?: Point) => {
	const width = Math.max(item.geometry?.width ?? 180, 24)
	const height = Math.max(item.geometry?.height ?? 80, 24)
	const itemCenter = center ?? { x: item.position?.x ?? 0, y: item.position?.y ?? 0 }
	return {
		// Miro keeps placement in `position`; `geometry` only contains size and rotation.
		// Both Miro and Excalidraw use a canvas-centered coordinate system, but Miro's
		// item position is its center while Excalidraw expects the top-left corner.
		x: itemCenter.x - width / 2,
		y: itemCenter.y - height / 2,
		width,
		height,
		angle: ((item.geometry?.rotation ?? 0) * Math.PI) / 180,
	}
}

const sharedStyle = (item: MiroItem) => ({
	strokeColor: item.style?.borderColor || item.style?.color || '#1f2937',
	backgroundColor: item.style?.fillColor || 'transparent',
	fillStyle: 'solid' as const,
	strokeWidth: Math.max(item.style?.borderWidth ?? 1, 1),
	roughness: 0,
	opacity: Math.round(Math.min(Math.max(item.style?.opacity ?? 1, 0), 1) * 100),
})

const blobToDataUrl = (blob: Blob) =>
	new Promise<DataURL>((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(reader.result as DataURL)
		reader.onerror = () => reject(reader.error)
		reader.readAsDataURL(blob)
	})

async function imageSkeleton(item: MiroItem, token: string, center?: Point) {
	const imageUrl = item.data?.imageUrl || item.data?.url
	if (!imageUrl || !item.id) return null
	try {
		const response = await fetch(imageUrl, { headers: { Authorization: `Bearer ${token}` } })
		if (!response.ok) return null
		const blob = await response.blob()
		if (!blob.type.startsWith('image/')) return null
		const fileId = safeId(`file-${item.id}`) as FileId
		const file: BinaryFileData = {
			id: fileId,
			dataURL: await blobToDataUrl(blob),
			mimeType: blob.type as BinaryFileData['mimeType'],
			created: Date.now(),
		}
		return {
			skeleton: { type: 'image', id: safeId(item.id), fileId, ...geometry(item, center), ...sharedStyle(item) } as Skeleton,
			file,
		}
	} catch {
		return null
	}
}

export async function convertMiroItems(items: MiroItem[], token: string) {
	const skeletons: Skeleton[] = []
	const files: BinaryFileData[] = []
	let imagePlaceholders = 0
	const coordinates = resolveMiroCenters(items)

	for (const item of items) {
		if (!item.id) continue
		const id = safeId(item.id)
		const center = coordinates.centers.get(item.id)
		const box = geometry(item, center)
		const style = sharedStyle(item)
		const content = htmlToText(item.data?.content || item.data?.title || '')

		if (item.type === 'image') {
			const image = await imageSkeleton(item, token, center)
			if (image) {
				skeletons.push(image.skeleton)
				files.push(image.file)
				continue
			}
			imagePlaceholders += 1
		}

		if (item.type === 'text') {
			skeletons.push({
				type: 'text', id, text: content || 'Text', ...box, ...style,
				fontSize: Math.max(item.style?.fontSize ?? 20, 8), fontFamily: 2,
				textAlign: item.style?.textAlign ?? 'left', verticalAlign: 'top',
			} as Skeleton)
			continue
		}

		if (item.type === 'frame') {
			skeletons.push({ type: 'frame', id, children: [], name: content || 'Miro frame', ...box, ...style } as Skeleton)
			continue
		}

		const shape = item.data?.shape
		const type = shape === 'circle' || shape === 'oval' ? 'ellipse' : shape === 'rhombus' || shape === 'diamond' ? 'diamond' : 'rectangle'
		const label = content || (item.type === 'image' ? 'Miro image' : item.type === 'embed' ? 'Miro embed' : item.type === 'data_table_format' ? 'Miro table' : '')
		skeletons.push({
			type, id, ...box, ...style,
			...(label ? { label: { text: label, fontSize: Math.max(item.style?.fontSize ?? 16, 8), fontFamily: 2 } } : {}),
		} as Skeleton)
	}

	return {
		elements: convertToExcalidrawElements(skeletons, { regenerateIds: false }) as readonly ExcalidrawElement[],
		files,
		imagePlaceholders,
		coordinateFallbacks: coordinates.unresolved.size,
	}
}
