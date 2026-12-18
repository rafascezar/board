// Unified Pro Pen bar (BoardPenBar) + Live Tool Icon Cursor + Custom Hex Ink +
// Live Hold-to-Snap + Auto-Attach over images.
// Shared across the Board canvas, Image markups, and Video Review mode.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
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
import { PenColorWheelButton, PenPaletteButton } from './BoardColorPicker'
import { MakeIcon } from './boardMakeIcons'
import {
	PEN_PALETTES,
	PEN_TOOLS,
	PEN_WEIGHTS,
	buildPenCursorCss,
	colourHexFromId,
	normalizeHex,
	recognizeSnappedShape,
	sampleEllipsePoints,
	type PenPaletteId,
	type PenToolId,
	type PenWeightId,
} from './boardPen'

export type DrawingToolId = PenToolId

const PALETTE_KEY = 'board.pen.palette.v1'
const CUSTOM_HEX_KEY = 'board.pen.canvas-hex.v1'

function loadPaletteId(): PenPaletteId {
	try {
		const raw = localStorage.getItem(PALETTE_KEY)
		if (raw === 'pastel' || raw === 'neon' || raw === 'studio') return raw
	} catch { /* ignore */ }
	return 'studio'
}

function savePaletteId(id: PenPaletteId) {
	try { localStorage.setItem(PALETTE_KEY, id) } catch { /* ignore */ }
}

function loadSavedHex(fallback: string): string {
	try {
		const raw = localStorage.getItem(CUSTOM_HEX_KEY)
		const valid = raw ? normalizeHex(raw) : null
		if (valid) return valid
	} catch { /* ignore */ }
	return fallback
}

function saveSavedHex(hex: string) {
	try { localStorage.setItem(CUSTOM_HEX_KEY, hex) } catch { /* ignore */ }
}

function WavyWeightIcon({ strokePx }: { strokePx: number }) {
	return (
		<svg width="20" height="16" viewBox="0 0 20 16" fill="none" aria-hidden="true">
			<path
				d="M2.5 11.2C4.6 4.2 7.2 4.2 9.8 8.2C12.4 12.2 15.2 12 17.5 5"
				stroke="currentColor"
				strokeWidth={strokePx}
				strokeLinecap="round"
			/>
		</svg>
	)
}

/** Shared 4-tool floating pen capsule used identically on the Canvas and inside Video Review. */
export function BoardPenBar({
	activeTool,
	colorHex,
	weight,
	onSelectTool,
	onSelectColorHex,
	onSelectWeight,
	onUndo,
	canUndo = false,
	popoverPlacement = 'above',
	className = '',
}: {
	activeTool: PenToolId
	colorHex: string
	weight: PenWeightId
	onSelectTool: (id: PenToolId) => void
	onSelectColorHex: (hex: string, tldrawColor?: string) => void
	onSelectWeight: (id: PenWeightId) => void
	onUndo?: () => void
	canUndo?: boolean
	popoverPlacement?: 'above' | 'below'
	className?: string
}) {
	const [paletteId, setPaletteId] = useState<PenPaletteId>(loadPaletteId)
	const palette = PEN_PALETTES.find((p) => p.id === paletteId) ?? PEN_PALETTES[0]
	const normalizedActive = normalizeHex(colorHex) ?? '#111111'
	const matchesSwatch = palette.swatches.some((s) => s.hex.toLowerCase() === normalizedActive)

	const changePalette = (id: PenPaletteId) => {
		setPaletteId(id)
		savePaletteId(id)
	}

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
					<div className="x4m-weights" role="group" aria-label="Stroke weight">
						{PEN_WEIGHTS.map(({ id, label, strokePx }) => (
							<button
								key={id}
								type="button"
								className="x4m-wt"
								aria-label={`${label} stroke`}
								title={`${label} ([ / ])`}
								aria-pressed={weight === id}
								onClick={() => onSelectWeight(id)}
							>
								<WavyWeightIcon strokePx={strokePx} />
							</button>
						))}
					</div>
					<span className="x4m-vsep" aria-hidden="true" />
					<div className="x4m-colours" role="group" aria-label="Stroke colour">
						{palette.swatches.map(({ id, label, hex, tldrawColor }) => {
							const active = hex.toLowerCase() === normalizedActive
							const ring = hex.toLowerCase() === '#ffffff' ? 'var(--x4-ink)' : hex
							return (
								<button
									key={id}
									type="button"
									className="x4m-dot"
									aria-label={`Stroke colour: ${label.toLowerCase()}`}
									title={label}
									aria-pressed={active}
									style={{ background: hex, '--ring-color': ring } as CSSProperties}
									onClick={() => onSelectColorHex(hex, tldrawColor)}
								/>
							)
						})}
						<PenColorWheelButton
							hex={normalizedActive}
							isCustomActive={!matchesSwatch}
							placement={popoverPlacement}
							onChangeHex={(hex) => onSelectColorHex(hex)}
						/>
						<PenPaletteButton
							paletteId={paletteId}
							placement={popoverPlacement}
							onSelectPalette={changePalette}
						/>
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
	if (live.parentId === targetImage.parentId && targetImage.parentId !== editor.getCurrentPageId()) return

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
	const [activeHex, setActiveHex] = useState<string>(() => loadSavedHex(colourHexFromId(rawColour)))
	const activeHexRef = useRef(activeHex)
	activeHexRef.current = activeHex

	const weight: PenWeightId = activeTool === 'highlight'
		? (rawSize === 'm' ? 's' : rawSize === 'xl' ? 'l' : 'm')
		: (rawSize === 's' ? 's' : rawSize === 'l' || rawSize === 'xl' ? 'l' : 'm')

	// Apply live tool-icon + ink-color cursor directly onto the canvas container while drawing.
	useEffect(() => {
		const container = editor.getContainer()
		const cursorCss = buildPenCursorCss(activeTool, activeHex)
		container.style.setProperty('--board-pen-cursor', cursorCss)
		container.dataset.penCursor = activeTool
		return () => {
			delete container.dataset.penCursor
			container.style.removeProperty('--board-pen-cursor')
		}
	}, [editor, activeTool, activeHex])

	// Hold-to-Snap (live morph while holding) + Custom Hex ink tagging + Image Auto-Attach.
	const holdRef = useRef<{ down: boolean; snapped: boolean; x: number; y: number; timer: number | null; shapeId: TLShapeId | null }>({
		down: false,
		snapped: false,
		x: 0,
		y: 0,
		timer: null,
		shapeId: null,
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
				if (!holdRef.current.down) return
				holdRef.current.snapped = true
				const id = holdRef.current.shapeId
				if (id) {
					const live = editor.getShape(id)
					if (live && (live.type === 'draw' || live.type === 'highlight')) {
						snapCanvasStroke(editor, live)
					}
				}
			}, 350)
		}
		const onDown = (event: PointerEvent) => {
			if (event.button !== 0) return
			holdRef.current.down = true
			holdRef.current.snapped = false
			holdRef.current.shapeId = null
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
			if (shape.type === 'draw' || shape.type === 'highlight' || shape.type === 'arrow') {
				if (shape.type === 'draw' || shape.type === 'highlight') {
					holdRef.current.shapeId = shape.id
				} else if (holdRef.current.down) {
					pendingArrowRef.current = shape.id
				}
				const hex = activeHexRef.current
				const existing = (shape.meta as { boardColor?: string } | undefined)?.boardColor
				if (hex && existing !== hex) {
					queueMicrotask(() => {
						const live = editor.getShape(shape.id)
						if (live && (live.type === 'draw' || live.type === 'highlight' || live.type === 'arrow')) {
							editor.run(() => {
								editor.updateShape({ id: live.id, type: live.type, meta: { ...(live.meta ?? {}), boardColor: hex } })
							}, { history: 'ignore' })
						}
					})
				}
			}
		})

		const offChange = editor.sideEffects.registerAfterChangeHandler('shape', (prev, next) => {
			if ((next.type !== 'draw' && next.type !== 'highlight') || prev.type !== next.type) return
			const before = prev as TLDrawShape | TLHighlightShape
			const after = next as TLDrawShape | TLHighlightShape
			if (before.props.isComplete || !after.props.isComplete) return
			const shouldSnap = holdRef.current.snapped
			holdRef.current.snapped = false
			holdRef.current.shapeId = null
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

	const selectColorHex = (hex: string, tldrawColor?: string) => {
		const clean = normalizeHex(hex) ?? '#111111'
		setActiveHex(clean)
		saveSavedHex(clean)
		if (tldrawColor) {
			editor.setStyleForNextShapes(DefaultColorStyle, tldrawColor as never)
		}
		editor.focus()
	}

	return (
		<BoardPenBar
			activeTool={activeTool}
			colorHex={activeHex}
			weight={weight}
			onSelectTool={onSelectTool}
			onSelectColorHex={selectColorHex}
			onSelectWeight={selectWeight}
		/>
	)
}
