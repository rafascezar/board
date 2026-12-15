// Whole-folder drop and bulk media import with instant placeholders,
// neat grid layout, bounded concurrent hydration, and cancel support.
import {
	AssetRecordType,
	createShapeId,
	MediaHelpers,
	type Editor,
	type TLAssetId,
	type TLImageAsset,
	type TLShapeId,
} from 'tldraw'
import { registerAssetMediaHash, storeMediaAndGeneratePreviews } from './desktopMedia'

export type FolderImportProgress = {
	label: string
	completed: number
	total: number
	failed: number
	phase: 'scanning' | 'placing' | 'hydrating'
	cancelled: boolean
}

type MediaEntry = {
	file: File
	relativePath: string
}

const SUPPORTED_IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|svg|bmp)$/i
const SUPPORTED_VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i
const PLACEHOLDER_CELL_W = 280
const PLACEHOLDER_CELL_H = 210
const GRID_GAP = 24
const PLACEMENT_BATCH_SIZE = 60
const HYDRATION_CONCURRENCY = 4

// Tiny neutral warm-paper SVG placeholder so 500+ placeholders appear immediately with zero memory spike.
const PLACEHOLDER_SVG =
	'data:image/svg+xml;utf8,' +
	encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" width="280" height="210" viewBox="0 0 280 210"><rect width="280" height="210" rx="8" fill="#ede8f6"/><rect x="112" y="82" width="56" height="46" rx="6" fill="#d8cef0"/><circle cx="128" cy="98" r="5" fill="#9c86c9"/><path d="M118 122l14-14 10 10 8-8 12 12z" fill="#9c86c9"/></svg>`,
	)

function isSupportedMediaFile(file: File): boolean {
	if (file.type.startsWith('image/') || file.type.startsWith('video/')) return true
	return SUPPORTED_IMAGE_EXT.test(file.name) || SUPPORTED_VIDEO_EXT.test(file.name)
}

function inferMimeType(file: File): string {
	if (file.type) return file.type
	const name = file.name.toLowerCase()
	if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg'
	if (name.endsWith('.png')) return 'image/png'
	if (name.endsWith('.webp')) return 'image/webp'
	if (name.endsWith('.gif')) return 'image/gif'
	if (name.endsWith('.avif')) return 'image/avif'
	if (name.endsWith('.svg')) return 'image/svg+xml'
	if (name.endsWith('.mp4') || name.endsWith('.m4v')) return 'video/mp4'
	if (name.endsWith('.webm')) return 'video/webm'
	if (name.endsWith('.mov')) return 'video/quicktime'
	return 'application/octet-stream'
}

type WebkitEntry = {
	isFile: boolean
	isDirectory: boolean
	name: string
	fullPath: string
	file?: (cb: (file: File) => void, err?: (e: unknown) => void) => void
	createReader?: () => { readEntries: (cb: (entries: WebkitEntry[]) => void, err?: (e: unknown) => void) => void }
}

async function readDirectoryEntries(entry: WebkitEntry): Promise<WebkitEntry[]> {
	if (!entry.createReader) return []
	const reader = entry.createReader()
	const all: WebkitEntry[] = []
	for (;;) {
		const batch = await new Promise<WebkitEntry[]>((resolve) => {
			reader.readEntries(resolve, () => resolve([]))
		})
		if (!batch.length) break
		all.push(...batch)
	}
	return all
}

async function walkEntry(entry: WebkitEntry, out: MediaEntry[]): Promise<void> {
	if (entry.isFile && entry.file) {
		const file = await new Promise<File | null>((resolve) => {
			entry.file!(resolve, () => resolve(null))
		})
		if (file && isSupportedMediaFile(file)) {
			out.push({ file, relativePath: entry.fullPath || file.name })
		}
		return
	}
	if (entry.isDirectory) {
		const children = await readDirectoryEntries(entry)
		children.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
		for (const child of children) {
			await walkEntry(child, out)
		}
	}
}

export function dataTransferHasFolderOrBulkMedia(dt: DataTransfer | null): boolean {
	if (!dt) return false
	const items = Array.from(dt.items ?? [])
	for (const item of items) {
		const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => WebkitEntry | null }).webkitGetAsEntry?.()
		if (entry?.isDirectory) return true
	}
	const mediaCount = items.filter((item) => item.kind === 'file').length
	return mediaCount >= 8
}

export async function extractMediaFromDataTransfer(dt: DataTransfer): Promise<{
	entries: MediaEntry[]
	folderName: string
}> {
	const items = Array.from(dt.items ?? [])
	const entries: MediaEntry[] = []
	let folderName = ''
	const webkitEntries: WebkitEntry[] = []
	for (const item of items) {
		const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => WebkitEntry | null }).webkitGetAsEntry?.()
		if (entry) {
			if (entry.isDirectory && !folderName) folderName = entry.name
			webkitEntries.push(entry)
		}
	}
	if (webkitEntries.length) {
		for (const entry of webkitEntries) {
			await walkEntry(entry, entries)
		}
	} else {
		for (const file of Array.from(dt.files ?? [])) {
			if (isSupportedMediaFile(file)) {
				entries.push({ file, relativePath: file.webkitRelativePath || file.name })
			}
		}
	}
	entries.sort((a, b) => a.relativePath.localeCompare(b.relativePath, undefined, { numeric: true }))
	return { entries, folderName: folderName || `${entries.length} files` }
}

function nextFrame(): Promise<void> {
	return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

function readFileAsDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result ?? ''))
		reader.onerror = () => reject(reader.error ?? new Error('Could not read file'))
		reader.readAsDataURL(file)
	})
}

async function probeDimensions(file: File, mimeType: string): Promise<{ w: number; h: number }> {
	if (mimeType.startsWith('image/') && mimeType !== 'image/svg+xml') {
		try {
			const bitmap = await createImageBitmap(file)
			const w = bitmap.width
			const h = bitmap.height
			bitmap.close()
			if (w > 0 && h > 0) return { w, h }
		} catch {
			// Fall back below
		}
	}
	return { w: PLACEHOLDER_CELL_W, h: PLACEHOLDER_CELL_H }
}

export async function importMediaFilesWithPlaceholders(
	editor: Editor,
	files: File[],
	origin: { x: number; y: number },
	label: string,
	onProgress: (progress: FolderImportProgress) => void,
	signal: AbortSignal,
): Promise<{ imported: number; failed: number }> {
	const mediaFiles = files.filter(isSupportedMediaFile)
	if (!mediaFiles.length) return { imported: 0, failed: 0 }

	const total = mediaFiles.length
	const columns = Math.max(1, Math.ceil(Math.sqrt(total)))
	const placeholderAssetId: TLAssetId = AssetRecordType.createId()

	editor.createAssets([
		{
			id: placeholderAssetId,
			type: 'image',
			typeName: 'asset',
			props: {
				name: 'Loading placeholder',
				src: PLACEHOLDER_SVG,
				w: PLACEHOLDER_CELL_W,
				h: PLACEHOLDER_CELL_H,
				mimeType: 'image/svg+xml',
				isAnimated: false,
			},
			meta: { boardPlaceholder: true },
		},
	])

	onProgress({ label, completed: 0, total, failed: 0, phase: 'placing', cancelled: false })
	editor.markHistoryStoppingPoint(`Import ${label}`)

	const placed: Array<{ shapeId: TLShapeId; file: File; col: number; row: number }> = []
	for (let i = 0; i < total; i += PLACEMENT_BATCH_SIZE) {
		if (signal.aborted) break
		const batch = mediaFiles.slice(i, i + PLACEMENT_BATCH_SIZE)
		const shapes = batch.map((file, offset) => {
			const index = i + offset
			const col = index % columns
			const row = Math.floor(index / columns)
			const shapeId = createShapeId()
			placed.push({ shapeId, file, col, row })
			return {
				id: shapeId,
				type: 'image' as const,
				x: origin.x + col * (PLACEHOLDER_CELL_W + GRID_GAP),
				y: origin.y + row * (PLACEHOLDER_CELL_H + GRID_GAP),
				props: {
					assetId: placeholderAssetId,
					w: PLACEHOLDER_CELL_W,
					h: PLACEHOLDER_CELL_H,
					altText: file.name,
					playing: false,
				},
				meta: {
					boardFileName: file.name,
					boardFileSize: file.size,
					boardImportedAt: new Date().toISOString(),
				},
			}
		})
		editor.createShapes(shapes)
		await nextFrame()
	}

	if (placed.length) {
		editor.select(...placed.map((item) => item.shapeId))
	}

	// Hydrate real media in bounded concurrent batches so the UI stays 60fps responsive.
	let completed = 0
	let failed = 0
	let cursor = 0

	const worker = async () => {
		while (cursor < placed.length && !signal.aborted) {
			const item = placed[cursor++]
			const mimeType = inferMimeType(item.file)
			try {
				if (mimeType.startsWith('video/')) {
					const dataUrl = await readFileAsDataUrl(item.file)
					if (signal.aborted) return
					const assetId = AssetRecordType.createId()
					const stored = await storeMediaAndGeneratePreviews(item.file, mimeType)
					if (stored?.hash) registerAssetMediaHash(assetId, stored.hash)
					editor.createAssets([
						{
							id: assetId,
							type: 'video',
							typeName: 'asset',
							props: {
								name: item.file.name,
								src: dataUrl,
								w: 480,
								h: 270,
								mimeType,
								isAnimated: true,
							},
							meta: stored ? { boardMediaHash: stored.hash, boardOriginalPath: stored.originalPath ?? '' } : {},
						},
					])
					const existing = editor.getShape(item.shapeId)
					if (existing) {
						editor.deleteShapes([item.shapeId])
						editor.createShapes([
							{
								id: createShapeId(),
								type: 'video',
								x: existing.x,
								y: existing.y,
								props: {
									assetId,
									w: PLACEHOLDER_CELL_W,
									h: Math.round((PLACEHOLDER_CELL_W * 9) / 16),
									playing: false,
									autoplay: false,
									time: 0,
								},
								meta: { boardFileName: item.file.name, boardFileSize: item.file.size },
							},
						])
					}
				} else {
					const [dataUrl, stored] = await Promise.all([
						readFileAsDataUrl(item.file),
						storeMediaAndGeneratePreviews(item.file, mimeType),
					])
					if (signal.aborted) return
					const dims = stored && stored.width > 0 && stored.height > 0
						? { w: stored.width, h: stored.height }
						: await probeDimensions(item.file, mimeType)
					const assetId = AssetRecordType.createId()
					if (stored?.hash) registerAssetMediaHash(assetId, stored.hash)
					const isAnimated = MediaHelpers.isAnimatedImageType(mimeType)
					const asset: TLImageAsset = {
						id: assetId,
						type: 'image',
						typeName: 'asset',
						props: {
							name: item.file.name,
							src: dataUrl,
							w: dims.w,
							h: dims.h,
							mimeType,
							isAnimated,
						},
						meta: stored ? { boardMediaHash: stored.hash, boardOriginalPath: stored.originalPath ?? '' } : {},
					}
					editor.createAssets([asset])
					// Fit inside the neat placeholder cell preserving aspect ratio.
					const scale = Math.min(PLACEHOLDER_CELL_W / Math.max(dims.w, 1), PLACEHOLDER_CELL_H / Math.max(dims.h, 1))
					const displayW = Math.max(40, Math.round(dims.w * scale))
					const displayH = Math.max(40, Math.round(dims.h * scale))
					if (editor.getShape(item.shapeId)) {
						editor.updateShape({
							id: item.shapeId,
							type: 'image',
							props: { assetId, w: displayW, h: displayH, playing: false },
						})
					}
				}
			} catch {
				failed += 1
			} finally {
				completed += 1
				onProgress({
					label,
					completed,
					total,
					failed,
					phase: 'hydrating',
					cancelled: signal.aborted,
				})
			}
		}
	}

	await Promise.all(Array.from({ length: Math.min(HYDRATION_CONCURRENCY, placed.length) }, () => worker()))
	return { imported: completed - failed, failed }
}
