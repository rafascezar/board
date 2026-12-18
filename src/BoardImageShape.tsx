import { useEffect, useRef, useState } from 'react'
import { Ellipse2d, getUncroppedSize, HTMLContainer, ImageShapeUtil, MediaHelpers, Rectangle2d, useEditor, useValue, VideoShapeUtil, type Editor, type TLImageShape, type TLVideoShape } from 'tldraw'
import {
	decodeAnimatedFrames,
	registerGifController,
	unregisterGifController,
	type DecodedGifFrame,
} from './gifDecoder'
import { croppingVideoIdAtom, getSavedGifFrame, getSavedVideoTime, getVideoCrop, persistGifFrame, persistVideoTime } from './boardMediaState'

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

export class BoardVideoShapeUtil extends VideoShapeUtil {
	override canEdit() {
		return false
	}

	override onDoubleClick(shape: TLVideoShape) {
		if (this.editor.getIsReadonly() || this.editor.isShapeOrAncestorLocked(shape)) return
		this.editor.select(shape.id)
		croppingVideoIdAtom.set(shape.id)
		// Return a shape partial so tldraw's SelectTool stops here instead of falling through
		// to handleDoubleClickOnCanvas (which would spawn a Text shape).
		return { id: shape.id, type: shape.type }
	}

	override onDoubleClickEdge(shape: TLVideoShape) {
		if (this.editor.getIsReadonly() || this.editor.isShapeOrAncestorLocked(shape)) return
		this.editor.select(shape.id)
		croppingVideoIdAtom.set(shape.id)
		return { id: shape.id, type: shape.type }
	}

	override onDoubleClickCorner(shape: TLVideoShape) {
		if (this.editor.getIsReadonly() || this.editor.isShapeOrAncestorLocked(shape)) return
		this.editor.select(shape.id)
		croppingVideoIdAtom.set(shape.id)
		return { id: shape.id, type: shape.type }
	}

	override getGeometry(shape: TLVideoShape) {
		const crop = getVideoCrop(shape)
		if (crop?.isCircle) {
			return new Ellipse2d({
				width: shape.props.w,
				height: shape.props.h,
				isFilled: true,
			})
		}
		return new Rectangle2d({
			width: shape.props.w,
			height: shape.props.h,
			isFilled: true,
		})
	}

	override getIndicatorPath(shape: TLVideoShape) {
		const path = new Path2D()
		if (croppingVideoIdAtom.get() === shape.id) return path
		const crop = getVideoCrop(shape)
		if (crop?.isCircle) {
			const cx = shape.props.w / 2
			const cy = shape.props.h / 2
			path.ellipse(cx, cy, cx, cy, 0, 0, Math.PI * 2)
		} else {
			path.rect(0, 0, shape.props.w, shape.props.h)
		}
		return path
	}

	override component(shape: TLVideoShape) {
		return <BoardVideo shape={shape} renderVideo={() => super.component(shape)} />
	}
}

function BoardVideo({ shape, renderVideo }: { shape: TLVideoShape; renderVideo: () => React.ReactNode }) {
	const editor = useEditor()
	const restoredElRef = useRef<HTMLVideoElement | null>(null)
	const shapeRef = useRef(shape)
	shapeRef.current = shape

	useEffect(() => {
		const token = shape.id.split(':')[1]
		const selector = `.tl-video-shape-${CSS.escape(token)}`
		const container = editor.getContainer()

		const applySavedTime = (video: HTMLVideoElement | null) => {
			if (!video) return
			video.controls = false
			const live = editor.getShape<TLVideoShape>(shape.id) ?? shapeRef.current
			if (live.props.playing) {
				restoredElRef.current = video
				if (video.paused && video.readyState >= 2) {
					video.muted = true
					void video.play().catch(() => undefined)
				}
				return
			}
			const saved = getSavedVideoTime(live)
			if (saved <= 0.001) {
				restoredElRef.current = video
				return
			}
			if (restoredElRef.current === video) return
			if (video.readyState < 1) return
			const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : saved
			const target = Math.max(0, Math.min(saved, Math.max(0, duration - 0.002)))
			if (Math.abs(video.currentTime - target) > 0.04) {
				try {
					video.currentTime = target
				} catch { /* Wait for loadeddata if metadata wasn't seekable yet. */ }
			}
			if (video.readyState >= 2 && Math.abs(video.currentTime - target) <= 0.08) {
				restoredElRef.current = video
				if (Math.abs((live.props.time || 0) - target) > 0.02) {
					persistVideoTime(editor, shape.id, target)
				}
			}
		}

		const onVideoEvent = (event: Event) => {
			const target = event.target
			if (!(target instanceof HTMLVideoElement) || !target.matches(selector)) return
			if (event.type === 'seeked') {
				const live = editor.getShape<TLVideoShape>(shape.id) ?? shapeRef.current
				const saved = getSavedVideoTime(live)
				if (!live.props.playing && saved > 0.001 && Math.abs(target.currentTime - saved) <= 0.15) {
					restoredElRef.current = target
					if (Math.abs((live.props.time || 0) - target.currentTime) > 0.02) {
						persistVideoTime(editor, shape.id, target.currentTime)
					}
					return
				}
			}
			applySavedTime(target)
		}

		const events = ['loadedmetadata', 'loadeddata', 'canplay', 'seeked']
		for (const name of events) container.addEventListener(name, onVideoEvent, true)
		applySavedTime(container.querySelector<HTMLVideoElement>(selector))

		return () => {
			for (const name of events) container.removeEventListener(name, onVideoEvent, true)
		}
	}, [editor, shape.id])

	const crop = getVideoCrop(shape)
	const cw = crop ? Math.max(0.02, crop.bottomRight.x - crop.topLeft.x) : 1
	const ch = crop ? Math.max(0.02, crop.bottomRight.y - crop.topLeft.y) : 1
	const cropStyle = crop
		? ({
			'--vc-w': `${(1 / cw) * 100}%`,
			'--vc-h': `${(1 / ch) * 100}%`,
			'--vc-x': `${-crop.topLeft.x * 100}%`,
			'--vc-y': `${-crop.topLeft.y * 100}%`,
			'--vc-radius': crop.isCircle ? '50%' : '0px',
		} as React.CSSProperties)
		: undefined

	return (
		<div className={`board-video-crop-host ${crop ? 'is-cropped' : ''}`} style={cropStyle}>
			{renderVideo()}
		</div>
	)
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
	const hydratedAt = useValue('animated image hydrated', () => {
		const asset = assetId ? editor.getAsset(assetId) : undefined
		return (asset?.meta as { boardHydratedAt?: number } | undefined)?.boardHydratedAt ?? 0
	}, [editor, assetId])
	const mimeType = useValue('animated image mime', () => {
		const asset = assetId ? editor.getAsset(assetId) : undefined
		return asset?.type === 'image' ? asset.props.mimeType ?? 'image/gif' : 'image/gif'
	}, [editor, assetId])
	const [original, setOriginal] = useState<string | null>(null)
	const [error, setError] = useState(false)
	const [decodedFrames, setDecodedFrames] = useState<DecodedGifFrame[] | null>(null)
	const poster = useRef<HTMLCanvasElement>(null)
	const frameIndexRef = useRef(getSavedGifFrame(shape))
	const loopRef = useRef(true)
	const listenersRef = useRef(new Set<() => void>())
	const wasPlayingRef = useRef(playing)
	const saveFrameTimerRef = useRef<number | null>(null)
	const shapeRef = useRef(shape)
	shapeRef.current = shape

	const notify = () => listenersRef.current.forEach((fn) => fn())

	const schedulePersistFrame = (index: number) => {
		if (saveFrameTimerRef.current) window.clearTimeout(saveFrameTimerRef.current)
		saveFrameTimerRef.current = window.setTimeout(() => {
			saveFrameTimerRef.current = null
			persistGifFrame(editor, shape.id, index)
		}, 120)
	}

	useEffect(() => {
		if (wasPlayingRef.current && !playing) {
			persistGifFrame(editor, shape.id, frameIndexRef.current)
		}
		wasPlayingRef.current = playing
	}, [editor, shape.id, playing])

	useEffect(() => {
		const flushOnLeave = () => {
			if (document.visibilityState === 'hidden' && decodedFrames && decodedFrames.length > 1) {
				persistGifFrame(editor, shape.id, frameIndexRef.current)
			}
		}
		const onPageHide = () => {
			if (decodedFrames && decodedFrames.length > 1) {
				persistGifFrame(editor, shape.id, frameIndexRef.current)
			}
		}
		document.addEventListener('visibilitychange', flushOnLeave)
		window.addEventListener('pagehide', onPageHide)
		return () => {
			document.removeEventListener('visibilitychange', flushOnLeave)
			window.removeEventListener('pagehide', onPageHide)
			if (saveFrameTimerRef.current) {
				window.clearTimeout(saveFrameTimerRef.current)
				saveFrameTimerRef.current = null
				persistGifFrame(editor, shape.id, frameIndexRef.current)
			}
		}
	}, [editor, shape.id, decodedFrames])

	useEffect(() => {
		let active = true
		setOriginal(null)
		setError(false)
		setDecodedFrames(null)
		if (source) void editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: true }).then((resolved) => {
			if (!active) return
			setOriginal(resolved)
			setError(false)
		}, () => { if (active) setError(true) })
		return () => { active = false }
	}, [editor, assetId, source, hydratedAt])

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
			const savedFrame = getSavedGifFrame(shapeRef.current)
			frameIndexRef.current = frames && frames.length > 0
				? Math.max(0, Math.min(frames.length - 1, savedFrame))
				: 0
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
				schedulePersistFrame(clamped)
				notify()
			},
			step: (delta) => {
				if (!decodedFrames?.length) return
				const len = decodedFrames.length
				const next = (frameIndexRef.current + delta + len) % len
				frameIndexRef.current = next
				drawFrame(decodedFrames, next)
				persistGifFrame(editor, shape.id, next)
				if (shape.props.playing) {
					editor.run(() => {
						editor.updateShape({ id: shape.id, type: 'image', props: { playing: false } })
					}, { history: 'ignore' })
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
