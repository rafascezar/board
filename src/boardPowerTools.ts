// Phase 4 Power Tools + Phase 5 Grab-a-still:
// Match size, crop & mask presets, sort selection, auto-layout board, download originals, grab still frame.
import {
	AssetRecordType,
	createShapeId,
	type Editor,
	type TLAssetId,
	type TLImageShape,
	type TLShape,
	type TLShapeId,
	type TLVideoShape,
} from 'tldraw'
import type { GifController } from './gifDecoder'
import { smoothZoomToFit } from './boardCamera'
import { getShapeDisplayName, sanitizeDownloadFileName, stripFileExtension } from './boardNaming'
import { getVideoCrop } from './boardMediaState'
import { getPile } from './boardPiles'

/**
 * Groups and frames are containers: selected on their own they move as one, but arranging
 * them means arranging what's inside. When exactly one group or frame is selected, return
 * its direct children; otherwise the selection itself (containers among several items stay units).
 */
export function getArrangeShapes(editor: Editor): TLShape[] {
	const only = editor.getOnlySelectedShape()
	// A pile is one unit: arranging its contents would scatter it (Spread it first).
	if (getPile(only)) return [only!]
	if (only && (editor.isShapeOfType(only, 'group') || editor.isShapeOfType(only, 'frame'))) {
		return editor.getSortedChildIdsForParent(only.id).map((id) => editor.getShape(id)!).filter(Boolean)
	}
	return editor.getSelectedShapes()
}

export type MatchSizeMode = 'width' | 'height' | 'both'
export type PushAlignDirection = 'left' | 'right' | 'top' | 'bottom'
export type CropPreset = 'circle' | 'square' | '16:9' | '4:3' | '4:5' | 'reset'
export type SortMode = 'name' | 'area' | 'aspect' | 'color' | 'date'

/**
 * PureRef-style directional alignment: pushes selected shapes toward the chosen edge
 * while stopping against neighboring shapes along the perpendicular axis so tiles pack
 * cleanly without mushing on top of each other.
 */
export function pushAlignSelection(editor: Editor, direction: PushAlignDirection, gap = 24, targets = getArrangeShapes(editor)) {
	const shapes = targets.filter((s) => !editor.isShapeOrAncestorLocked(s))
	if (shapes.length < 2 || editor.getIsReadonly()) return
	const items = shapes
		.map((shape) => ({ shape, bounds: editor.getShapePageBounds(shape)! }))
		.filter((item) => Boolean(item.bounds))
	if (items.length < 2) return

	const eps = 1
	const placed: Array<{ x: number; y: number; maxX: number; maxY: number }> = []
	const updates: Array<{ id: TLShape['id']; type: TLShape['type']; x: number; y: number }> = []

	if (direction === 'left' || direction === 'right') {
		const wall = direction === 'left'
			? Math.min(...items.map((i) => i.bounds.x))
			: Math.max(...items.map((i) => i.bounds.maxX))
		items.sort((a, b) =>
			direction === 'left'
				? a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y
				: b.bounds.maxX - a.bounds.maxX || a.bounds.y - b.bounds.y,
		)
		for (const { shape, bounds } of items) {
			let targetX: number
			if (direction === 'left') {
				targetX = wall
				for (const p of placed) {
					if (p.y < bounds.maxY - eps && p.maxY > bounds.y + eps) {
						targetX = Math.max(targetX, p.maxX + gap)
					}
				}
			} else {
				let targetMaxX = wall
				for (const p of placed) {
					if (p.y < bounds.maxY - eps && p.maxY > bounds.y + eps) {
						targetMaxX = Math.min(targetMaxX, p.x - gap)
					}
				}
				targetX = targetMaxX - bounds.w
			}
			placed.push({ x: targetX, y: bounds.y, maxX: targetX + bounds.w, maxY: bounds.maxY })
			if (Math.abs(targetX - bounds.x) > 0.01) {
				const start = editor.getPointInParentSpace(shape, bounds)
				const end = editor.getPointInParentSpace(shape, { x: targetX, y: bounds.y })
				updates.push({ id: shape.id, type: shape.type, x: shape.x + end.x - start.x, y: shape.y + end.y - start.y })
			}
		}
	} else {
		const wall = direction === 'top'
			? Math.min(...items.map((i) => i.bounds.y))
			: Math.max(...items.map((i) => i.bounds.maxY))
		items.sort((a, b) =>
			direction === 'top'
				? a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x
				: b.bounds.maxY - a.bounds.maxY || a.bounds.x - b.bounds.x,
		)
		for (const { shape, bounds } of items) {
			let targetY: number
			if (direction === 'top') {
				targetY = wall
				for (const p of placed) {
					if (p.x < bounds.maxX - eps && p.maxX > bounds.x + eps) {
						targetY = Math.max(targetY, p.maxY + gap)
					}
				}
			} else {
				let targetMaxY = wall
				for (const p of placed) {
					if (p.x < bounds.maxX - eps && p.maxX > bounds.x + eps) {
						targetMaxY = Math.min(targetMaxY, p.y - gap)
					}
				}
				targetY = targetMaxY - bounds.h
			}
			placed.push({ x: bounds.x, y: targetY, maxX: bounds.maxX, maxY: targetY + bounds.h })
			if (Math.abs(targetY - bounds.y) > 0.01) {
				const start = editor.getPointInParentSpace(shape, bounds)
				const end = editor.getPointInParentSpace(shape, { x: bounds.x, y: targetY })
				updates.push({ id: shape.id, type: shape.type, x: shape.x + end.x - start.x, y: shape.y + end.y - start.y })
			}
		}
	}

	if (!updates.length) return
	editor.markHistoryStoppingPoint(`Align ${direction}`)
	editor.updateShapes(updates as never)
}

/** Match width, height, or both across selected shapes (preserving aspect ratio for images when matching one axis). */
export function matchSelectionSize(editor: Editor, mode: MatchSizeMode, targets = getArrangeShapes(editor)) {
	const shapes = targets.filter((s) => !editor.isShapeOrAncestorLocked(s))
	if (shapes.length < 2 || editor.getIsReadonly()) return
	const boundsList = shapes.map((s) => ({ shape: s, bounds: editor.getShapePageBounds(s)! })).filter((x) => x.bounds)
	if (boundsList.length < 2) return

	// Use the first selected shape (or largest) as the target reference.
	const targetW = Math.max(...boundsList.map((x) => x.bounds.w))
	const targetH = Math.max(...boundsList.map((x) => x.bounds.h))

	editor.markHistoryStoppingPoint(`Match ${mode}`)
	const updates: Array<Record<string, unknown>> = []
	for (const { shape, bounds } of boundsList) {
		const props = shape.props as Record<string, unknown>
		if (typeof props.w !== 'number' || typeof props.h !== 'number' || bounds.w <= 0 || bounds.h <= 0) continue
		const aspect = props.w / props.h
		let nextW = props.w
		let nextH = props.h
		if (mode === 'width') {
			nextW = targetW
			nextH = shape.type === 'image' || shape.type === 'video' ? Math.max(20, targetW / aspect) : props.h
		} else if (mode === 'height') {
			nextH = targetH
			nextW = shape.type === 'image' || shape.type === 'video' ? Math.max(20, targetH * aspect) : props.w
		} else {
			nextW = targetW
			nextH = targetH
			// Preserve aspect ratio via center crop on images/videos instead of stretching/distorting pixels.
			if (shape.type === 'image' || shape.type === 'video') {
				const asset = props.assetId ? editor.getAsset(props.assetId as TLAssetId) : undefined
				const origW = asset && (asset.type === 'image' || asset.type === 'video') && asset.props.w > 0 ? asset.props.w : props.w
				const origH = asset && (asset.type === 'image' || asset.type === 'video') && asset.props.h > 0 ? asset.props.h : props.h
				const origAspect = origW / Math.max(origH, 1)
				const targetAspect = targetW / Math.max(targetH, 1)
				if (shape.type === 'image') {
					const existingCircle = Boolean((shape as TLImageShape).props.crop?.isCircle)
					const crop = computeCenterRatioCrop(origAspect, targetAspect, existingCircle)
					updates.push({ id: shape.id, type: 'image', props: { w: nextW, h: nextH, crop } })
				} else {
					const existingCircle = Boolean(getVideoCrop(shape as TLVideoShape)?.isCircle)
					const crop = computeCenterRatioCrop(origAspect, targetAspect, existingCircle)
					updates.push({ id: shape.id, type: 'video', props: { w: nextW, h: nextH }, meta: { ...(shape.meta ?? {}), boardCrop: crop } })
				}
				continue
			}
		}
		updates.push({ id: shape.id, type: shape.type, props: { w: nextW, h: nextH } })
	}
	if (updates.length) editor.updateShapes(updates as never)
}

/** Apply aspect-ratio crop or circle mask to selected image and video shapes. */
export function applyCropPreset(editor: Editor, preset: CropPreset, targets = getArrangeShapes(editor)) {
	const media = targets.filter(
		(s): s is TLImageShape | TLVideoShape =>
			(s.type === 'image' || s.type === 'video') && !editor.isShapeOrAncestorLocked(s),
	)
	if (!media.length || editor.getIsReadonly()) return

	editor.markHistoryStoppingPoint(`Crop ${preset}`)
	const updates = media.map((shape) => {
		const asset = shape.props.assetId ? editor.getAsset(shape.props.assetId) : undefined
		let origW = shape.props.w
		let origH = shape.props.h
		if (asset && (asset.type === 'image' || asset.type === 'video') && asset.props.w > 0 && asset.props.h > 0) {
			origW = asset.props.w
			origH = asset.props.h
		} else if (shape.type === 'video') {
			const token = shape.id.split(':')[1]
			const videoEl = editor.getContainer().querySelector<HTMLVideoElement>(`.tl-video-shape-${CSS.escape(token)}`)
			if (videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
				origW = videoEl.videoWidth
				origH = videoEl.videoHeight
			}
		}
		const origAspect = origW / Math.max(origH, 1)

		if (shape.type === 'video') {
			const existingCrop = getVideoCrop(shape)
			if (preset === 'reset') {
				const currentW = shape.props.w
				return {
					id: shape.id,
					type: 'video' as const,
					props: { w: currentW, h: Math.max(20, Math.round(currentW / origAspect)) },
					meta: { ...(shape.meta ?? {}), boardCrop: null },
				}
			}

			if (preset === 'circle') {
				if (existingCrop?.isCircle) {
					return {
						id: shape.id,
						type: 'video' as const,
						props: { h: Math.max(20, Math.round(shape.props.w / origAspect)) },
						meta: { ...(shape.meta ?? {}), boardCrop: null },
					}
				}
				const side = Math.min(shape.props.w, shape.props.h)
				const crop = computeCenterRatioCrop(origAspect, 1, true)
				return {
					id: shape.id,
					type: 'video' as const,
					props: { w: side, h: side },
					meta: { ...(shape.meta ?? {}), boardCrop: crop },
				}
			}

			const targetRatio =
				preset === 'square' ? 1 : preset === '16:9' ? 16 / 9 : preset === '4:3' ? 4 / 3 : 4 / 5
			const crop = computeCenterRatioCrop(origAspect, targetRatio, false)
			const nextW = shape.props.w
			const nextH = Math.max(20, Math.round(nextW / targetRatio))
			return {
				id: shape.id,
				type: 'video' as const,
				props: { w: nextW, h: nextH },
				meta: { ...(shape.meta ?? {}), boardCrop: crop },
			}
		}

		if (preset === 'reset') {
			const currentW = shape.props.w
			return {
				id: shape.id,
				type: 'image' as const,
				props: { crop: null, w: currentW, h: Math.max(20, Math.round(currentW / origAspect)) },
			}
		}

		if (preset === 'circle') {
			const isAlreadyCircle = Boolean(shape.props.crop?.isCircle)
			if (isAlreadyCircle) {
				return {
					id: shape.id,
					type: 'image' as const,
					props: { crop: null, h: Math.max(20, Math.round(shape.props.w / origAspect)) },
				}
			}
			// Center-square crop + circle mask
			const side = Math.min(shape.props.w, shape.props.h)
			const crop = computeCenterRatioCrop(origAspect, 1, true)
			return {
				id: shape.id,
				type: 'image' as const,
				props: { crop, w: side, h: side },
			}
		}

		const targetRatio =
			preset === 'square' ? 1 : preset === '16:9' ? 16 / 9 : preset === '4:3' ? 4 / 3 : 4 / 5
		const crop = computeCenterRatioCrop(origAspect, targetRatio, false)
		const nextW = shape.props.w
		const nextH = Math.max(20, Math.round(nextW / targetRatio))
		return {
			id: shape.id,
			type: 'image' as const,
			props: { crop, w: nextW, h: nextH },
		}
	})
	editor.updateShapes(updates as never)
}

function computeCenterRatioCrop(origAspect: number, targetAspect: number, isCircle: boolean) {
	if (origAspect > targetAspect) {
		const fracW = targetAspect / origAspect
		const padX = (1 - fracW) / 2
		return {
			topLeft: { x: padX, y: 0 },
			bottomRight: { x: 1 - padX, y: 1 },
			isCircle,
		}
	}
	const fracH = origAspect / targetAspect
	const padY = (1 - fracH) / 2
	return {
		topLeft: { x: 0, y: padY },
		bottomRight: { x: 1, y: 1 - padY },
		isCircle,
	}
}

async function computeShapeHue(editor: Editor, shape: TLShape): Promise<number> {
	if (shape.type !== 'image' || !shape.props.assetId) return 999
	try {
		const url = await editor.resolveAssetUrl(shape.props.assetId, { screenScale: 0.1 })
		if (!url) return 999
		const blob = await (await fetch(url)).blob()
		const bmp = await createImageBitmap(blob)
		const canvas = document.createElement('canvas')
		canvas.width = 16
		canvas.height = 16
		const ctx = canvas.getContext('2d')
		if (!ctx) { bmp.close(); return 999 }
		ctx.drawImage(bmp, 0, 0, 16, 16)
		bmp.close()
		const data = ctx.getImageData(0, 0, 16, 16).data
		let r = 0, g = 0, b = 0, n = 0
		for (let i = 0; i < data.length; i += 4) {
			if (data[i + 3] < 64) continue
			r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
		}
		if (!n) return 999
		r /= n * 255; g /= n * 255; b /= n * 255
		const max = Math.max(r, g, b), min = Math.min(r, g, b)
		const d = max - min
		if (d < 0.05) return 360 + max * 100 // Neutrals sorted by lightness after spectrum
		let h = 0
		if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60
		else if (max === g) h = ((b - r) / d + 2) * 60
		else h = ((r - g) / d + 4) * 60
		return h
	} catch {
		return 999
	}
}

function getShapeSortName(editor: Editor, shape: TLShape): string {
	const meta = (shape.meta ?? {}) as Record<string, unknown>
	if (typeof meta.boardName === 'string' && meta.boardName.trim()) return meta.boardName.trim()
	if (typeof meta.boardFileName === 'string') return meta.boardFileName
	const props = shape.props as Record<string, unknown>
	if (typeof props.title === 'string' && props.title) return props.title
	if (typeof props.altText === 'string' && props.altText) return props.altText
	if (typeof props.name === 'string' && props.name) return props.name
	if (typeof props.assetId === 'string') {
		const asset = editor.getAsset(props.assetId as TLAssetId)
		if (asset && 'name' in asset.props && typeof asset.props.name === 'string') return asset.props.name
	}
	return shape.id
}

/** The shapes' ids in sort order (name, area, aspect ratio, dominant hue, or import date). */
export async function getSortedShapeIds(editor: Editor, mode: SortMode, shapes: TLShape[]): Promise<TLShape['id'][]> {
	return (await sortShapes(editor, mode, shapes)).map((item) => item.shape.id)
}

async function sortShapes(editor: Editor, mode: SortMode, shapes: TLShape[]) {
	const measured = shapes
		.map((shape) => ({ shape, bounds: editor.getShapePageBounds(shape) }))
		.filter((entry): entry is { shape: TLShape; bounds: NonNullable<typeof entry.bounds> } => Boolean(entry.bounds))
	const items = await Promise.all(
		measured.map(async ({ shape, bounds }) => {
			const meta = (shape.meta ?? {}) as Record<string, unknown>
			const hue = mode === 'color' ? await computeShapeHue(editor, shape) : 0
			return {
				shape,
				bounds,
				name: getShapeSortName(editor, shape),
				area: bounds.w * bounds.h,
				aspect: bounds.w / Math.max(bounds.h, 1),
				hue,
				date: typeof meta.boardImportedAt === 'string' ? Date.parse(meta.boardImportedAt) || 0 : 0,
			}
		}),
	)

	items.sort((a, b) => {
		if (mode === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true })
		if (mode === 'area') return b.area - a.area
		if (mode === 'aspect') return b.aspect - a.aspect
		if (mode === 'color') return a.hue - b.hue
		return b.date - a.date
	})
	return items
}

/** Sort selected shapes by name, area, aspect ratio, dominant hue, or import date, and lay them out in a clean grid. */
export async function sortSelection(editor: Editor, mode: SortMode, gap = 24, targets = getArrangeShapes(editor)) {
	const shapes = targets.filter((s) => !editor.isShapeOrAncestorLocked(s))
	if (shapes.length < 2 || editor.getIsReadonly()) return
	const items = await sortShapes(editor, mode, shapes)

	const columns = Math.ceil(Math.sqrt(items.length))
	const left = Math.min(...items.map((x) => x.bounds.x))
	const top = Math.min(...items.map((x) => x.bounds.y))
	const colW = Math.max(...items.map((x) => x.bounds.w))
	const rowH = Math.max(...items.map((x) => x.bounds.h))

	editor.markHistoryStoppingPoint(`Sort by ${mode}`)
	editor.updateShapes(
		items.map((item, idx) => {
			const col = idx % columns
			const row = Math.floor(idx / columns)
			const start = editor.getPointInParentSpace(item.shape, item.bounds)
			const end = editor.getPointInParentSpace(item.shape, {
				x: left + col * (colW + gap),
				y: top + row * (rowH + gap),
			})
			return {
				id: item.shape.id,
				type: item.shape.type,
				x: item.shape.x + end.x - start.x,
				y: item.shape.y + end.y - start.y,
			}
		}) as never,
	)
}

/** Auto-layout the entire current page into clean visual clusters by content type. */
export function autoLayoutBoard(editor: Editor) {
	if (editor.getIsReadonly()) return
	const pageId = editor.getCurrentPageId()
	const topLevel = editor
		.getCurrentPageShapes()
		.filter((s) => s.parentId === pageId && !editor.isShapeOrAncestorLocked(s))
	if (!topLevel.length) return

	const groups: Array<{ title: string; shapes: TLShape[] }> = [
		{ title: 'Frames', shapes: topLevel.filter((s) => s.type === 'frame') },
		{ title: 'Images', shapes: topLevel.filter((s) => s.type === 'image') },
		{ title: 'Videos', shapes: topLevel.filter((s) => s.type === 'video') },
		{ title: 'Links & Embeds', shapes: topLevel.filter((s) => s.type === 'board-link' || s.type === 'bookmark' || s.type === 'embed') },
		{ title: 'Notes & Shapes', shapes: topLevel.filter((s) => !['frame', 'image', 'video', 'board-link', 'bookmark', 'embed'].includes(s.type)) },
	].filter((g) => g.shapes.length > 0)

	const gap = 28
	const sectionGap = 110
	let cursorY = 0
	const updates: Array<Record<string, unknown>> = []

	for (const group of groups) {
		const cols = Math.max(1, Math.min(6, Math.ceil(Math.sqrt(group.shapes.length))))
		const measured = group.shapes.map((s) => ({ shape: s, bounds: editor.getShapePageBounds(s)! })).filter((x) => x.bounds)
		const colWidths = Array(cols).fill(0) as number[]
		const rowCount = Math.ceil(measured.length / cols)
		const rowHeights = Array(rowCount).fill(0) as number[]
		measured.forEach((m, i) => {
			const c = i % cols
			const r = Math.floor(i / cols)
			colWidths[c] = Math.max(colWidths[c], m.bounds.w)
			rowHeights[r] = Math.max(rowHeights[r], m.bounds.h)
		})
		const colX: number[] = []
		let accX = 0
		for (const w of colWidths) { colX.push(accX); accX += w + gap }
		const rowY: number[] = []
		let accY = cursorY
		for (const h of rowHeights) { rowY.push(accY); accY += h + gap }

		measured.forEach((m, i) => {
			const c = i % cols
			const r = Math.floor(i / cols)
			updates.push({
				id: m.shape.id,
				type: m.shape.type,
				x: m.shape.x + (colX[c] - m.bounds.x),
				y: m.shape.y + (rowY[r] - m.bounds.y),
			})
		})
		cursorY = accY + sectionGap
	}

	if (!updates.length) return
	editor.markHistoryStoppingPoint('Auto-layout board')
	editor.updateShapes(updates as never)
	smoothZoomToFit(editor, 260)
}

/** Download the original unmodified media file for a single shape. */
export async function downloadShapeOriginal(editor: Editor, shape: TLShape): Promise<boolean> {
	if (shape.type !== 'image' && shape.type !== 'video') return false
	const assetId = (shape as TLImageShape | TLVideoShape).props.assetId
	if (!assetId) return false
	const asset = editor.getAsset(assetId)
	const url = await editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: true })
	if (!url) return false
	try {
		const res = await fetch(url)
		const blob = await res.blob()
		const objectUrl = URL.createObjectURL(blob)
		const meta = (shape.meta ?? {}) as Record<string, unknown>
		const customName = typeof meta.boardName === 'string' && meta.boardName.trim() ? sanitizeDownloadFileName(meta.boardName) : ''
		const origName =
			(typeof meta.boardFileName === 'string' && meta.boardFileName) ||
			(asset && 'name' in asset.props && typeof asset.props.name === 'string' && asset.props.name) ||
			''
		const origExtMatch = origName.match(/\.([a-z0-9]{2,5})$/i)
		const mimeExt = (blob.type.split('/')[1] || '').split(';')[0].replace('jpeg', 'jpg').replace('svg+xml', 'svg').replace('quicktime', 'mov')
		const ext = (origExtMatch?.[1] || mimeExt || 'bin').toLowerCase()
		const rawName = customName || origName || `board-${shape.type}`
		const hasExt = /\.[a-z0-9]{2,5}$/i.test(rawName)
		const fileName = hasExt ? rawName : `${rawName}.${ext}`
		const link = document.createElement('a')
		link.href = objectUrl
		link.download = fileName
		document.body.append(link)
		link.click()
		link.remove()
		setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000)
		return true
	} catch {
		return false
	}
}

export async function downloadSelectedOriginals(editor: Editor, targets = getArrangeShapes(editor)): Promise<number> {
	const selected = targets.filter((s) => s.type === 'image' || s.type === 'video')
	let count = 0
	for (const shape of selected) {
		if (await downloadShapeOriginal(editor, shape)) count++
	}
	return count
}

function rectOverlapArea(
	a: { minX: number; minY: number; maxX: number; maxY: number },
	b: { minX: number; minY: number; maxX: number; maxY: number },
): number {
	const ox = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX))
	if (ox <= 0) return 0
	const oy = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY))
	return ox * oy
}

/**
 * Finds the best open spot beside a source video/GIF in strict preference order:
 * Right -> Bottom -> Left -> Top. Picks the first completely clear side, or the
 * side with the least overlap (ties broken by the same preference order).
 */
function findBestStillPlacement(
	editor: Editor,
	source: TLShape,
	bounds: { x: number; y: number; maxX: number; maxY: number; w: number; h: number },
	w: number,
	h: number,
): { x: number; y: number } {
	const gap = 24
	const candidates = [
		{ x: bounds.maxX + gap, y: bounds.y }, // Right
		{ x: bounds.x, y: bounds.maxY + gap }, // Bottom
		{ x: bounds.x - w - gap, y: bounds.y }, // Left
		{ x: bounds.x, y: bounds.y - h - gap }, // Top
	]

	const ancestorIds = new Set<string>([source.id])
	let parentId = source.parentId
	while (parentId && parentId !== editor.getCurrentPageId()) {
		ancestorIds.add(parentId)
		const parent = editor.getShape(parentId as TLShapeId)
		if (!parent) break
		parentId = parent.parentId
	}

	const obstacles: Array<{ minX: number; minY: number; maxX: number; maxY: number }> = []
	for (const other of editor.getCurrentPageShapes()) {
		if (ancestorIds.has(other.id) || other.type === 'group') continue
		const ob = editor.getShapePageBounds(other)
		if (!ob) continue
		// Ignore frames that enclose the source shape so dropping inside a frame treats the frame canvas as open space.
		if (other.type === 'frame' && ob.x <= bounds.x && ob.y <= bounds.y && ob.maxX >= bounds.maxX && ob.maxY >= bounds.maxY) {
			continue
		}
		obstacles.push({ minX: ob.x, minY: ob.y, maxX: ob.maxX, maxY: ob.maxY })
	}

	let best = candidates[0]
	let bestOverlap = Infinity
	for (const cand of candidates) {
		const rect = { minX: cand.x, minY: cand.y, maxX: cand.x + w, maxY: cand.y + h }
		let overlap = 0
		for (const ob of obstacles) overlap += rectOverlapArea(rect, ob)
		if (overlap === 0) return cand
		if (overlap < bestOverlap) {
			bestOverlap = overlap
			best = cand
		}
	}
	return best
}

/** Camera-shutter punch animation at the final position: 110% scale + white flash -> 100% scale + clear. */
function animateStillCaptureFlash(
	editor: Editor,
	dataUrl: string,
	rect: { x: number; y: number; w: number; h: number },
) {
	if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
	const container = editor.getContainer()
	const tl = editor.pageToViewport({ x: rect.x, y: rect.y })
	const br = editor.pageToViewport({ x: rect.x + rect.w, y: rect.y + rect.h })
	const width = br.x - tl.x
	const height = br.y - tl.y
	if (width < 8 || height < 8) return

	const overlay = document.createElement('div')
	overlay.className = 'board-still-flash-overlay'
	overlay.style.left = `${tl.x}px`
	overlay.style.top = `${tl.y}px`
	overlay.style.width = `${width}px`
	overlay.style.height = `${height}px`

	const img = document.createElement('img')
	img.src = dataUrl
	img.alt = ''
	img.draggable = false

	const veil = document.createElement('div')
	veil.className = 'board-still-flash-veil'

	overlay.append(img, veil)
	container.append(overlay)

	let removed = false
	const cleanup = () => {
		if (removed) return
		removed = true
		overlay.remove()
	}
	veil.addEventListener('animationend', cleanup, { once: true })
	window.setTimeout(cleanup, 420)
}

/** Phase 5: Capture the current frame of an MP4 video onto the canvas as a crisp PNG image shape. */
export async function grabVideoStillToCanvas(
	editor: Editor,
	shape: TLVideoShape,
	videoEl: HTMLVideoElement,
	fps = 30,
): Promise<boolean> {
	if (!videoEl.videoWidth || !videoEl.videoHeight) return false
	const videoCrop = getVideoCrop(shape)
	const sx = videoCrop ? Math.round(videoCrop.topLeft.x * videoEl.videoWidth) : 0
	const sy = videoCrop ? Math.round(videoCrop.topLeft.y * videoEl.videoHeight) : 0
	const sw = videoCrop ? Math.max(1, Math.round((videoCrop.bottomRight.x - videoCrop.topLeft.x) * videoEl.videoWidth)) : videoEl.videoWidth
	const sh = videoCrop ? Math.max(1, Math.round((videoCrop.bottomRight.y - videoCrop.topLeft.y) * videoEl.videoHeight)) : videoEl.videoHeight
	const canvas = document.createElement('canvas')
	canvas.width = sw
	canvas.height = sh
	const ctx = canvas.getContext('2d')
	if (!ctx) return false
	ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, sw, sh)
	const dataUrl = canvas.toDataURL('image/png')
	const assetId = AssetRecordType.createId()
	const display = getShapeDisplayName(editor, shape)
	const sourceBase = sanitizeDownloadFileName(display ? stripFileExtension(display.name) : 'video') || 'video'
	const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30
	const frameNum = Math.max(1, Math.round(videoEl.currentTime * safeFps) + 1)
	const stillName = `${sourceBase}_F${frameNum}`
	const stillFileName = `${stillName}.png`
	const rawBounds = editor.getShapePageBounds(shape)
	const bounds = rawBounds ?? { x: shape.x, y: shape.y, maxX: shape.x + shape.props.w, maxY: shape.y + shape.props.h, w: shape.props.w, h: shape.props.h }
	const target = findBestStillPlacement(editor, shape, bounds, shape.props.w, shape.props.h)
	editor.markHistoryStoppingPoint('Grab video still')
	editor.createAssets([
		{
			id: assetId,
			type: 'image',
			typeName: 'asset',
			props: {
				name: stillFileName,
				src: dataUrl,
				w: canvas.width,
				h: canvas.height,
				mimeType: 'image/png',
				isAnimated: false,
			},
			meta: {},
		},
	])
	const stillId = createShapeId()
	editor.createShapes([
		{
			id: stillId,
			type: 'image',
			x: target.x,
			y: target.y,
			props: {
				assetId,
				w: shape.props.w,
				h: shape.props.h,
				altText: stillName,
				playing: false,
				...(videoCrop?.isCircle ? { crop: { topLeft: { x: 0, y: 0 }, bottomRight: { x: 1, y: 1 }, isCircle: true } } : {}),
			},
			meta: { boardName: stillName, boardFileName: stillFileName, boardTags: ['still'] },
		},
	])
	editor.select(stillId)
	editor.focus()
	animateStillCaptureFlash(editor, dataUrl, { x: target.x, y: target.y, w: shape.props.w, h: shape.props.h })
	return true
}

/** Phase 5: Capture the current frame of a decoded GIF onto the canvas as a PNG image shape. */
export async function grabGifStillToCanvas(
	editor: Editor,
	shape: TLImageShape,
	controller: GifController,
): Promise<boolean> {
	const blob = await controller.grabStillBlob()
	if (!blob) return false
	const dataUrl = await new Promise<string>((resolve) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result ?? ''))
		reader.readAsDataURL(blob)
	})
	const bmp = await createImageBitmap(blob)
	const w = bmp.width
	const h = bmp.height
	bmp.close()
	const frameNum = controller.getState().currentFrame + 1
	const display = getShapeDisplayName(editor, shape)
	const sourceBase = sanitizeDownloadFileName(display ? stripFileExtension(display.name) : 'gif') || 'gif'
	const stillName = `${sourceBase}_F${frameNum}`
	const stillFileName = `${stillName}.png`
	const rawBounds = editor.getShapePageBounds(shape)
	const bounds = rawBounds ?? { x: shape.x, y: shape.y, maxX: shape.x + shape.props.w, maxY: shape.y + shape.props.h, w: shape.props.w, h: shape.props.h }
	const target = findBestStillPlacement(editor, shape, bounds, shape.props.w, shape.props.h)
	const assetId = AssetRecordType.createId()
	editor.markHistoryStoppingPoint('Grab GIF still')
	editor.createAssets([
		{
			id: assetId,
			type: 'image',
			typeName: 'asset',
			props: {
				name: stillFileName,
				src: dataUrl,
				w,
				h,
				mimeType: 'image/png',
				isAnimated: false,
			},
			meta: {},
		},
	])
	const stillId = createShapeId()
	editor.createShapes([
		{
			id: stillId,
			type: 'image',
			x: target.x,
			y: target.y,
			props: {
				assetId,
				w: shape.props.w,
				h: shape.props.h,
				altText: stillName,
				playing: false,
			},
			meta: { boardName: stillName, boardFileName: stillFileName, boardTags: ['still'] },
		},
	])
	editor.select(stillId)
	editor.focus()
	animateStillCaptureFlash(editor, dataUrl, { x: target.x, y: target.y, w: shape.props.w, h: shape.props.h })
	return true
}
