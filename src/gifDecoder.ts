// Frame-accurate GIF/animated-WebP decoder & controller registry.
// Uses WebCodecs ImageDecoder when available (Chrome/Edge/WebView2) for frame stepping,
// scrubbing, loop toggle, and grabbing a still frame. Safari/WebKit (the Mac desktop app)
// has no ImageDecoder, so GIFs fall back to a JavaScript decoder there.

import { decodeGifFrames } from './gifJsDecoder'

export type DecodedGifFrame = {
	bitmap: ImageBitmap
	durationMs: number
}

export type GifControllerState = {
	frameCount: number
	currentFrame: number
	loop: boolean
	ready: boolean
	totalDurationMs: number
}

export type GifController = {
	getState: () => GifControllerState
	seekFrame: (index: number) => void
	step: (delta: number) => void
	setLoop: (loop: boolean) => void
	grabStillBlob: () => Promise<Blob | null>
	subscribe: (listener: () => void) => () => void
}

const controllers = new Map<string, GifController>()
const registryListeners = new Set<() => void>()

export function registerGifController(shapeId: string, controller: GifController) {
	controllers.set(shapeId, controller)
	registryListeners.forEach((fn) => fn())
}

export function unregisterGifController(shapeId: string) {
	controllers.delete(shapeId)
	registryListeners.forEach((fn) => fn())
}

export function getGifController(shapeId: string): GifController | undefined {
	return controllers.get(shapeId)
}

export function subscribeGifRegistry(listener: () => void) {
	registryListeners.add(listener)
	return () => { registryListeners.delete(listener) }
}

type WebCodecsImageDecoderCtor = new (init: {
	data: BufferSource | ReadableStream<Uint8Array>
	type: string
}) => {
	completed: Promise<void>
	tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null }
	decode: (opts?: { frameIndex?: number }) => Promise<{
		image: {
			displayWidth: number
			displayHeight: number
			duration?: number | null
			close: () => void
		}
	}>
	close: () => void
}

export async function decodeAnimatedFrames(
	url: string,
	mimeType: string,
	maxFrames = 240,
): Promise<DecodedGifFrame[] | null> {
	const DecoderCtor = (globalThis as unknown as { ImageDecoder?: WebCodecsImageDecoderCtor }).ImageDecoder
	if (!DecoderCtor) return decodeGifWithoutWebCodecs(url, mimeType, maxFrames)
	try {
		const res = await fetch(url)
		const buffer = await res.arrayBuffer()
		const type = mimeType || res.headers.get('content-type') || 'image/gif'
		const decoder = new DecoderCtor({ data: buffer, type })
		await decoder.tracks.ready
		await decoder.completed.catch(() => undefined)
		const count = Math.min(decoder.tracks.selectedTrack?.frameCount ?? 0, maxFrames)
		if (count <= 1) {
			decoder.close()
			return null
		}
		const frames: DecodedGifFrame[] = []
		for (let i = 0; i < count; i++) {
			const { image } = await decoder.decode({ frameIndex: i })
			// Scale down huge frames slightly to keep GPU/RAM bounded
			const maxDim = 1280
			const scale = Math.min(1, maxDim / Math.max(image.displayWidth, image.displayHeight, 1))
			const w = Math.max(1, Math.round(image.displayWidth * scale))
			const h = Math.max(1, Math.round(image.displayHeight * scale))
			const bitmap = await createImageBitmap(image as unknown as CanvasImageSource, {
				resizeWidth: w,
				resizeHeight: h,
				resizeQuality: 'medium',
			})
			const durationMs = Math.max(20, Math.round((image.duration ?? 100_000) / 1000))
			image.close()
			frames.push({ bitmap, durationMs })
		}
		decoder.close()
		return frames
	} catch {
		return null
	}
}

async function decodeGifWithoutWebCodecs(url: string, mimeType: string, maxFrames: number): Promise<DecodedGifFrame[] | null> {
	try {
		const res = await fetch(url)
		const type = mimeType || res.headers.get('content-type') || ''
		if (type && !type.includes('gif')) return null
		const decoded = decodeGifFrames(await res.arrayBuffer(), maxFrames)
		if (!decoded || decoded.length <= 1) return null
		const maxDim = 1280
		const frames: DecodedGifFrame[] = []
		for (const { image, durationMs } of decoded) {
			const scale = Math.min(1, maxDim / Math.max(image.width, image.height, 1))
			const bitmap = scale < 1
				? await createImageBitmap(image, { resizeWidth: Math.round(image.width * scale), resizeHeight: Math.round(image.height * scale), resizeQuality: 'medium' })
				: await createImageBitmap(image)
			frames.push({ bitmap, durationMs })
		}
		return frames
	} catch {
		return null
	}
}
