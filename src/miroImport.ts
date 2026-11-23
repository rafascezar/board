import { convertToExcalidrawElements } from '@excalidraw/excalidraw'
import type { BinaryFileData, DataURL } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement, FileId } from '@excalidraw/excalidraw/element/types'

export type MiroItem = {
	id?: string
	type?: string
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

type Skeleton = Parameters<typeof convertToExcalidrawElements>[0] extends (infer T)[] | null ? T : never

const safeId = (id: string) => `miro-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`

const htmlToText = (value = '') => {
	const container = document.createElement('div')
	container.innerHTML = value
	container.querySelectorAll('br').forEach((node) => node.replaceWith('\n'))
	container.querySelectorAll('p,div,li').forEach((node) => node.append('\n'))
	return (container.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

const geometry = (item: MiroItem) => {
	const width = Math.max(item.geometry?.width ?? 180, 24)
	const height = Math.max(item.geometry?.height ?? 80, 24)
	return {
		// Miro keeps placement in `position`; `geometry` only contains size and rotation.
		// Both Miro and Excalidraw use a canvas-centered coordinate system, but Miro's
		// item position is its center while Excalidraw expects the top-left corner.
		x: (item.position?.x ?? 0) - width / 2,
		y: (item.position?.y ?? 0) - height / 2,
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

async function imageSkeleton(item: MiroItem, token: string) {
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
			skeleton: { type: 'image', id: safeId(item.id), fileId, ...geometry(item), ...sharedStyle(item) } as Skeleton,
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

	for (const item of items) {
		if (!item.id) continue
		const id = safeId(item.id)
		const box = geometry(item)
		const style = sharedStyle(item)
		const content = htmlToText(item.data?.content || item.data?.title || '')

		if (item.type === 'image') {
			const image = await imageSkeleton(item, token)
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
	}
}
