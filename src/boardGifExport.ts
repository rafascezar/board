import { GIFEncoder, applyPalette, quantize } from 'gifenc'

function waitForVideo(video: HTMLVideoElement, event: 'loadeddata' | 'seeked', signal: AbortSignal) {
	return new Promise<void>((resolve, reject) => {
		signal.throwIfAborted()
		const listeners = new AbortController()
		const done = (error?: unknown) => {
			clearTimeout(timeout)
			listeners.abort()
			if (error) reject(error)
			else resolve()
		}
		const timeout = window.setTimeout(() => done(new Error('Video decoding timed out')), 8000)
		const options = { once: true, signal: listeners.signal }
		video.addEventListener(event, () => done(), options)
		video.addEventListener('error', () => done(new Error('Could not read the video')), options)
		signal.addEventListener('abort', () => done(signal.reason), options)
	})
}

export async function encodeVideoClip(url: string, start: number, end: number, signal: AbortSignal) {
	signal.throwIfAborted()
	const video = document.createElement('video')
	video.preload = 'auto'
	video.muted = true
	video.playsInline = true
	video.crossOrigin = 'anonymous'
	try {
		const loaded = waitForVideo(video, 'loadeddata', signal)
		video.src = url
		await loaded
		const span = Math.min(video.duration, end) - start
		if (!(span > 0) || !video.videoWidth || !video.videoHeight) throw new Error('The clip has no frames')

		// Cap the pixel budget and sample count so long selections are safe to export locally.
		const frameCount = Math.min(120, Math.max(1, Math.ceil(span * 10)))
		const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight))
		const width = Math.max(1, Math.round(video.videoWidth * scale))
		const height = Math.max(1, Math.round(video.videoHeight * scale))
		const canvas = document.createElement('canvas')
		canvas.width = width
		canvas.height = height
		const context = canvas.getContext('2d', { willReadFrequently: true })
		if (!context) throw new Error('Image capture is unavailable')
		const gif = GIFEncoder()
		let previousDelay = 0
		for (let index = 0; index < frameCount; index++) {
			signal.throwIfAborted()
			const target = start + span * (index + 0.5) / frameCount
			if (Math.abs(video.currentTime - target) > 0.0005) {
				const sought = waitForVideo(video, 'seeked', signal)
				video.currentTime = target
				await sought
			}
			context.drawImage(video, 0, 0, width, height)
			const rgba = context.getImageData(0, 0, width, height).data
			const palette = quantize(rgba, 256)
			const elapsed = Math.round(span * 100 * (index + 1) / frameCount) * 10
			gif.writeFrame(applyPalette(rgba, palette), width, height, { palette, delay: Math.max(20, elapsed - previousDelay) })
			previousDelay = elapsed
		}
		gif.finish()
		return new Blob([gif.bytes()], { type: 'image/gif' })
	} finally {
		video.removeAttribute('src')
		video.load()
	}
}
