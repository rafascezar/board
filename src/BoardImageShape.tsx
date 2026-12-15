import { useEffect, useRef, useState } from 'react'
import { getUncroppedSize, HTMLContainer, ImageShapeUtil, MediaHelpers, useEditor, useValue, type Editor, type TLImageShape } from 'tldraw'
import {
	decodeAnimatedFrames,
	registerGifController,
	unregisterGifController,
	type DecodedGifFrame,
} from './gifDecoder'

export function isAnimatedImage(editor: Editor, shape: TLImageShape) {
	const asset = shape.props.assetId ? editor.getAsset(shape.props.assetId) : undefined
	return asset?.type === 'image' &&
		(asset.props.isAnimated || MediaHelpers.isAnimatedImageType(asset.props.mimeType ?? ''))
}

export class BoardImageShapeUtil extends ImageShapeUtil {
	override component(shape: TLImageShape) {
		return <BoardImage shape={shape} renderStatic={() => super.component(shape)} />
	}
}

function BoardImage({ shape, renderStatic }: { shape: TLImageShape; renderStatic: () => React.ReactNode }) {
	const editor = useEditor()
	const animated = useValue('animated image', () => isAnimatedImage(editor, shape), [editor, shape])
	return animated ? <AnimatedImage key={shape.props.assetId} shape={shape} /> : renderStatic()
}

function AnimatedImage({ shape }: { shape: TLImageShape }) {
	const editor = useEditor()
	const { assetId, playing, crop, flipX, flipY, altText, url } = shape.props
	const source = useValue('animated image source', () => assetId ? editor.getAsset(assetId)?.props.src : null, [editor, assetId])
	const mimeType = useValue('animated image mime', () => {
		const asset = assetId ? editor.getAsset(assetId) : undefined
		return asset?.type === 'image' ? asset.props.mimeType ?? 'image/gif' : 'image/gif'
	}, [editor, assetId])
	const [original, setOriginal] = useState<string | null>(null)
	const [error, setError] = useState(false)
	const [decodedFrames, setDecodedFrames] = useState<DecodedGifFrame[] | null>(null)
	const poster = useRef<HTMLCanvasElement>(null)
	const frameIndexRef = useRef(0)
	const loopRef = useRef(true)
	const listenersRef = useRef(new Set<() => void>())

	const notify = () => listenersRef.current.forEach((fn) => fn())

	useEffect(() => {
		let active = true
		setOriginal(null)
		setError(false)
		setDecodedFrames(null)
		if (source) void editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: true }).then((resolved) => {
			if (!active) return
			setOriginal(resolved)
			setError(!resolved)
		}, () => { if (active) setError(true) })
		return () => { active = false }
	}, [editor, assetId, source])

	// Decode frames via WebCodecs ImageDecoder for frame-accurate scrubbing, stepping, and loop toggle.
	useEffect(() => {
		if (!original) return
		let active = true
		let localFrames: DecodedGifFrame[] | null = null
		void decodeAnimatedFrames(original, mimeType).then((frames) => {
			if (!active) {
				frames?.forEach((f) => f.bitmap.close())
				return
			}
			localFrames = frames
			frameIndexRef.current = 0
			setDecodedFrames(frames)
			notify()
		})
		return () => {
			active = false
			localFrames?.forEach((f) => f.bitmap.close())
		}
	}, [original, mimeType])

	const drawFrame = (frames: DecodedGifFrame[], index: number) => {
		const canvas = poster.current
		const frame = frames[index]
		if (!canvas || !frame) return
		if (canvas.width !== frame.bitmap.width || canvas.height !== frame.bitmap.height) {
			canvas.width = frame.bitmap.width
			canvas.height = frame.bitmap.height
		}
		const ctx = canvas.getContext('2d')
		if (!ctx) return
		ctx.clearRect(0, 0, canvas.width, canvas.height)
		ctx.drawImage(frame.bitmap, 0, 0)
	}

	// Register controller so BoardMediaOverlay can scrub, step, toggle loop, and grab a still.
	useEffect(() => {
		const totalDurationMs = decodedFrames?.reduce((sum, f) => sum + f.durationMs, 0) ?? 0
		registerGifController(shape.id, {
			getState: () => ({
				frameCount: decodedFrames?.length ?? 0,
				currentFrame: frameIndexRef.current,
				loop: loopRef.current,
				ready: Boolean(decodedFrames && decodedFrames.length > 1),
				totalDurationMs,
			}),
			seekFrame: (index) => {
				if (!decodedFrames?.length) return
				const clamped = Math.max(0, Math.min(decodedFrames.length - 1, Math.round(index)))
				frameIndexRef.current = clamped
				drawFrame(decodedFrames, clamped)
				notify()
			},
			step: (delta) => {
				if (!decodedFrames?.length) return
				const len = decodedFrames.length
				const next = (frameIndexRef.current + delta + len) % len
				frameIndexRef.current = next
				drawFrame(decodedFrames, next)
				if (shape.props.playing) {
					editor.updateShape({ id: shape.id, type: 'image', props: { playing: false } })
				}
				notify()
			},
			setLoop: (loop) => {
				loopRef.current = loop
				notify()
			},
			grabStillBlob: async () => {
				const canvas = poster.current
				if (!canvas || !canvas.width || !canvas.height) return null
				return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
			},
			subscribe: (listener) => {
				listenersRef.current.add(listener)
				return () => { listenersRef.current.delete(listener) }
			},
		})
		return () => unregisterGifController(shape.id)
	}, [editor, shape.id, shape.props.playing, decodedFrames])

	// Draw first frame immediately once decoded, or fallback to <img> first frame when ImageDecoder is unavailable.
	useEffect(() => {
		if (decodedFrames && decodedFrames.length > 0) {
			drawFrame(decodedFrames, frameIndexRef.current)
			return
		}
		if (!original || !poster.current) return
		const canvas = poster.current
		const image = new Image()
		image.onload = () => {
			const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight))
			canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
			canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
			canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
		}
		image.onerror = () => setError(true)
		image.src = original
		return () => {
			image.onload = null
			image.onerror = null
		}
	}, [original, decodedFrames])

	// Frame-accurate playback loop when decodedFrames are available.
	useEffect(() => {
		if (!playing || !decodedFrames || decodedFrames.length <= 1) return
		if (!loopRef.current && frameIndexRef.current >= decodedFrames.length - 1) {
			frameIndexRef.current = 0
			drawFrame(decodedFrames, 0)
			notify()
		}
		let timer: ReturnType<typeof setTimeout> | undefined
		let cancelled = false
		const tick = () => {
			if (cancelled) return
			const cur = frameIndexRef.current
			const delay = decodedFrames[cur]?.durationMs ?? 80
			timer = setTimeout(() => {
				if (cancelled) return
				const next = cur + 1
				if (next >= decodedFrames.length) {
					if (!loopRef.current) {
						editor.updateShape({ id: shape.id, type: 'image', props: { playing: false } })
						notify()
						return
					}
					frameIndexRef.current = 0
				} else {
					frameIndexRef.current = next
				}
				drawFrame(decodedFrames, frameIndexRef.current)
				notify()
				tick()
			}, delay)
		}
		tick()
		return () => {
			cancelled = true
			clearTimeout(timer)
		}
	}, [editor, shape.id, playing, decodedFrames])

	const { w, h } = getUncroppedSize(shape.props, crop)
	const offsetX = (crop?.topLeft.x ?? 0) * w
	const offsetY = (crop?.topLeft.y ?? 0) * h
	const useCanvasPlayback = Boolean(decodedFrames && decodedFrames.length > 1)

	return <HTMLContainer id={shape.id} style={{
		width: shape.props.w, height: shape.props.h, overflow: 'hidden',
		borderRadius: crop?.isCircle ? '50%' : undefined,
	}}>
		<div style={{ width: w, height: h, transform: `translate(${-offsetX}px, ${-offsetY}px)` }}>
			<div style={{ width: '100%', height: '100%', transform: `scale(${flipX ? -1 : 1}, ${flipY ? -1 : 1})` }}>
				<canvas ref={poster} role="img" aria-label={altText || 'Animated image'} style={{ width: '100%', height: '100%', display: !useCanvasPlayback && playing && original && !error ? 'none' : 'block' }} />
				{!useCanvasPlayback && playing && original && !error && <img className="tl-image" style={{ width: '100%', height: '100%' }} src={original} alt={altText} draggable={false} onError={() => setError(true)} />}
			</div>
		</div>
		{error && <span className="board-animation-error" role="status">Animation unavailable</span>}
		{url && <a className="board-animation-link" href={url} target="_blank" rel="noreferrer" aria-label="Open image link" onPointerDown={(event) => event.stopPropagation()}>↗</a>}
	</HTMLContainer>
}
