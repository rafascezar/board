// Interactive Figma/tldraw-style freeform crop overlay for video shapes:
// drag any of the 8 edge/corner handles to trim the video frame, or drag inside to pan
// the video within its crop window. Double-click a video or choose Crop -> Freeform crop.
import { useEffect, useRef, useState } from 'react'
import { useEditor, useValue, type TLVideoShape } from 'tldraw'
import { croppingVideoIdAtom, getVideoCrop, type VideoCrop } from './boardMediaState'
import { applyCropPreset, type CropPreset } from './boardPowerTools'

type HandleKind = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se' | 'pan'

const HANDLES: Array<{ id: Exclude<HandleKind, 'pan'>; className: string; label: string }> = [
	{ id: 'nw', className: 'is-corner is-nw', label: 'Crop top-left corner' },
	{ id: 'ne', className: 'is-corner is-ne', label: 'Crop top-right corner' },
	{ id: 'sw', className: 'is-corner is-sw', label: 'Crop bottom-left corner' },
	{ id: 'se', className: 'is-corner is-se', label: 'Crop bottom-right corner' },
	{ id: 'n', className: 'is-edge is-n', label: 'Crop top edge' },
	{ id: 's', className: 'is-edge is-s', label: 'Crop bottom edge' },
	{ id: 'w', className: 'is-edge is-w', label: 'Crop left edge' },
	{ id: 'e', className: 'is-edge is-e', label: 'Crop right edge' },
]

function clamp(v: number, min: number, max: number) {
	return Math.max(min, Math.min(max, v))
}

function detectCropRatio(shape: TLVideoShape): CropPreset | 'free' {
	const crop = getVideoCrop(shape)
	if (crop?.isCircle) return 'circle'
	if (!crop) return 'free'
	const ratio = shape.props.w / Math.max(shape.props.h, 1)
	if (Math.abs(ratio - 1) < 0.02) return 'square'
	if (Math.abs(ratio - 16 / 9) < 0.03) return '16:9'
	if (Math.abs(ratio - 4 / 3) < 0.03) return '4:3'
	if (Math.abs(ratio - 4 / 5) < 0.03) return '4:5'
	return 'free'
}

export function BoardVideoCropOverlay() {
	const editor = useEditor()
	const croppingId = useValue('board cropping video id', () => croppingVideoIdAtom.get(), [])
	const readOnly = useValue('board cropping video readOnly', () => editor.getIsReadonly(), [editor])
	const shape = useValue(
		'board cropping video shape',
		() => {
			if (!croppingId) return null
			const s = editor.getShape(croppingId)
			return s && s.type === 'video' ? (s as TLVideoShape) : null
		},
		[editor, croppingId],
	)
	const selectedIds = useValue('board cropping video selection', () => editor.getSelectedShapeIds(), [editor])
	const camera = useValue('board cropping video camera', () => (croppingId ? editor.getCamera() : null), [editor, croppingId])
	void camera

	const originalRef = useRef<{
		id: TLVideoShape['id']
		x: number
		y: number
		w: number
		h: number
		boardCrop: VideoCrop | null
	} | null>(null)
	const [ratio, setRatio] = useState<CropPreset | 'free'>('free')
	const [isInteracting, setIsInteracting] = useState(false)
	const [hasPanned, setHasPanned] = useState(false)

	// Capture the pre-crop snapshot strictly once per crop session so Cancel / Escape revert cleanly.
	useEffect(() => {
		if (!croppingId || !shape) {
			originalRef.current = null
			setIsInteracting(false)
			setHasPanned(false)
			return
		}
		if (originalRef.current?.id === croppingId) return
		const crop = getVideoCrop(shape)
		originalRef.current = {
			id: shape.id,
			x: shape.x,
			y: shape.y,
			w: shape.props.w,
			h: shape.props.h,
			boardCrop: crop
				? {
					topLeft: { ...crop.topLeft },
					bottomRight: { ...crop.bottomRight },
					isCircle: Boolean(crop.isCircle),
				}
				: null,
		}
		setRatio(detectCropRatio(shape))
		setHasPanned(false)
	}, [croppingId, shape])

	const finish = (cancel: boolean) => {
		const before = originalRef.current
		if (cancel && before) {
			const live = editor.getShape<TLVideoShape>(before.id)
			if (live && live.type === 'video') {
				editor.updateShape({
					id: before.id,
					type: 'video',
					x: before.x,
					y: before.y,
					props: { w: before.w, h: before.h },
					meta: { ...(live.meta ?? {}), boardCrop: before.boardCrop },
				})
			}
		}
		originalRef.current = null
		setIsInteracting(false)
		croppingVideoIdAtom.set(null)
		editor.focus()
	}

	// Exit video crop mode if the user deselects, switches shape, or enters read-only mode.
	useEffect(() => {
		if (!croppingId) return
		if (readOnly || !shape || selectedIds.length !== 1 || selectedIds[0] !== croppingId) {
			croppingVideoIdAtom.set(null)
		}
	}, [croppingId, readOnly, shape, selectedIds])

	useEffect(() => {
		if (!croppingId) return
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== 'Enter' && event.key !== 'Escape') return
			if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) return
			event.preventDefault()
			event.stopPropagation()
			finish(event.key === 'Escape')
		}
		window.addEventListener('keydown', onKey, true)
		return () => window.removeEventListener('keydown', onKey, true)
	}, [editor, croppingId])

	if (!croppingId || !shape || readOnly) return null

	const crop: VideoCrop = getVideoCrop(shape) ?? {
		topLeft: { x: 0, y: 0 },
		bottomRight: { x: 1, y: 1 },
		isCircle: false,
	}
	const cw = Math.max(0.02, crop.bottomRight.x - crop.topLeft.x)
	const ch = Math.max(0.02, crop.bottomRight.y - crop.topLeft.y)
	const fullW = shape.props.w / cw
	const fullH = shape.props.h / ch
	const offsetX = -crop.topLeft.x * fullW
	const offsetY = -crop.topLeft.y * fullH

	// Compute viewport transform from the shape's true page transform so videos inside Frames/Groups
	// and rotated videos align pixel-for-pixel with their rendered media.
	const pageTransform = editor.getShapePageTransform(shape)
	const rotationDeg = (pageTransform.rotation() * 180) / Math.PI
	const zoom = editor.getZoomLevel()
	const cropOriginPage = pageTransform.applyToPoint({ x: 0, y: 0 })
	const cropOriginVP = editor.pageToViewport(cropOriginPage)
	const fullOriginPage = pageTransform.applyToPoint({ x: offsetX, y: offsetY })
	const fullOriginVP = editor.pageToViewport(fullOriginPage)
	const boxW = Math.max(0, shape.props.w * zoom)
	const boxH = Math.max(0, shape.props.h * zoom)
	const ghostW = Math.max(0, fullW * zoom)
	const ghostH = Math.max(0, fullH * zoom)

	const startDrag = (kind: HandleKind) => (event: React.PointerEvent) => {
		if (event.button !== 0) return
		event.preventDefault()
		event.stopPropagation()
		const startClientX = event.clientX
		const startClientY = event.clientY
		const startZoom = editor.getZoomLevel()
		const initShapeX = shape.x
		const initShapeY = shape.y
		const initW = shape.props.w
		const initH = shape.props.h
		const initRot = pageTransform.rotation()
		const cosR = Math.cos(initRot)
		const sinR = Math.sin(initRot)
		const localRot = shape.rotation
		const cosL = Math.cos(localRot)
		const sinL = Math.sin(localRot)
		const initCrop = {
			topLeft: { ...crop.topLeft },
			bottomRight: { ...crop.bottomRight },
			isCircle: Boolean(crop.isCircle),
		}
		const initCw = Math.max(0.02, initCrop.bottomRight.x - initCrop.topLeft.x)
		const initCh = Math.max(0.02, initCrop.bottomRight.y - initCrop.topLeft.y)
		const initFullW = initW / initCw
		const initFullH = initH / initCh
		const minFracW = Math.min(0.9, Math.max(0.05, 32 / initFullW))
		const minFracH = Math.min(0.9, Math.max(0.05, 32 / initFullH))

		setIsInteracting(true)
		if (kind === 'pan') setHasPanned(true)
		if (kind !== 'pan') setRatio(initCrop.isCircle ? 'circle' : 'free')
		editor.markHistoryStoppingPoint(kind === 'pan' ? 'Pan cropped video' : 'Crop video')

		const onMove = (moveEvent: PointerEvent) => {
			const pageDx = (moveEvent.clientX - startClientX) / startZoom
			const pageDy = (moveEvent.clientY - startClientY) / startZoom
			// Project screen delta into the shape's local (possibly rotated) coordinate space.
			const dx = pageDx * cosR + pageDy * sinR
			const dy = -pageDx * sinR + pageDy * cosR
			const live = editor.getShape<TLVideoShape>(shape.id)
			if (!live) return

			if (kind === 'pan') {
				const maxX0 = Math.max(0, 1 - initCw)
				const maxY0 = Math.max(0, 1 - initCh)
				const nextX0 = clamp(initCrop.topLeft.x - dx / initFullW, 0, maxX0)
				const nextY0 = clamp(initCrop.topLeft.y - dy / initFullH, 0, maxY0)
				const nextCrop: VideoCrop = {
					topLeft: { x: nextX0, y: nextY0 },
					bottomRight: { x: nextX0 + initCw, y: nextY0 + initCh },
					isCircle: initCrop.isCircle,
				}
				editor.updateShape({
					id: shape.id,
					type: 'video',
					meta: { ...(live.meta ?? {}), boardCrop: nextCrop },
				})
				return
			}

			let x0 = initCrop.topLeft.x
			let y0 = initCrop.topLeft.y
			let x1 = initCrop.bottomRight.x
			let y1 = initCrop.bottomRight.y

			if (kind.includes('w')) x0 = clamp(initCrop.topLeft.x + dx / initFullW, 0, x1 - minFracW)
			if (kind.includes('e')) x1 = clamp(initCrop.bottomRight.x + dx / initFullW, x0 + minFracW, 1)
			if (kind.includes('n')) y0 = clamp(initCrop.topLeft.y + dy / initFullH, 0, y1 - minFracH)
			if (kind.includes('s')) y1 = clamp(initCrop.bottomRight.y + dy / initFullH, y0 + minFracH, 1)

			// Hold Shift on corner handles to preserve the current crop aspect ratio.
			if (moveEvent.shiftKey && kind.length === 2) {
				const targetAspect = initW / Math.max(initH, 1)
				const rawW = (x1 - x0) * initFullW
				const rawH = (y1 - y0) * initFullH
				if (rawW / Math.max(rawH, 1) > targetAspect) {
					const lockedW = rawH * targetAspect
					const fracW = lockedW / initFullW
					if (kind.includes('w')) x0 = clamp(x1 - fracW, 0, x1 - minFracW)
					else x1 = clamp(x0 + fracW, x0 + minFracW, 1)
				} else {
					const lockedH = rawW / targetAspect
					const fracH = lockedH / initFullH
					if (kind.includes('n')) y0 = clamp(y1 - fracH, 0, y1 - minFracH)
					else y1 = clamp(y0 + fracH, y0 + minFracH, 1)
				}
			}

			const isUncropped = x0 <= 0.001 && y0 <= 0.001 && x1 >= 0.999 && y1 >= 0.999 && !initCrop.isCircle
			const nextCrop: VideoCrop | null = isUncropped
				? null
				: { topLeft: { x: x0, y: y0 }, bottomRight: { x: x1, y: y1 }, isCircle: initCrop.isCircle }

			// Shift shape origin in parent-local space (preserves location inside Frames/Groups & rotations).
			const shiftLocalX = (x0 - initCrop.topLeft.x) * initFullW
			const shiftLocalY = (y0 - initCrop.topLeft.y) * initFullH
			const nextX = initShapeX + shiftLocalX * cosL - shiftLocalY * sinL
			const nextY = initShapeY + shiftLocalX * sinL + shiftLocalY * cosL

			editor.updateShape({
				id: shape.id,
				type: 'video',
				x: nextX,
				y: nextY,
				props: {
					w: Math.max(20, (x1 - x0) * initFullW),
					h: Math.max(20, (y1 - y0) * initFullH),
				},
				meta: { ...(live.meta ?? {}), boardCrop: nextCrop },
			})
		}

		const onUp = () => {
			setIsInteracting(false)
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
	}

	const isCropped = Boolean(getVideoCrop(shape))
	const showPanHint = isCropped && !hasPanned && !isInteracting && boxW >= 180 && boxH >= 88
	const showCornerHandles = !crop.isCircle

	return (
		<div className="board-video-crop-layer">
			{isCropped && (
				<div
					className="board-video-crop-ghost"
					style={{
						left: fullOriginVP.x,
						top: fullOriginVP.y,
						width: ghostW,
						height: ghostH,
						transform: rotationDeg ? `rotate(${rotationDeg}deg)` : undefined,
						transformOrigin: 'top left',
					}}
				/>
			)}
			<div
				className={`board-video-crop-box ${crop.isCircle ? 'is-circle' : ''} ${isInteracting ? 'is-active' : ''}`}
				style={{
					left: cropOriginVP.x,
					top: cropOriginVP.y,
					width: boxW,
					height: boxH,
					transform: rotationDeg ? `rotate(${rotationDeg}deg)` : undefined,
					transformOrigin: 'top left',
				}}
				onPointerDown={startDrag('pan')}
				onDoubleClick={(e) => {
					e.stopPropagation()
					finish(false)
				}}
			>
				<span className="board-crop-dimensions">{Math.round(shape.props.w)} × {Math.round(shape.props.h)}</span>
				{!crop.isCircle && <div className="board-crop-thirds" aria-hidden="true" />}
				{showPanHint && <span className="board-crop-pan-hint">Drag to reposition</span>}
				{HANDLES.map((h) => {
					if (!showCornerHandles && h.className.includes('is-corner')) return null
					return (
						<button
							key={h.id}
							type="button"
							className={`board-video-crop-handle ${h.className}`}
							aria-label={h.label}
							onPointerDown={startDrag(h.id)}
							onDoubleClick={(e) => {
								e.stopPropagation()
								applyCropPreset(editor, 'reset', [shape])
								setRatio('free')
							}}
						/>
					)
				})}
			</div>
			<div
				className="x4-crop-bar"
				role="group"
				aria-label="Video crop"
				onPointerDown={(e) => e.stopPropagation()}
			>
				<div className="x4-seg">
					{(['free', 'square', '16:9', '4:3', '4:5', 'circle'] as const).map((value) => (
						<button
							key={value}
							type="button"
							aria-pressed={ratio === value}
							className={ratio === value ? 'is-on' : ''}
							onClick={() => {
								if (value === 'circle' && crop.isCircle) {
									applyCropPreset(editor, 'circle', [shape])
									setRatio('free')
									return
								}
								if (value !== 'free') {
									applyCropPreset(editor, value, [shape])
								} else if (crop.isCircle) {
									applyCropPreset(editor, 'circle', [shape])
								}
								setRatio(value)
							}}
						>
							{value === 'free' ? 'Free' : value === 'square' ? '1:1' : value === 'circle' ? 'Circle' : value}
						</button>
					))}
				</div>
				<button
					type="button"
					className="x4-btn is-sm"
					disabled={!isCropped}
					onClick={() => { applyCropPreset(editor, 'reset', [shape]); setRatio('free') }}
				>
					Reset
				</button>
				<button type="button" className="x4-btn is-sm" onClick={() => finish(true)}>Cancel</button>
				<button type="button" className="x4-btn is-sm is-primary" onClick={() => finish(false)}>Done</button>
			</div>
		</div>
	)
}
