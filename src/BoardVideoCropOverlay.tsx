// Interactive Figma/tldraw-style freeform crop overlay for video shapes:
// drag any of the 8 edge/corner handles to trim the video frame, or drag inside to pan
// the video within its crop window. Double-click a video or choose Crop -> Freeform crop.
import { useEffect } from 'react'
import { useEditor, useValue, type TLVideoShape } from 'tldraw'
import { Check, RotateCcw } from 'lucide-react'
import { croppingVideoIdAtom, getVideoCrop, type VideoCrop } from './boardMediaState'
import { applyCropPreset } from './boardPowerTools'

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
			if (event.key === 'Enter' || event.key === 'Escape') {
				event.preventDefault()
				event.stopPropagation()
				croppingVideoIdAtom.set(null)
				editor.focus()
			}
		}
		window.addEventListener('keydown', onKey, true)
		return () => window.removeEventListener('keydown', onKey, true)
	}, [editor, croppingId])

	if (!croppingId || !shape || readOnly) return null

	const bounds = editor.getShapePageBounds(shape)
	if (!bounds) return null

	const crop: VideoCrop = getVideoCrop(shape) ?? {
		topLeft: { x: 0, y: 0 },
		bottomRight: { x: 1, y: 1 },
		isCircle: false,
	}
	const cw = Math.max(0.02, crop.bottomRight.x - crop.topLeft.x)
	const ch = Math.max(0.02, crop.bottomRight.y - crop.topLeft.y)
	const fullW = shape.props.w / cw
	const fullH = shape.props.h / ch
	const fullX = bounds.x - crop.topLeft.x * fullW
	const fullY = bounds.y - crop.topLeft.y * fullH

	const cropTL = editor.pageToViewport({ x: bounds.x, y: bounds.y })
	const cropBR = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
	const fullTL = editor.pageToViewport({ x: fullX, y: fullY })
	const fullBR = editor.pageToViewport({ x: fullX + fullW, y: fullY + fullH })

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
		const initCrop = {
			topLeft: { ...crop.topLeft },
			bottomRight: { ...crop.bottomRight },
			isCircle: Boolean(crop.isCircle),
		}
		const initCw = Math.max(0.02, initCrop.bottomRight.x - initCrop.topLeft.x)
		const initCh = Math.max(0.02, initCrop.bottomRight.y - initCrop.topLeft.y)
		const initFullW = initW / initCw
		const initFullH = initH / initCh
		const initFullX = initShapeX - initCrop.topLeft.x * initFullW
		const initFullY = initShapeY - initCrop.topLeft.y * initFullH
		const minFracW = Math.min(0.9, Math.max(0.05, 32 / initFullW))
		const minFracH = Math.min(0.9, Math.max(0.05, 32 / initFullH))

		editor.markHistoryStoppingPoint(kind === 'pan' ? 'Pan cropped video' : 'Crop video')

		const onMove = (moveEvent: PointerEvent) => {
			const dx = (moveEvent.clientX - startClientX) / startZoom
			const dy = (moveEvent.clientY - startClientY) / startZoom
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

			editor.updateShape({
				id: shape.id,
				type: 'video',
				x: initFullX + x0 * initFullW,
				y: initFullY + y0 * initFullH,
				props: {
					w: Math.max(20, (x1 - x0) * initFullW),
					h: Math.max(20, (y1 - y0) * initFullH),
				},
				meta: { ...(live.meta ?? {}), boardCrop: nextCrop },
			})
		}

		const onUp = () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
	}

	const isCropped = Boolean(getVideoCrop(shape))
	const boxW = Math.max(0, cropBR.x - cropTL.x)
	const boxH = Math.max(0, cropBR.y - cropTL.y)

	return (
		<div className="board-video-crop-layer">
			<div
				className="board-video-crop-ghost"
				style={{
					left: fullTL.x,
					top: fullTL.y,
					width: Math.max(0, fullBR.x - fullTL.x),
					height: Math.max(0, fullBR.y - fullTL.y),
				}}
			/>
			<div
				className={`board-video-crop-box ${crop.isCircle ? 'is-circle' : ''}`}
				style={{ left: cropTL.x, top: cropTL.y, width: boxW, height: boxH }}
				onPointerDown={startDrag('pan')}
				onDoubleClick={(e) => {
					e.stopPropagation()
					croppingVideoIdAtom.set(null)
					editor.focus()
				}}
			>
				<span className="board-crop-dimensions">{Math.round(shape.props.w)} × {Math.round(shape.props.h)}</span>
				<div className="board-crop-thirds" aria-hidden="true" />
				<span className="board-crop-pan-hint">Drag to reposition</span>
				{HANDLES.map((h) => (
					<button
						key={h.id}
						type="button"
						className={`board-video-crop-handle ${h.className}`}
						aria-label={h.label}
						onPointerDown={startDrag(h.id)}
						onDoubleClick={(e) => {
							e.stopPropagation()
							applyCropPreset(editor, 'reset', [shape])
						}}
					/>
				))}
			</div>
			<div
				className="board-video-crop-bar"
				style={{ left: cropTL.x + boxW / 2, top: cropBR.y + 12 }}
				onPointerDown={(e) => e.stopPropagation()}
			>
				{(['square', '4:5', '4:3', '16:9', 'circle'] as const).map(preset =>
					<button key={preset} type="button" onClick={() => applyCropPreset(editor, preset, [shape])}>
						{preset === 'square' ? '1:1' : preset === 'circle' ? 'Circle' : preset}
					</button>)}
				{isCropped && (
					<button type="button" onClick={() => applyCropPreset(editor, 'reset', [shape])}>
						<RotateCcw size={13} /> Reset
					</button>
				)}
				<button
					type="button"
					className="is-primary"
					onClick={() => { croppingVideoIdAtom.set(null); editor.focus() }}
				>
					<Check size={13} /> Done
				</button>
			</div>
		</div>
	)
}
