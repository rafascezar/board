// Whole-folder drop and bulk media import with instant placeholders,
// neat grid layout, bounded concurrent hydration, and cancel support.
import {
	AssetRecordType,
	createShapeId,
	MediaHelpers,
	type Editor,
	type TLAsset,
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
const HYDRATION_CONCURRENCY = 6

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
	if (file.type && file.type !== 'application/octet-stream') return file.type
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

/** The same file with its MIME type filled in from the extension when the system left it blank (common for .mov and .webm). */
export function withInferredMediaType(file: File): File {
	if (file.type && file.type !== 'application/octet-stream') return file
	const type = inferMimeType(file)
	return type === 'application/octet-stream' ? file : new File([file], file.name, { type, lastModified: file.lastModified })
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
	return mediaCount >= 8 || Array.from(dt.files).some(file =>
		(!file.type || file.type === 'application/octet-stream') && SUPPORTED_VIDEO_EXT.test(file.name))
}

export async function extractMediaFromDataTransfer(dt: DataTransfer): Promise<{
	entries: MediaEntry[]
	folderName: string
}> {
	const items = Array.from(dt.items ?? [])
	const entries: MediaEntry[] = []
	let folderName = ''
	const webkitEntries: { entry: WebkitEntry; file: File | null }[] = []
	for (const item of items) {
		const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => WebkitEntry | null }).webkitGetAsEntry?.()
		if (entry) {
			if (entry.isDirectory && !folderName) folderName = entry.name
			// Grab the plain File now too: the drop's data is gone after the first await, and WebKit
			// can hand out file entries whose file() fails ("Path does not exist").
			webkitEntries.push({ entry, file: entry.isFile ? item.getAsFile() : null })
		}
	}
	if (webkitEntries.length) {
		for (const { entry, file } of webkitEntries) {
			const before = entries.length
			await walkEntry(entry, entries)
			if (entries.length === before && file && isSupportedMediaFile(file)) {
				entries.push({ file, relativePath: file.name })
			}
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

const FLUSH_INTERVAL_MS = 250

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

// Keep originals in tldraw's asset store (a Blob in IndexedDB, referenced as an `asset:` URL), the same
// place single-file drops use. Inlining them as data URLs put every photo inside the board document as a
// base64 string, so each save rewrote and each open re-read megabytes of text.
async function storeOriginal(editor: Editor, assetId: TLAssetId, type: 'image' | 'video', file: File, mimeType: string): Promise<string> {
	try {
		const draft = { id: assetId, type, typeName: 'asset', props: { name: file.name, src: null, w: 0, h: 0, mimeType, isAnimated: type === 'video' }, meta: {} } as TLAsset
		const { src } = await editor.uploadAsset(draft, file)
		if (src) return src
	} catch {
		// No asset store available: fall back to an inline data URL.
	}
	return readFileAsDataUrl(file)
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

	const placed: Array<{ shapeId: TLShapeId; file: File }> = []
	for (let i = 0; i < total; i += PLACEMENT_BATCH_SIZE) {
		if (signal.aborted) break
		const batch = mediaFiles.slice(i, i + PLACEMENT_BATCH_SIZE)
		const shapes = batch.map((file, offset) => {
			const index = i + offset
			const col = index % columns
			const row = Math.floor(index / columns)
			const shapeId = createShapeId()
			placed.push({ shapeId, file })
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

	return hydratePlaceholders(editor, placed, label, onProgress, signal)
}

/** Placeholder shapes on the current page whose import never finished (cancelled, failed, or cut off by a reload). */
export function findUnfinishedImports(editor: Editor): TLShapeId[] {
	const placeholderAssets = new Set(editor.getAssets().filter((asset) => asset.meta?.boardPlaceholder).map((asset) => asset.id))
	if (!placeholderAssets.size) return []
	return editor
		.getCurrentPageShapes()
		.filter((shape) => shape.type === 'image' && placeholderAssets.has((shape.props as { assetId?: TLAssetId }).assetId as TLAssetId))
		.map((shape) => shape.id)
}

/** Pair files with unfinished placeholders by file name and size (name alone when the size wasn't recorded). */
export function matchFilesToPlaceholders(editor: Editor, shapeIds: TLShapeId[], files: File[]) {
	const waiting = new Map<string, TLShapeId[]>()
	for (const id of shapeIds) {
		const meta = editor.getShape(id)?.meta
		const name = typeof meta?.boardFileName === 'string' ? meta.boardFileName : ''
		if (!name) continue
		const key = typeof meta?.boardFileSize === 'number' ? `${name}\u0000${meta.boardFileSize}` : name
		waiting.set(key, [...(waiting.get(key) ?? []), id])
	}
	const matched: { shapeId: TLShapeId; file: File }[] = []
	let unmatched: File[] = []
	for (const file of files) {
		const ids = waiting.get(`${file.name}\u0000${file.size}`) ?? waiting.get(file.name)
		const shapeId = ids?.shift()
		if (shapeId) matched.push({ shapeId, file })
		else unmatched.push(file)
	}
	// Dropping the same folder again to finish an import: the files that already made it in are skipped,
	// not imported a second time.
	if (matched.length && unmatched.length) {
		const onPage = new Set(
			editor.getCurrentPageShapes().map((shape) => `${shape.meta?.boardFileName}\u0000${shape.meta?.boardFileSize}`),
		)
		unmatched = unmatched.filter((file) => !onPage.has(`${file.name}\u0000${file.size}`))
	}
	return { matched, unmatched }
}

/** Fill existing placeholder shapes with their files, in place. */
export async function hydratePlaceholders(
	editor: Editor,
	placed: { shapeId: TLShapeId; file: File }[],
	label: string,
	onProgress: (progress: FolderImportProgress) => void,
	signal: AbortSignal,
): Promise<{ imported: number; failed: number }> {
	const total = placed.length
	// Hydrate real media in bounded concurrent batches so the UI stays 60fps responsive.
	// Finished images are applied together every FLUSH_INTERVAL_MS. Each store change re-renders tldraw's
	// whole shape layer, so batching per file (or even per frame) spent most of a big import re-rendering.
	const pendingAssets: TLImageAsset[] = []
	const pendingUpdates: { id: TLShapeId; type: 'image'; props: { assetId: TLAssetId; w: number; h: number; playing: boolean } }[] = []
	let flushScheduled: Promise<void> | null = null
	const flushPending = () => {
		if (!pendingAssets.length && !pendingUpdates.length) return
		const assets = pendingAssets.splice(0)
		const updates = pendingUpdates.splice(0).filter((u) => editor.getShape(u.id))
		editor.run(() => {
			if (assets.length) editor.createAssets(assets)
			if (updates.length) editor.updateShapes(updates)
		})
	}
	const scheduleFlush = () => {
		flushScheduled ??= new Promise<void>((resolve) => setTimeout(resolve, FLUSH_INTERVAL_MS)).then(() => { flushScheduled = null; flushPending() })
	}

	let completed = 0
	let failed = 0
	let cursor = 0

	const worker = async () => {
		while (cursor < placed.length && !signal.aborted) {
			const item = placed[cursor++]
			const mimeType = inferMimeType(item.file)
			try {
				if (mimeType.startsWith('video/')) {
					const assetId = AssetRecordType.createId()
					const src = await storeOriginal(editor, assetId, 'video', item.file, mimeType)
					if (signal.aborted) return
					const stored = await storeMediaAndGeneratePreviews(item.file, mimeType)
					if (stored?.hash) registerAssetMediaHash(assetId, stored.hash)
					editor.createAssets([
						{
							id: assetId,
							type: 'video',
							typeName: 'asset',
							props: {
								name: item.file.name,
								src,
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
					const assetId = AssetRecordType.createId()
					const [src, stored] = await Promise.all([
						storeOriginal(editor, assetId, 'image', item.file, mimeType),
						storeMediaAndGeneratePreviews(item.file, mimeType),
					])
					if (signal.aborted) return
					const dims = stored && stored.width > 0 && stored.height > 0
						? { w: stored.width, h: stored.height }
						: await probeDimensions(item.file, mimeType)
					if (stored?.hash) registerAssetMediaHash(assetId, stored.hash)
					const isAnimated = MediaHelpers.isAnimatedImageType(mimeType)
					const asset: TLImageAsset = {
						id: assetId,
						type: 'image',
						typeName: 'asset',
						props: {
							name: item.file.name,
							src,
							w: dims.w,
							h: dims.h,
							mimeType,
							isAnimated,
						},
						meta: stored ? { boardMediaHash: stored.hash, boardOriginalPath: stored.originalPath ?? '' } : {},
					}
					// Fit inside the neat placeholder cell preserving aspect ratio.
					const scale = Math.min(PLACEHOLDER_CELL_W / Math.max(dims.w, 1), PLACEHOLDER_CELL_H / Math.max(dims.h, 1))
					const displayW = Math.max(40, Math.round(dims.w * scale))
					const displayH = Math.max(40, Math.round(dims.h * scale))
					pendingAssets.push(asset)
					pendingUpdates.push({ id: item.shapeId, type: 'image', props: { assetId, w: displayW, h: displayH, playing: false } })
					scheduleFlush()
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
	flushPending()
	const survivors = placed.map((item) => item.shapeId).filter((id) => editor.getShape(id))
	if (survivors.length) editor.select(...survivors)
	return { imported: completed - failed, failed }
}
