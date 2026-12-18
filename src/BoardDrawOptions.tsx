// Unified Miro-inspired Pro Pen bar (BoardPenBar) + 3 Preset Spots + Thickness/Color Popover +
// Live Tool Icon Cursor + Custom Hex Ink + Live Hold-to-Snap + Auto-Attach over images.
// Shared across the Board canvas, Image markups, and Video Review mode.
import { useEffect, useRef, useState } from 'react'
import {
	DefaultSizeStyle,
	b64Vecs,
	type Editor,
	type TLDrawShape,
	type TLHighlightShape,
	type TLImageShape,
	type TLShape,
	type TLShapeId,
	type VecModel,
} from 'tldraw'
import { Undo2 } from 'lucide-react'
import { PenPresetPopover } from './BoardColorPicker'
import { MakeIcon } from './boardMakeIcons'
import {
	PEN_TOOLS,
	buildPenCursorCss,
	clampThickness,
	isLightHex,
	loadPenPresetStore,
	recognizeSnappedShape,
	sampleEllipsePoints,
	savePenPresetStore,
	thicknessToDotPx,
	thicknessToTldrawSize,
	type PenPreset,
	type PenPresetStore,
	type PenToolId,
} from './boardPen'

export type DrawingToolId = PenToolId

/** Shared 3-tool + 3-preset Miro-inspired floating pen capsule used on Canvas and inside Video Review. */
export function BoardPenBar({
	activeTool,
	presetStore,
	onSelectTool,
	onSelectPreset,
	onUpdatePreset,
	onUndo,
	canUndo = false,
	popoverPlacement = 'above',
	className = '',
}: {
	activeTool: PenToolId
	presetStore: PenPresetStore
	onSelectTool: (id: PenToolId) => void
	onSelectPreset: (index: number) => void
	onUpdatePreset: (index: number, patch: Partial<PenPreset>) => void
	onUndo?: () => void
	canUndo?: boolean
	popoverPlacement?: 'above' | 'below'
	className?: string
}) {
	const [openIndex, setOpenIndex] = useState<number | null>(null)

	// Close preset popover if switching to Eraser
	useEffect(() => {
		if (activeTool === 'eraser') setOpenIndex(null)
	}, [activeTool])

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
					onClick={() => {
						setOpenIndex(null)
						onSelectTool(id)
					}}
				>
					<MakeIcon name={icon} size={18} />
				</button>
			))}
			{activeTool !== 'eraser' && (
				<>
					<span className="x4m-vsep" aria-hidden="true" />
					<div className="x4m-presets" role="group" aria-label="Pen presets">
						{presetStore.presets.map((preset, idx) => {
							const active = presetStore.active === idx
							const dotPx = thicknessToDotPx(preset.thickness)
							const light = isLightHex(preset.color)
							return (
								<div key={idx} className="x4m-pop-anchor">
									<button
										type="button"
										className={`x4m-preset-spot ${active ? 'is-active' : ''}`}
										aria-label={`Preset ${idx + 1} (${preset.thickness}px)`}
										aria-pressed={active}
										aria-expanded={openIndex === idx}
										title={active ? `Thickness ${preset.thickness} · Click to customize` : `Preset ${idx + 1} (Thickness ${preset.thickness})`}
										onClick={() => {
											if (active) {
												setOpenIndex((cur) => (cur === idx ? null : idx))
											} else {
												onSelectPreset(idx)
												setOpenIndex(null)
											}
										}}
									>
										<i
											className={light ? 'is-light' : ''}
											style={{
												width: dotPx,
												height: dotPx,
												backgroundColor: preset.color,
											}}
										/>
									</button>
									{openIndex === idx && (
										<PenPresetPopover
											preset={preset}
											placement={popoverPlacement}
											onChange={(patch) => onUpdatePreset(idx, patch)}
											onClose={() => setOpenIndex(null)}
										/>
									)}
								</div>
							)
						})}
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
function autoAttachStrokeToImage(editor: Editor, stroke: TLDrawShape | TLHighlightShape) {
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

	if (keepTool === 'draw' || keepTool === 'highlight') {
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
	const [penStore, setPenStore] = useState<PenPresetStore>(() => loadPenPresetStore('canvas', 'draw'))
	const [highlightStore, setHighlightStore] = useState<PenPresetStore>(() => loadPenPresetStore('canvas', 'highlight'))

	const isHighlight = activeTool === 'highlight'
	const currentStore = isHighlight ? highlightStore : penStore
	const activePreset = currentStore.presets[currentStore.active] ?? currentStore.presets[0]
	const activePresetRef = useRef(activePreset)
	activePresetRef.current = activePreset

	// Sync tldraw's DefaultSizeStyle whenever active tool or preset thickness changes.
	useEffect(() => {
		if (activeTool === 'eraser') return
		editor.setStyleForNextShapes(DefaultSizeStyle, thicknessToTldrawSize(activePreset.thickness, isHighlight))
	}, [editor, activeTool, activePreset.thickness, isHighlight])

	// Apply live tool-icon + ink-color cursor directly onto the canvas container while drawing.
	useEffect(() => {
		const container = editor.getContainer()
		const cursorCss = buildPenCursorCss(activeTool, activePreset.color)
		container.style.setProperty('--board-pen-cursor', cursorCss)
		container.dataset.penCursor = activeTool
		return () => {
			delete container.dataset.penCursor
			container.style.removeProperty('--board-pen-cursor')
		}
	}, [editor, activeTool, activePreset.color])

	// Hold-to-Snap (live morph while holding) + Custom Hex ink tagging + Image Auto-Attach.
	const holdRef = useRef<{ down: boolean; snapped: boolean; x: number; y: number; timer: number | null; shapeId: TLShapeId | null }>({
		down: false,
		snapped: false,
		x: 0,
		y: 0,
		timer: null,
		shapeId: null,
	})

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
		}

		window.addEventListener('pointerdown', onDown, true)
		window.addEventListener('pointermove', onMove, true)
		window.addEventListener('pointerup', onUp, true)
		window.addEventListener('pointercancel', onUp, true)

		const offCreate = editor.sideEffects.registerAfterCreateHandler('shape', (shape) => {
			if (shape.type === 'draw' || shape.type === 'highlight') {
				holdRef.current.shapeId = shape.id
				const hex = activePresetRef.current.color
				const existing = (shape.meta as { boardColor?: string } | undefined)?.boardColor
				if (hex && existing !== hex) {
					queueMicrotask(() => {
						const live = editor.getShape(shape.id)
						if (live && (live.type === 'draw' || live.type === 'highlight')) {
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

	const updateStore = (updater: (prev: PenPresetStore) => PenPresetStore) => {
		if (isHighlight) {
			setHighlightStore((prev) => {
				const next = updater(prev)
				savePenPresetStore('canvas', 'highlight', next)
				return next
			})
		} else {
			setPenStore((prev) => {
				const next = updater(prev)
				savePenPresetStore('canvas', 'draw', next)
				return next
			})
		}
	}

	const selectPreset = (index: number) => {
		updateStore((prev) => ({ ...prev, active: index }))
		editor.focus()
	}

	const updatePreset = (index: number, patch: Partial<PenPreset>) => {
		updateStore((prev) => {
			const presets = [...prev.presets] as [PenPreset, PenPreset, PenPreset]
			presets[index] = {
				color: patch.color ?? presets[index].color,
				thickness: patch.thickness !== undefined ? clampThickness(patch.thickness) : presets[index].thickness,
			}
			return { ...prev, presets }
		})
	}

	// [ and ] keyboard shortcuts step active preset thickness down/up cleanly while drawing.
	useEffect(() => {
		if (activeTool === 'eraser') return
		const onKey = (event: KeyboardEvent) => {
			if (event.metaKey || event.ctrlKey || event.altKey) return
			if (event.key !== '[' && event.key !== ']') return
			const target = event.target as HTMLElement | null
			if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
			event.preventDefault()
			event.stopPropagation()
			const delta = event.key === ']' ? 1 : -1
			updatePreset(currentStore.active, { thickness: clampThickness(activePresetRef.current.thickness + delta) })
		}
		window.addEventListener('keydown', onKey, true)
		return () => window.removeEventListener('keydown', onKey, true)
	}, [activeTool, currentStore.active, isHighlight])

	return (
		<BoardPenBar
			activeTool={activeTool}
			presetStore={currentStore}
			onSelectTool={onSelectTool}
			onSelectPreset={selectPreset}
			onUpdatePreset={updatePreset}
		/>
	)
}
