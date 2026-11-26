import { useEffect, useRef, useState } from 'react'
import { getUncroppedSize, HTMLContainer, ImageShapeUtil, MediaHelpers, useEditor, useValue, type Editor, type TLImageShape } from 'tldraw'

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
	const [original, setOriginal] = useState<string | null>(null)
	const [error, setError] = useState(false)
	const poster = useRef<HTMLCanvasElement>(null)

	useEffect(() => {
		let active = true
		setOriginal(null)
		setError(false)
		if (source) void editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: true }).then((resolved) => {
			if (!active) return
			setOriginal(resolved)
			setError(!resolved)
		}, () => { if (active) setError(true) })
		return () => { active = false }
	}, [editor, assetId, source])

	useEffect(() => {
		if (!original || !poster.current) return
		const canvas = poster.current
		const image = new Image()
		image.onload = () => {
			// Keep poster allocation bounded even when the original has very large dimensions.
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
	}, [original])

	const { w, h } = getUncroppedSize(shape.props, crop)
	const offsetX = (crop?.topLeft.x ?? 0) * w
	const offsetY = (crop?.topLeft.y ?? 0) * h

	return <HTMLContainer id={shape.id} style={{
		width: shape.props.w, height: shape.props.h, overflow: 'hidden',
		borderRadius: crop?.isCircle ? '50%' : undefined,
	}}>
		<div style={{ width: w, height: h, transform: `translate(${-offsetX}px, ${-offsetY}px)` }}>
			<div style={{ width: '100%', height: '100%', transform: `scale(${flipX ? -1 : 1}, ${flipY ? -1 : 1})` }}>
				<canvas ref={poster} role="img" aria-label={altText || 'Paused animation'} style={{ width: '100%', height: '100%', display: playing && original && !error ? 'none' : 'block' }} />
				{playing && original && !error && <img className="tl-image" style={{ width: '100%', height: '100%' }} src={original} alt={altText} draggable={false} onError={() => setError(true)} />}
			</div>
		</div>
		{error && <span className="board-animation-error" role="status">Animation unavailable</span>}
		{url && <a className="board-animation-link" href={url} target="_blank" rel="noreferrer" aria-label="Open image link" onPointerDown={(event) => event.stopPropagation()}>↗</a>}
	</HTMLContainer>
}
