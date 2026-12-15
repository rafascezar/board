import { AssetRecordType, createShapeId, toRichText, type Editor, type TLAsset, type TLShapeId } from 'tldraw'

export type MiroItem = {
	id?: string
	type?: string
	parent?: { id?: string }
	parentId?: string
	data?: { content?: string; text?: string; shape?: string; title?: string; url?: string; imageUrl?: string }
	geometry?: { width?: number; height?: number; rotation?: number }
	position?: { x?: number; y?: number; origin?: string; relativeTo?: string }
	style?: {
		fillColor?: string
		fillOpacity?: number | string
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
type ImageDownload = { asset: TLAsset; width: number; height: number }
export type MiroImportProgress = {
	phase: 'preparing' | 'images' | 'items' | 'finalizing'
	label: string
	completed: number
	total: number
	overallCompleted: number
	overallTotal: number
}

const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '-')
const shapeId = (id: string) => createShapeId(`miro-${safeId(id)}`)

const htmlToText = (value = '') => {
	// DOMParser builds an inert document: no images load and no handlers run,
	// unlike innerHTML on a live element, so untrusted Miro HTML stays text.
	const container = new DOMParser().parseFromString(value, 'text/html').body
	container.querySelectorAll('script,style,template').forEach((node) => node.remove())
	container.querySelectorAll('br').forEach((node) => node.replaceWith('\n'))
	container.querySelectorAll('p,div,li').forEach((node) => node.append('\n'))
	return (container.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

export const miroItemText = (item: MiroItem) => htmlToText(item.data?.content || item.data?.text || item.data?.title || '')

const isStickyNote = (type?: string) => type === 'sticky_note' || type === 'stickyNote' || type === 'note'

const stickyColor = (item: MiroItem) => {
	const value = (item.style?.fillColor || '').toLowerCase()
	if (value.includes('yellow') || value.includes('fff') || value.startsWith('#f')) return 'yellow'
	if (value.includes('blue') || value.startsWith('#0') || value.startsWith('#1')) return 'blue'
	if (value.includes('green') || value.startsWith('#2') || value.startsWith('#3')) return 'green'
	if (value.includes('red') || value.startsWith('#e')) return 'red'
	if (value.includes('orange') || value.startsWith('#d')) return 'orange'
	if (value.includes('violet') || value.includes('purple') || value.startsWith('#9')) return 'violet'
	return 'yellow'
}

function verifyStickyNoteTextMapping() {
	if (miroItemText({ data: { content: '<p>Content field</p>' } }) !== 'Content field') throw new Error('Miro sticky content regression')
	if (miroItemText({ data: { text: '<p>Text field</p>' } }) !== 'Text field') throw new Error('Miro sticky text fallback regression')
}
verifyStickyNoteTextMapping()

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

const bounds = (item: MiroItem, center: Point, fallbackSize?: { width: number; height: number }): Bounds => {
	const width = Math.max(item.geometry?.width ?? fallbackSize?.width ?? 180, 24)
	const height = Math.max(item.geometry?.height ?? fallbackSize?.height ?? 80, 24)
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

export const miroFill = (style?: MiroItem['style']): 'none' | 'solid' => {
	const fillColor = style?.fillColor?.trim().toLowerCase() ?? ''
	const rawOpacity = style?.fillOpacity
	const fillOpacity = rawOpacity === undefined || rawOpacity === null || rawOpacity === '' ? null : Number(rawOpacity)
	if (fillOpacity !== null && Number.isFinite(fillOpacity) && fillOpacity <= 0) return 'none'
	if (fillColor === 'transparent' || fillColor === 'none') return 'none'
	const rgbaAlpha = fillColor.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/)?.[1]
	if (rgbaAlpha !== undefined && Number(rgbaAlpha) <= 0) return 'none'
	if (/^#[0-9a-f]{8}$/.test(fillColor) && fillColor.endsWith('00')) return 'none'
	if (/^#[0-9a-f]{4}$/.test(fillColor) && fillColor.endsWith('0')) return 'none'
	if (fillOpacity !== null && Number.isFinite(fillOpacity) && fillOpacity > 0) return 'solid'
	return fillColor ? 'solid' : 'none'
}

function verifyMiroFillMapping() {
	const cases: Array<[MiroItem['style'], 'none' | 'solid']> = [
		[{ fillColor: '#f4cccc', fillOpacity: 0 }, 'none'],
		[{ fillColor: '#f4cccc', fillOpacity: '0' }, 'none'],
		[{ fillColor: 'transparent' }, 'none'],
		[{ fillColor: 'rgba(244, 204, 204, 0)' }, 'none'],
		[{ fillColor: '#f4cccc00' }, 'none'],
		[{ fillColor: '#f4cccc', fillOpacity: 1 }, 'solid'],
		[{ fillColor: '#f4cccc' }, 'solid'],
		[{ fillOpacity: 1 }, 'solid'],
	]
	for (const [style, expected] of cases) {
		if (miroFill(style) !== expected) throw new Error(`Miro fill regression: expected ${expected}`)
	}
}
verifyMiroFillMapping()

const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
	const reader = new FileReader()
	reader.onload = () => resolve(String(reader.result))
	reader.onerror = () => reject(reader.error)
	reader.readAsDataURL(blob)
})

const wait = (milliseconds: number) => new Promise((resolve) => window.setTimeout(resolve, milliseconds))

async function fetchWithRetry(input: RequestInfo | URL, init?: RequestInit, attempts = 3) {
	let lastResponse: Response | undefined
	for (let attempt = 0; attempt < attempts; attempt += 1) {
		try {
			const response = await fetch(input, init)
			lastResponse = response
			if (response.ok || (response.status !== 429 && response.status < 500)) return response
			const retryAfter = Number(response.headers.get('retry-after'))
			await wait(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt)
		} catch (error) {
			if (attempt === attempts - 1) throw error
			await wait(500 * 2 ** attempt)
		}
	}
	if (lastResponse) return lastResponse
	throw new Error('Image request failed before receiving a response.')
}

const originalResourceUrl = (value: string, redirect: boolean) => {
	const url = new URL(value)
	url.searchParams.set('format', 'original')
	url.searchParams.set('redirect', String(redirect))
	return url.toString()
}

async function imageSize(blob: Blob) {
	try {
		const bitmap = await createImageBitmap(blob)
		const size = { width: bitmap.width, height: bitmap.height }
		bitmap.close()
		return size
	} catch {
		return { width: 180, height: 80 }
	}
}

async function downloadOriginalImage(boardId: string, item: MiroItem, token: string) {
	if (!item.id) throw new Error('Image item has no ID.')
	const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
	const detailsResponse = await fetchWithRetry(
		`https://api.miro.com/v2/boards/${encodeURIComponent(boardId)}/images/${encodeURIComponent(item.id)}`,
		{ headers },
	)
	if (!detailsResponse.ok) throw new Error(`Image metadata returned HTTP ${detailsResponse.status}.`)
	const details = await detailsResponse.json() as MiroItem
	const resourceUrl = details.data?.imageUrl || item.data?.imageUrl || item.data?.url
	if (!resourceUrl) throw new Error('Miro did not return an image resource URL.')

	const resourceResponse = await fetchWithRetry(originalResourceUrl(resourceUrl, false), { headers })
	if (!resourceResponse.ok) throw new Error(`Image resource returned HTTP ${resourceResponse.status}.`)
	const contentType = resourceResponse.headers.get('content-type') ?? ''
	if (contentType.startsWith('image/')) return resourceResponse.blob()

	const resource = await resourceResponse.json() as Record<string, unknown>
	const signedUrl = [resource.url, resource.downloadUrl, resource.resourceUrl].find((value): value is string => typeof value === 'string')
	if (signedUrl) {
		const signedResponse = await fetchWithRetry(signedUrl)
		if (signedResponse.ok) {
			const blob = await signedResponse.blob()
			if (blob.type.startsWith('image/')) return blob
		}
	}

	const redirected = await fetchWithRetry(originalResourceUrl(resourceUrl, true), { headers, redirect: 'follow' })
	if (!redirected.ok) throw new Error(`Original image redirect returned HTTP ${redirected.status}.`)
	const blob = await redirected.blob()
	if (!blob.type.startsWith('image/')) throw new Error(`Original resource returned ${blob.type || 'an unknown content type'}.`)
	return blob
}

async function fetchImageAsset(boardId: string, item: MiroItem, token: string): Promise<ImageDownload> {
	if (!item.id) throw new Error('Image item has no ID.')
	const blob = await downloadOriginalImage(boardId, item, token)
	const natural = await imageSize(blob)
	return {
		asset: AssetRecordType.create({
			id: AssetRecordType.createId(`miro-${safeId(item.id)}`),
			type: 'image',
			props: {
				name: item.data?.title || `Miro image ${item.id}`,
				src: await blobToDataUrl(blob),
				w: natural.width,
				h: natural.height,
				mimeType: blob.type,
				isAnimated: false,
			},
			meta: { source: 'miro', sourceId: item.id },
		}),
		...natural,
	}
}

async function downloadImages(boardId: string, items: MiroItem[], token: string, onProgress?: (completed: number, total: number) => void, concurrency = 4) {
	const queue = items.filter((item) => item.type === 'image' && item.id)
	const downloads = new Map<string, ImageDownload>()
	const failures = new Map<string, string>()
	let next = 0
	let completed = 0
	onProgress?.(0, queue.length)
	const worker = async () => {
		while (next < queue.length) {
			const item = queue[next++]
			try {
				downloads.set(item.id as string, await fetchImageAsset(boardId, item, token))
			} catch (error) {
				failures.set(item.id as string, error instanceof Error ? error.message : 'Unknown image error.')
			} finally {
				completed += 1
				onProgress?.(completed, queue.length)
			}
		}
	}
	await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker))
	return { downloads, failures }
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

export async function importMiroItems(editor: Editor, items: MiroItem[], token: string, boardId: string, onProgress?: (progress: MiroImportProgress) => void) {
	const imageCount = items.filter((item) => item.type === 'image' && item.id).length
	const processableCount = items.filter((item) => item.id).length
	const imageWeight = 8
	const overallTotal = Math.max(1, imageCount * imageWeight + processableCount + 2)
	const report = (phase: MiroImportProgress['phase'], label: string, completed: number, total: number, overallCompleted: number) => onProgress?.({ phase, label, completed, total, overallCompleted, overallTotal })
	report('preparing', 'Preparing the destination board', 0, 1, 0)
	const previous = editor.getCurrentPageShapes().filter((shape) => shape.meta?.source === 'miro')
	if (previous.length) editor.deleteShapes(previous.map((shape) => shape.id))
	const previousAssets = editor.getAssets().filter((asset) => asset.meta?.source === 'miro')
	if (previousAssets.length) editor.deleteAssets(previousAssets.map((asset) => asset.id))
	const coordinates = resolveMiroCenters(items)
	report('preparing', 'Preparing the destination board', 1, 1, 1)
	const images = await downloadImages(boardId, items, token, (completed, total) => {
		report('images', total ? `Downloading original images ${completed} of ${total}` : 'No original images to download', completed, total, 1 + completed * imageWeight)
	})
	const frames = new Map<string, { id: TLShapeId; item: MiroItem }>()
	let imagePlaceholders = 0
	let imported = 0
	let processedItems = 0
	const itemProgressBase = 1 + imageCount * imageWeight

	for (const item of items.filter((candidate) => candidate.type === 'frame' && candidate.id)) {
		const id = shapeId(item.id as string)
		const box = bounds(item, coordinates.centers.get(item.id as string) ?? { x: 0, y: 0 })
		editor.createShape({
			id, type: 'frame', x: box.x, y: box.y, rotation: box.rotation,
			props: { w: box.width, h: box.height, name: miroItemText(item) || 'Miro frame' },
			meta: { source: 'miro', sourceId: item.id },
		})
		frames.set(item.id as string, { id, item })
		imported += 1
		processedItems += 1
		report('items', `Building editable items ${processedItems} of ${processableCount}`, processedItems, processableCount, itemProgressBase + processedItems)
	}

	for (const item of items) {
		if (!item.id || item.type === 'frame') continue
		const image = images.downloads.get(item.id)
		const fallbackScale = image ? Math.min(1, 800 / Math.max(image.width, image.height)) : 1
		const naturalFallback = image && !item.geometry?.width && !item.geometry?.height
			? { width: image.width * fallbackScale, height: image.height * fallbackScale }
			: undefined
		const box = bounds(item, coordinates.centers.get(item.id) ?? { x: 0, y: 0 }, naturalFallback)
		const base = {
			id: shapeId(item.id), ...parentPlacement(item, box, frames), rotation: box.rotation,
			meta: { source: 'miro', sourceId: item.id, sourceType: item.type },
		}
		const content = miroItemText(item)

		if (item.type === 'image') {
			if (image) {
				editor.createAssets([image.asset])
				editor.createShape({ ...base, type: 'image', props: { assetId: image.asset.id, w: box.width, h: box.height } })
				imported += 1
				processedItems += 1
				report('items', `Building editable items ${processedItems} of ${processableCount}`, processedItems, processableCount, itemProgressBase + processedItems)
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
			processedItems += 1
			report('items', `Building editable items ${processedItems} of ${processableCount}`, processedItems, processableCount, itemProgressBase + processedItems)
			continue
		}

		if (isStickyNote(item.type)) {
			const scale = Math.max(0.12, Math.max(box.width, box.height) / 200)
			const noteBox = { ...box, x: box.x + box.width / 2 - 100 * scale, y: box.y + box.height / 2 - 100 * scale, width: 200 * scale, height: 200 * scale }
			editor.createShape({
				...base, ...parentPlacement(item, noteBox, frames), type: 'note',
				props: {
					richText: toRichText(content), color: stickyColor(item), labelColor: 'black',
					font: 'sans', size: 'm', align: align(item.style), verticalAlign: 'middle', scale,
				},
			})
			imported += 1
			processedItems += 1
			report('items', `Building editable items ${processedItems} of ${processableCount}`, processedItems, processableCount, itemProgressBase + processedItems)
			continue
		}

		const label = content || (item.type === 'image' ? 'Miro image' : item.type === 'embed' ? 'Miro embed' : item.type === 'data_table_format' ? 'Miro table' : '')
		editor.createShape({
			...base, type: 'geo',
			props: {
				w: box.width, h: box.height, geo: geoType(item.data?.shape), richText: toRichText(label),
				font: 'sans', align: align(item.style), verticalAlign: 'middle', color: color(item),
				fill: miroFill(item.style), dash: 'solid',
			},
		})
		imported += 1
		processedItems += 1
		report('items', `Building editable items ${processedItems} of ${processableCount}`, processedItems, processableCount, itemProgressBase + processedItems)
	}

	report('finalizing', 'Fitting the imported board into view', 0, 1, overallTotal - 1)
	editor.zoomToFit({ animation: { duration: 200 } })
	report('finalizing', 'Import complete', 1, 1, overallTotal)
	return {
		imported,
		imagesImported: images.downloads.size,
		imagePlaceholders,
		imageFailures: Array.from(images.failures.values()),
		coordinateFallbacks: coordinates.unresolved.size,
	}
}
