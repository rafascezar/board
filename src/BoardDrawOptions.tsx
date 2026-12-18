// Unified Pro Pen bar (BoardPenBar) + Canvas Hold-to-Snap + Auto-Attach over images.
// Shared across the Board canvas, Image markups, and Video Review mode.
import { useEffect, useRef } from 'react'
import {
	DefaultColorStyle,
	DefaultSizeStyle,
	b64Vecs,
	useValue,
	type Editor,
	type TLArrowShape,
	type TLDrawShape,
	type TLHighlightShape,
	type TLImageShape,
	type TLShape,
	type TLShapeId,
	type VecModel,
} from 'tldraw'
import { Undo2 } from 'lucide-react'
import { MakeIcon } from './boardMakeIcons'
import {
	PEN_COLOURS,
	PEN_TOOLS,
	PEN_WEIGHTS,
	recognizeSnappedShape,
	sampleEllipsePoints,
	type PenColourId,
	type PenToolId,
	type PenWeightId,
} from './boardPen'

export type DrawingToolId = PenToolId

/** Shared 4-tool floating pen capsule used identically on the Canvas and inside Video Review. */
export function BoardPenBar({
	activeTool,
	color,
	weight,
	onSelectTool,
	onSelectColor,
	onSelectWeight,
	onUndo,
	canUndo = false,
	className = '',
}: {
	activeTool: PenToolId
	color: PenColourId
	weight: PenWeightId
	onSelectTool: (id: PenToolId) => void
	onSelectColor: (id: PenColourId) => void
	onSelectWeight: (id: PenWeightId) => void
	onUndo?: () => void
	canUndo?: boolean
	className?: string
}) {
	return (
		<div
			className={`x4m-topts ${className}`.trim()}
			role="toolbar"
			aria-label="Pen options"
			onPointerDown={(e) => e.stopPropagation()}
		>
			{PEN_TOOLS.map(({ id, label, icon, shortcut }) => (
				<button
					key={id}
					type="button"
					className="x4m-ib"
					title={shortcut ? `${label} (${shortcut})` : label}
					aria-label={`${label} tool`}
					aria-pressed={activeTool === id}
					onClick={() => onSelectTool(id)}
				>
					<MakeIcon name={icon} size={17} />
				</button>
			))}
			{activeTool !== 'eraser' && (
				<>
					<span className="x4m-vsep" aria-hidden="true" />
					<div className="x4m-colours" role="group" aria-label="Stroke colour">
						{PEN_COLOURS.map(({ id, label, hex }) => (
							<button
								key={id}
								type="button"
								className="x4m-dot"
								aria-label={`Stroke colour: ${id}`}
								title={label}
								aria-pressed={color === id}
								style={{ background: hex }}
								onClick={() => onSelectColor(id)}
							/>
						))}
					</div>
					<span className="x4m-vsep" aria-hidden="true" />
					<div className="x4m-weights" role="group" aria-label="Stroke weight">
						{PEN_WEIGHTS.map(({ id, label, barPx }) => (
							<button
								key={id}
								type="button"
								className="x4m-wt"
								aria-label={`${label} stroke`}
								title={`${label} ([ / ])`}
								aria-pressed={weight === id}
								onClick={() => onSelectWeight(id)}
							>
								<i style={{ height: barPx }} />
							</button>
						))}
					</div>
				</>
			)}
			{onUndo && (
				<>
					<span className="x4m-vsep" aria-hidden="true" />
					<button
						type="button"
						className="x4m-ib"
						aria-label="Undo stroke"
						title="Undo stroke (Ctrl+Z)"
						disabled={!canUndo}
						onClick={onUndo}
					>
						<Undo2 size={16} />
					</button>
				</>
			)}
		</div>
	)
}

/** Converts a held-still freehand draw/highlight stroke into a crisp line, ellipse, or rectangle. */
function snapCanvasStroke(editor: Editor, shape: TLDrawShape | TLHighlightShape): boolean {
	if (shape.props.segments.length !== 1) return false
	const [segment] = shape.props.segments
	if (segment.type !== 'free') return false
	const points: VecModel[] = b64Vecs.decodePoints(segment.path, segment.dim)
	const snapped = recognizeSnappedShape(points)
	if (!snapped) return false

	let segments: TLDrawShape['props']['segments']
	let isClosed = false
	if (snapped.kind === 'line') {
		segments = [
			{
				type: 'straight',
				path: b64Vecs.encodePoints([{ x: snapped.x1, y: snapped.y1, z: 0.5 }, { x: snapped.x2, y: snapped.y2, z: 0.5 }], segment.dim),
				dim: segment.dim,
			},
		]
	} else if (snapped.kind === 'ellipse') {
		const sampled = sampleEllipsePoints(snapped.cx, snapped.cy, snapped.rx, snapped.ry, 64).map((p) => ({ x: p.x, y: p.y, z: 0.5 }))
		segments = [{ type: 'free', path: b64Vecs.encodePoints(sampled, segment.dim), dim: segment.dim }]
		isClosed = true
	} else {
		const c0 = { x: snapped.x, y: snapped.y, z: 0.5 }
		const c1 = { x: snapped.x + snapped.w, y: snapped.y, z: 0.5 }
		const c2 = { x: snapped.x + snapped.w, y: snapped.y + snapped.h, z: 0.5 }
		const c3 = { x: snapped.x, y: snapped.y + snapped.h, z: 0.5 }
		segments = [
			{ type: 'straight', path: b64Vecs.encodePoints([c0, c1], segment.dim), dim: segment.dim },
			{ type: 'straight', path: b64Vecs.encodePoints([c1, c2], segment.dim), dim: segment.dim },
			{ type: 'straight', path: b64Vecs.encodePoints([c2, c3], segment.dim), dim: segment.dim },
			{ type: 'straight', path: b64Vecs.encodePoints([c3, c0], segment.dim), dim: segment.dim },
		]
		isClosed = true
	}

	if (shape.type === 'highlight') {
		editor.updateShape<TLHighlightShape>({ id: shape.id, type: 'highlight', props: { segments } })
	} else {
		editor.updateShape<TLDrawShape>({ id: shape.id, type: 'draw', props: { segments, isClosed } })
	}
	return true
}

/** Finds the topmost unlocked image directly underneath a completed stroke and attaches the stroke to it. */
function autoAttachStrokeToImage(editor: Editor, stroke: TLDrawShape | TLHighlightShape | TLArrowShape) {
	if (editor.getIsReadonly()) return
	const live = editor.getShape(stroke.id)
	if (!live) return
	const bounds = editor.getShapePageBounds(live)
	if (!bounds) return

	// Sample the stroke's start point (when available) and center so strokes drawn over an image stick reliably.
	let probe = { x: bounds.midX, y: bounds.midY }
	if ((live.type === 'draw' || live.type === 'highlight') && live.props.segments.length > 0) {
		const pts = b64Vecs.decodePoints(live.props.segments[0].path, live.props.segments[0].dim)
		if (pts.length > 0) {
			const pagePt = editor.getShapePageTransform(live).applyToPoint(pts[0])
			probe = { x: pagePt.x, y: pagePt.y }
		}
	}

	const pageShapes = editor.getCurrentPageShapes()
	let targetImage: TLImageShape | null = null
	for (let i = pageShapes.length - 1; i >= 0; i--) {
		const candidate = pageShapes[i]
		if (candidate.type !== 'image' || editor.isShapeOrAncestorLocked(candidate)) continue
		const imgBounds = editor.getShapePageBounds(candidate)
		if (!imgBounds) continue
		const containsStart =
			probe.x >= imgBounds.x && probe.x <= imgBounds.maxX && probe.y >= imgBounds.y && probe.y <= imgBounds.maxY
		const overlapW = Math.max(0, Math.min(bounds.maxX, imgBounds.maxX) - Math.max(bounds.x, imgBounds.x))
		const overlapH = Math.max(0, Math.min(bounds.maxY, imgBounds.maxY) - Math.max(bounds.y, imgBounds.y))
		const strokeArea = Math.max(1, bounds.w * bounds.h)
		const coversHalf = (overlapW * overlapH) / strokeArea >= 0.5
		if (containsStart || coversHalf) {
			targetImage = candidate
			break
		}
	}
	if (!targetImage) return
	if (live.parentId === targetImage.parentId && targetImage.parentId !== editor.getCurrentPageId()) {
		// Already in the same parent container (e.g. already attached group).
		return
	}

	const keepTool = editor.getCurrentToolId()
	const parentShape = editor.getShape(targetImage.parentId as TLShapeId)
	const isMarkupGroup = (group: TLShape | undefined) => {
		if (!group || group.type !== 'group') return false
		const children = editor.getSortedChildIdsForParent(group.id).map((id) => editor.getShape(id)).filter(Boolean) as TLShape[]
		const imageCount = children.filter((c) => c.type === 'image').length
		return imageCount === 1 && children.every((c) => c.type === 'image' || c.type === 'draw' || c.type === 'highlight' || c.type === 'arrow')
	}

	if (isMarkupGroup(parentShape)) {
		editor.reparentShapes([live.id], parentShape!.id)
	} else if (live.parentId === targetImage.parentId) {
		editor.groupShapes([targetImage.id, live.id])
	}

	if (['draw', 'highlight', 'arrow'].includes(keepTool)) {
		editor.selectNone()
		if (editor.getCurrentToolId() !== keepTool) editor.setCurrentTool(keepTool)
	}
}

export function BoardDrawOptions({
	editor,
	activeTool,
	onSelectTool,
}: {
	editor: Editor
	activeTool: PenToolId
	onSelectTool: (id: PenToolId) => void
}) {
	const rawSize = useValue('drawing size', () => editor.getStyleForNextShape(DefaultSizeStyle), [editor])
	const rawColour = useValue('drawing colour', () => editor.getStyleForNextShape(DefaultColorStyle), [editor])

	const weight: PenWeightId = activeTool === 'highlight'
		? (rawSize === 'm' ? 's' : rawSize === 'xl' ? 'l' : 'm')
		: (rawSize === 's' ? 's' : rawSize === 'l' || rawSize === 'xl' ? 'l' : 'm')
	const colour: PenColourId = (PEN_COLOURS.find((c) => c.id === rawColour)?.id ?? 'black')

	// Hold-to-Snap state: tracks if the user paused ~350ms at the end of a freehand stroke.
	const holdRef = useRef<{ down: boolean; snapped: boolean; x: number; y: number; timer: number | null }>({
		down: false,
		snapped: false,
		x: 0,
		y: 0,
		timer: null,
	})
	const pendingArrowRef = useRef<TLShapeId | null>(null)

	useEffect(() => {
		const clearTimer = () => {
			if (holdRef.current.timer !== null) {
				window.clearTimeout(holdRef.current.timer)
				holdRef.current.timer = null
			}
		}
		const armHold = () => {
			clearTimer()
			holdRef.current.timer = window.setTimeout(() => {
				if (holdRef.current.down) holdRef.current.snapped = true
			}, 350)
		}
		const onDown = (event: PointerEvent) => {
			if (event.button !== 0) return
			holdRef.current.down = true
			holdRef.current.snapped = false
			holdRef.current.x = event.clientX
			holdRef.current.y = event.clientY
			armHold()
		}
		const onMove = (event: PointerEvent) => {
			if (!holdRef.current.down) return
			if (Math.hypot(event.clientX - holdRef.current.x, event.clientY - holdRef.current.y) > 5) {
				holdRef.current.x = event.clientX
				holdRef.current.y = event.clientY
				holdRef.current.snapped = false
				armHold()
			}
		}
		const onUp = () => {
			holdRef.current.down = false
			clearTimer()
			const arrowId = pendingArrowRef.current
			if (arrowId) {
				pendingArrowRef.current = null
				queueMicrotask(() => {
					const arrow = editor.getShape(arrowId)
					if (arrow && arrow.type === 'arrow') autoAttachStrokeToImage(editor, arrow)
				})
			}
		}

		window.addEventListener('pointerdown', onDown, true)
		window.addEventListener('pointermove', onMove, true)
		window.addEventListener('pointerup', onUp, true)
		window.addEventListener('pointercancel', onUp, true)

		const offCreate = editor.sideEffects.registerAfterCreateHandler('shape', (shape) => {
			if (shape.type === 'arrow' && holdRef.current.down) {
				pendingArrowRef.current = shape.id
			}
		})

		const offChange = editor.sideEffects.registerAfterChangeHandler('shape', (prev, next) => {
			if ((next.type !== 'draw' && next.type !== 'highlight') || prev.type !== next.type) return
			const before = prev as TLDrawShape | TLHighlightShape
			const after = next as TLDrawShape | TLHighlightShape
			if (before.props.isComplete || !after.props.isComplete) return
			const shouldSnap = holdRef.current.snapped
			holdRef.current.snapped = false
			queueMicrotask(() => {
				const live = editor.getShape(after.id) as TLDrawShape | TLHighlightShape | undefined
				if (!live) return
				if (shouldSnap) snapCanvasStroke(editor, live)
				const updated = editor.getShape(after.id) as TLDrawShape | TLHighlightShape | undefined
				if (updated) autoAttachStrokeToImage(editor, updated)
			})
		})

		return () => {
			clearTimer()
			window.removeEventListener('pointerdown', onDown, true)
			window.removeEventListener('pointermove', onMove, true)
			window.removeEventListener('pointerup', onUp, true)
			window.removeEventListener('pointercancel', onUp, true)
			offCreate()
			offChange()
		}
	}, [editor])

	// [ and ] keyboard shortcuts step stroke weight down/up cleanly while drawing.
	useEffect(() => {
		if (activeTool === 'eraser') return
		const onKey = (event: KeyboardEvent) => {
			if (event.metaKey || event.ctrlKey || event.altKey) return
			if (event.key !== '[' && event.key !== ']') return
			const target = event.target as HTMLElement | null
			if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
			const idx = PEN_WEIGHTS.findIndex((w) => w.id === weight)
			const nextIdx = Math.max(0, Math.min(PEN_WEIGHTS.length - 1, idx + (event.key === ']' ? 1 : -1)))
			if (nextIdx === idx) return
			event.preventDefault()
			event.stopPropagation()
			const nextW = PEN_WEIGHTS[nextIdx]
			editor.setStyleForNextShapes(DefaultSizeStyle, activeTool === 'highlight' ? nextW.highlightSize : nextW.canvasSize)
		}
		window.addEventListener('keydown', onKey, true)
		return () => window.removeEventListener('keydown', onKey, true)
	}, [editor, activeTool, weight])

	const selectWeight = (id: PenWeightId) => {
		const spec = PEN_WEIGHTS.find((w) => w.id === id) ?? PEN_WEIGHTS[1]
		editor.setStyleForNextShapes(DefaultSizeStyle, activeTool === 'highlight' ? spec.highlightSize : spec.canvasSize)
		editor.focus()
	}

	const selectColor = (id: PenColourId) => {
		editor.setStyleForNextShapes(DefaultColorStyle, id)
		editor.focus()
	}

	return (
		<BoardPenBar
			activeTool={activeTool}
			color={colour}
			weight={weight}
			onSelectTool={onSelectTool}
			onSelectColor={selectColor}
			onSelectWeight={selectWeight}
		/>
	)
}
