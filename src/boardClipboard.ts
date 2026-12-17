// Enhanced Ctrl+C / Ctrl+V media clipboard support:
// - In the Tauri desktop app: stages the original untouched file(s) (images, GIFs, MP4s) with their
//   exact custom/original filenames and writes BOTH native OS file-drop (CF_HDROP on Windows,
//   NSPasteboard file URLs on macOS) AND Board's `<div data-tldraw>` HTML to the clipboard.
//   That lets you Ctrl+V renamed files straight into Windows Explorer / Finder / Premiere / Figma /
//   Discord while still pasting natively into any Board with full metadata intact.
// - In web browsers (Chrome/Edge): for images, GIFs, and videos, writes BOTH Board's `<div data-tldraw>`
//   HTML (preserving full video/GIF/image + custom name + crop + paused frame for Board -> Board)
//   AND `image/png` (full image, or current paused frame for GIFs & videos) so pasting into Figma,
//   Photoshop, Slack, or Discord always works.
// - On paste inside Board, prefers `<div data-tldraw>` over the companion `image/png` / file entry
//   so Board-to-Board copy never degrades a video, GIF, or named image into an unnamed PNG.
import type { Editor, TLContent, TLImageShape, TLShape, TLVideoShape } from 'tldraw'
import { getAssetMediaHash, invokeDesktop, isDesktopApp } from './desktopMedia'
import { sanitizeDownloadFileName } from './boardNaming'
import { getArrangeShapes } from './boardPowerTools'
import { getVideoCrop } from './boardMediaState'
import { getGifController } from './gifDecoder'

type DesktopClipboardFile = {
	fileName: string
	hash?: string
	bytesBase64?: string
}

function buildTldrawClipboardHtml(editor: Editor): string | null {
	const selectedIds = editor.getSelectedShapeIds()
	if (!selectedIds.length) return null
	const content = editor.getContentFromCurrentPage(selectedIds)
	if (!content) return null
	const payload = JSON.stringify({
		type: 'application/tldraw',
		kind: 'content',
		version: 2,
		data: content,
	}).replace(/<\//g, '<\\/')
	return `<div data-tldraw>${payload}</div>`
}

function mimeToExt(mime: string): string {
	const raw = (mime.split('/')[1] || '').split(';')[0].toLowerCase()
	if (raw === 'jpeg') return 'jpg'
	if (raw === 'svg+xml') return 'svg'
	if (raw === 'quicktime') return 'mov'
	return raw || 'bin'
}

function resolveShapeFileName(editor: Editor, shape: TLImageShape | TLVideoShape, fallbackMime = ''): string {
	const meta = (shape.meta ?? {}) as Record<string, unknown>
	const asset = shape.props.assetId ? editor.getAsset(shape.props.assetId) : undefined
	const customName =
		typeof meta.boardName === 'string' && meta.boardName.trim()
			? sanitizeDownloadFileName(meta.boardName)
			: ''
	const origName =
		(typeof meta.boardFileName === 'string' && meta.boardFileName) ||
		(asset && 'name' in asset.props && typeof asset.props.name === 'string' && asset.props.name) ||
		''
	const assetMime =
		asset && 'mimeType' in asset.props && typeof asset.props.mimeType === 'string' ? asset.props.mimeType : ''
	const origExtMatch = origName.match(/\.([a-z0-9]{2,5})$/i)
	const ext = (origExtMatch?.[1] || mimeToExt(fallbackMime || assetMime) || (shape.type === 'video' ? 'mp4' : 'png')).toLowerCase()
	const rawName = customName || sanitizeDownloadFileName(origName) || `board-${shape.type}`
	const hasExt = /\.[a-z0-9]{2,5}$/i.test(rawName)
	return hasExt ? rawName : `${rawName}.${ext}`
}

async function blobToBase64(blob: Blob): Promise<string> {
	return new Promise<string>((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => {
			const res = String(reader.result ?? '')
			const comma = res.indexOf(',')
			resolve(comma >= 0 ? res.slice(comma + 1) : res)
		}
		reader.onerror = () => reject(new Error('Could not read file bytes'))
		reader.readAsDataURL(blob)
	})
}

async function blobToPngBlob(blob: Blob): Promise<Blob> {
	if (blob.type === 'image/png') return blob
	const bitmap = await createImageBitmap(blob)
	try {
		const canvas = document.createElement('canvas')
		canvas.width = bitmap.width
		canvas.height = bitmap.height
		const ctx = canvas.getContext('2d')
		if (!ctx) throw new Error('Could not create canvas context')
		ctx.drawImage(bitmap, 0, 0)
		const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
		if (!png) throw new Error('PNG conversion failed')
		return png
	} finally {
		bitmap.close()
	}
}

async function resolveImageOrGifAsPngBlob(editor: Editor, shape: TLImageShape): Promise<Blob> {
	// For animated GIFs decoded onto canvas, grab the exact current paused frame.
	const gifCtrl = getGifController(shape.id)
	if (gifCtrl) {
		const still = await gifCtrl.grabStillBlob()
		if (still) return still
	}
	const assetId = shape.props.assetId
	if (!assetId) throw new Error('No image asset')
	const url = await editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: true })
	if (!url) throw new Error('Image URL unavailable')
	const res = await fetch(url)
	if (!res.ok) throw new Error('Failed to fetch image')
	const blob = await res.blob()
	return blobToPngBlob(blob)
}

async function resolveVideoFrameAsPngBlob(editor: Editor, shape: TLVideoShape): Promise<Blob> {
	const token = shape.id.split(':')[1]
	const videoEl = editor.getContainer().querySelector<HTMLVideoElement>(`.tl-video-shape-${CSS.escape(token)}`)
	if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
		throw new Error('Video frame not ready')
	}
	const crop = getVideoCrop(shape)
	const sx = crop ? Math.round(crop.topLeft.x * videoEl.videoWidth) : 0
	const sy = crop ? Math.round(crop.topLeft.y * videoEl.videoHeight) : 0
	const sw = crop ? Math.max(1, Math.round((crop.bottomRight.x - crop.topLeft.x) * videoEl.videoWidth)) : videoEl.videoWidth
	const sh = crop ? Math.max(1, Math.round((crop.bottomRight.y - crop.topLeft.y) * videoEl.videoHeight)) : videoEl.videoHeight
	const canvas = document.createElement('canvas')
	canvas.width = sw
	canvas.height = sh
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Could not create canvas context')
	ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, sw, sh)
	const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
	if (!png) throw new Error('Video frame PNG conversion failed')
	return png
}

async function buildDesktopClipboardFiles(
	editor: Editor,
	mediaShapes: Array<TLImageShape | TLVideoShape>,
): Promise<DesktopClipboardFile[]> {
	const out: DesktopClipboardFile[] = []
	for (const shape of mediaShapes) {
		const assetId = shape.props.assetId
		if (!assetId) continue
		const meta = (shape.meta ?? {}) as Record<string, unknown>
		const hash =
			getAssetMediaHash(assetId) ||
			(typeof meta.boardMediaHash === 'string' && meta.boardMediaHash ? meta.boardMediaHash : undefined)
		if (hash) {
			out.push({ fileName: resolveShapeFileName(editor, shape), hash })
			continue
		}
		try {
			const url = await editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: true })
			if (!url) continue
			const res = await fetch(url)
			if (!res.ok) continue
			const blob = await res.blob()
			const bytesBase64 = await blobToBase64(blob)
			out.push({
				fileName: resolveShapeFileName(editor, shape, blob.type),
				bytesBase64,
			})
		} catch {
			// Skip unreadable items rather than failing the whole batch.
		}
	}
	return out
}

function writeBrowserClipboardFallback(html: string, plainText: string) {
	if (typeof navigator === 'undefined') return
	if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
		void navigator.clipboard
			.write([
				new ClipboardItem({
					'text/html': new Blob([html], { type: 'text/html' }),
					'text/plain': new Blob([plainText || ' '], { type: 'text/plain' }),
				}),
			])
			.catch(() => {
				void navigator.clipboard?.writeText?.(html).catch(() => undefined)
			})
	} else {
		void navigator.clipboard?.writeText?.(html).catch(() => undefined)
	}
}

function isInTextInput(target: EventTarget | null): boolean {
	if (!(target instanceof Element)) return false
	if (target instanceof HTMLElement && target.isContentEditable) return true
	return Boolean(
		target.closest(
			'input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [role="dialog"], [role="menu"]',
		),
	)
}

/**
 * Intercepts native Ctrl+C / Cmd+C when media shapes (images, GIFs, videos) are selected on canvas.
 */
export function handleEnhancedMediaCopy(
	editor: Editor,
	event: ClipboardEvent,
	onToast?: (message: string) => void,
): boolean {
	if (event.defaultPrevented || editor.getEditingShapeId()) return false
	if (isInTextInput(event.target)) return false
	const domSelection = window.getSelection()?.toString()
	if (domSelection) return false

	const selectedIds = editor.getSelectedShapeIds()
	if (!selectedIds.length) return false

	const arrangeShapes = getArrangeShapes(editor)
	const mediaShapes = arrangeShapes.filter(
		(s): s is TLImageShape | TLVideoShape => s.type === 'image' || s.type === 'video',
	)
	if (!mediaShapes.length) return false

	const tldrawHtml = buildTldrawClipboardHtml(editor)
	if (!tldrawHtml) return false

	// Desktop app (Tauri): copy ALL selected media items (images, GIFs, MP4s) as real OS files with
	// their custom/original names alongside Board's `<div data-tldraw>` HTML payload.
	if (isDesktopApp()) {
		event.preventDefault()
		event.stopImmediatePropagation()
		const firstLabel = resolveShapeFileName(editor, mediaShapes[0])
		const label = mediaShapes.length === 1 ? `Copied ${firstLabel}` : `Copied ${mediaShapes.length} files`
		void (async () => {
			const files = await buildDesktopClipboardFiles(editor, mediaShapes)
			if (!files.length) {
				writeBrowserClipboardFallback(tldrawHtml, firstLabel)
				return
			}
			const count = await invokeDesktop<number>('copy_files_to_clipboard', {
				files,
				tldrawHtml,
			})
			if (count && count > 0) {
				onToast?.(label)
			} else {
				writeBrowserClipboardFallback(tldrawHtml, firstLabel)
			}
		})()
		return true
	}

	// Web browser: when a single image, GIF, or video is selected and Async Clipboard API is available,
	// write BOTH Board's `text/html` (full video/GIF/image + custom name + crop) and `image/png`
	// (the photo, or current paused frame for GIFs & videos) so pasting into other apps works too.
	const only: TLShape | null = selectedIds.length === 1 ? editor.getOnlySelectedShape() : null
	if (
		only &&
		(only.type === 'image' || only.type === 'video') &&
		typeof navigator !== 'undefined' &&
		Boolean(navigator.clipboard?.write) &&
		typeof ClipboardItem !== 'undefined'
	) {
		event.preventDefault()
		event.stopImmediatePropagation()
		const fileName = resolveShapeFileName(editor, only)
		const htmlBlob = new Blob([tldrawHtml], { type: 'text/html' })
		const textBlob = new Blob([fileName], { type: 'text/plain' })
		const pngPromise =
			only.type === 'video'
				? resolveVideoFrameAsPngBlob(editor, only)
				: resolveImageOrGifAsPngBlob(editor, only)

		void navigator.clipboard
			.write([
				new ClipboardItem({
					'text/html': htmlBlob,
					'text/plain': textBlob,
					'image/png': pngPromise,
				}),
			])
			.then(() => {
				onToast?.(`Copied ${fileName}`)
			})
			.catch(() => {
				writeBrowserClipboardFallback(tldrawHtml, fileName)
				onToast?.(`Copied ${fileName}`)
			})
		return true
	}

	return false
}

/**
 * Intercepts native Ctrl+V / Cmd+V inside Board so our `<div data-tldraw>` payload takes priority
 * over the companion `image/png` or OS file entry when pasting Board -> Board.
 */
export function handleEnhancedBoardPaste(editor: Editor, event: ClipboardEvent): boolean {
	if (event.defaultPrevented || editor.getIsReadonly() || editor.getEditingShapeId()) return false
	if (isInTextInput(event.target)) return false
	const html = event.clipboardData?.getData('text/html') ?? ''
	if (!html.includes('data-tldraw')) return false
	const match = html.match(/<div data-tldraw[^>]*>([\s\S]*?)<\/div>/)
	if (!match?.[1]) return false
	try {
		const parsed = JSON.parse(match[1]) as { type?: string; version?: number; data?: TLContent }
		if (parsed.type !== 'application/tldraw' || parsed.version !== 2 || !parsed.data) return false
		event.preventDefault()
		event.stopImmediatePropagation()
		const point = editor.inputs.getCurrentPagePoint() ?? editor.getViewportPageBounds().center
		editor.markHistoryStoppingPoint('paste')
		void editor.putExternalContent({
			type: 'tldraw',
			content: parsed.data,
			point,
		})
		return true
	} catch {
		return false
	}
}
