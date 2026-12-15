// Builds the three preview tiers from one decoded image. Shared by the preview worker and the
// main-thread fallback. Each tier is scaled from the previous one (full → 1280 → 384 → 96) rather
// than from the full image: rescaling a 12 MP photo three times was most of the cost.

export const PREVIEW_TIERS = [
	{ tier: 'lg', maxDim: 1280, quality: 0.85 },
	{ tier: 'md', maxDim: 384, quality: 0.8 },
	{ tier: 'sm', maxDim: 96, quality: 0.72 },
] as const

export type PreviewTier = (typeof PREVIEW_TIERS)[number]['tier']

export interface PreviewResult {
	width: number
	height: number
	tiers: Partial<Record<PreviewTier, Blob>>
}

type Surface = OffscreenCanvas | HTMLCanvasElement

function makeSurface(w: number, h: number): Surface {
	if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	return canvas
}

function toJpeg(surface: Surface, quality: number): Promise<Blob | null> {
	if ('convertToBlob' in surface) return surface.convertToBlob({ type: 'image/jpeg', quality }).catch(() => null)
	return new Promise((resolve) => surface.toBlob(resolve, 'image/jpeg', quality))
}

export async function buildPreviewTiers(file: Blob): Promise<PreviewResult> {
	const bitmap = await createImageBitmap(file)
	const width = bitmap.width
	const height = bitmap.height
	const tiers: PreviewResult['tiers'] = {}
	try {
		let source: CanvasImageSource = bitmap
		for (const { tier, maxDim, quality } of PREVIEW_TIERS) {
			const scale = Math.min(1, maxDim / Math.max(width, height, 1))
			const w = Math.max(1, Math.round(width * scale))
			const h = Math.max(1, Math.round(height * scale))
			const surface = makeSurface(w, h)
			const ctx = surface.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
			if (!ctx) break
			ctx.imageSmoothingQuality = 'high'
			ctx.drawImage(source, 0, 0, w, h)
			const blob = await toJpeg(surface, quality)
			if (blob) tiers[tier] = blob
			source = surface
		}
	} finally {
		bitmap.close()
	}
	return { width, height, tiers }
}
