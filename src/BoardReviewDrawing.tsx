// Unified Pro Pen canvas for Video Review (both Review Workspace and inline on-canvas notes).
// Shares the exact same 4 tools (Pen, Highlighter, Arrow, Eraser), 7 colors, 3 weights,
// smooth curved ink, Hold-to-Snap (line / circle / box), and per-stroke Undo as the Board canvas.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { BoardPenBar } from './BoardDrawOptions'
import {
	PEN_WEIGHTS,
	buildPenCursorCss,
	normalizeHex,
	recognizeSnappedShape,
	type PenToolId,
	type PenWeightId,
} from './boardPen'
import {
	normalizeReviewStroke,
	type ReviewSnappedShape,
	type ReviewStroke,
	type ReviewStrokePoint,
	type RichReviewStroke,
} from './boardVideoReview'

export const REVIEW_PEN = '#e5484d'

const REVIEW_PEN_PREFS_KEY = 'board.review-pen.v1'

function loadReviewPenPrefs(): { colorHex: string; weight: PenWeightId } {
	try {
		const raw = localStorage.getItem(REVIEW_PEN_PREFS_KEY)
		if (raw) {
			const parsed = JSON.parse(raw) as { colorHex?: string; weight?: PenWeightId }
			const valid = parsed.colorHex ? normalizeHex(parsed.colorHex) : null
			return {
				colorHex: valid ?? REVIEW_PEN,
				weight: parsed.weight === 's' || parsed.weight === 'l' ? parsed.weight : 'm',
			}
		}
	} catch { /* Ignore storage errors. */ }
	return { colorHex: REVIEW_PEN, weight: 'm' }
}

function saveReviewPenPrefs(colorHex: string, weight: PenWeightId) {
	try {
		localStorage.setItem(REVIEW_PEN_PREFS_KEY, JSON.stringify({ colorHex, weight }))
	} catch { /* Ignore storage errors. */ }
}

function strokeWidthPx(stroke: RichReviewStroke, scale: number): number {
	const spec = PEN_WEIGHTS.find((w) => w.id === stroke.weight) ?? PEN_WEIGHTS[1]
	const base = stroke.tool === 'highlight' ? spec.highlightReviewPx : spec.reviewPx
	return base * scale
}

function drawArrowhead(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, lineWidth: number) {
	const angle = Math.atan2(y2 - y1, x2 - x1)
	const headLen = Math.max(lineWidth * 3.6, 14)
	const spread = Math.PI / 6.5
	ctx.beginPath()
	ctx.moveTo(x2 - headLen * Math.cos(angle - spread), y2 - headLen * Math.sin(angle - spread))
	ctx.lineTo(x2, y2)
	ctx.lineTo(x2 - headLen * Math.cos(angle + spread), y2 - headLen * Math.sin(angle + spread))
	ctx.stroke()
}

function drawSmoothFreehand(ctx: CanvasRenderingContext2D, points: ReviewStrokePoint[], w: number, h: number) {
	const valid = points.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
	if (!valid.length) return
	ctx.beginPath()
	const p0 = valid[0]
	ctx.moveTo(p0.x * w, p0.y * h)
	if (valid.length === 1) {
		ctx.lineTo(p0.x * w + 0.1, p0.y * h)
		ctx.stroke()
		return
	}
	if (valid.length === 2) {
		ctx.lineTo(valid[1].x * w, valid[1].y * h)
		ctx.stroke()
		return
	}
	// Quadratic Bezier midpoint smoothing removes polygonal mouse jitter while staying faithful to the stroke.
	for (let i = 1; i < valid.length - 1; i++) {
		const cur = valid[i]
		const next = valid[i + 1]
		const midX = ((cur.x + next.x) / 2) * w
		const midY = ((cur.y + next.y) / 2) * h
		ctx.quadraticCurveTo(cur.x * w, cur.y * h, midX, midY)
	}
	const last = valid[valid.length - 1]
	ctx.lineTo(last.x * w, last.y * h)
	ctx.stroke()
}

function drawRichStroke(ctx: CanvasRenderingContext2D, stroke: RichReviewStroke, w: number, h: number, scale: number) {
	const lineWidth = strokeWidthPx(stroke, scale)
	ctx.save()
	ctx.lineCap = 'round'
	ctx.lineJoin = 'round'
	ctx.strokeStyle = stroke.color || REVIEW_PEN
	ctx.lineWidth = lineWidth
	if (stroke.tool === 'highlight') {
		ctx.globalAlpha = 0.38
	}

	const shape = stroke.shape
	if (shape) {
		if (shape.kind === 'line' || shape.kind === 'arrow') {
			const x1 = shape.x1 * w
			const y1 = shape.y1 * h
			const x2 = shape.x2 * w
			const y2 = shape.y2 * h
			ctx.beginPath()
			ctx.moveTo(x1, y1)
			ctx.lineTo(x2, y2)
			ctx.stroke()
			if (shape.kind === 'arrow' && Math.hypot(x2 - x1, y2 - y1) > 4) {
				drawArrowhead(ctx, x1, y1, x2, y2, lineWidth)
			}
		} else if (shape.kind === 'ellipse') {
			ctx.beginPath()
			ctx.ellipse(shape.cx * w, shape.cy * h, Math.max(1, shape.rx * w), Math.max(1, shape.ry * h), 0, 0, Math.PI * 2)
			ctx.stroke()
		} else if (shape.kind === 'rect') {
			ctx.beginPath()
			ctx.rect(shape.x * w, shape.y * h, shape.w * w, shape.h * h)
			ctx.stroke()
		}
		ctx.restore()
		return
	}

	drawSmoothFreehand(ctx, stroke.points, w, h)
	ctx.restore()
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
	const dx = x2 - x1
	const dy = y2 - y1
	const lenSq = dx * dx + dy * dy
	if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1)
	const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq))
	return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

function hitTestReviewStroke(raw: ReviewStroke, px: number, py: number, w: number, h: number, tolPx: number): boolean {
	const stroke = normalizeReviewStroke(raw)
	if (!stroke) return false
	const tol = Math.max(tolPx, stroke.tool === 'highlight' ? 16 : 11)
	const shape = stroke.shape
	if (shape) {
		if (shape.kind === 'line' || shape.kind === 'arrow') {
			return distToSegment(px, py, shape.x1 * w, shape.y1 * h, shape.x2 * w, shape.y2 * h) <= tol
		}
		if (shape.kind === 'ellipse') {
			const cx = shape.cx * w
			const cy = shape.cy * h
			const rx = Math.max(1, shape.rx * w)
			const ry = Math.max(1, shape.ry * h)
			const norm = Math.hypot((px - cx) / rx, (py - cy) / ry)
			const avgR = (rx + ry) / 2
			return Math.abs(norm - 1) * avgR <= tol
		}
		if (shape.kind === 'rect') {
			const x0 = shape.x * w
			const y0 = shape.y * h
			const x1 = (shape.x + shape.w) * w
			const y1 = (shape.y + shape.h) * h
			return (
				distToSegment(px, py, x0, y0, x1, y0) <= tol ||
				distToSegment(px, py, x1, y0, x1, y1) <= tol ||
				distToSegment(px, py, x1, y1, x0, y1) <= tol ||
				distToSegment(px, py, x0, y1, x0, y0) <= tol
			)
		}
	}
	const pts = stroke.points
	for (let i = 0; i < pts.length; i++) {
		const a = pts[i]
		const b = pts[Math.min(pts.length - 1, i + 1)]
		if (distToSegment(px, py, a.x * w, a.y * h, b.x * w, b.y * h) <= tol) return true
	}
	return false
}

export function BoardReviewDrawing({
	strokes,
	onDraw,
	onErase,
	onUndo,
	showToolbar = false,
}: {
	strokes: ReviewStroke[]
	onDraw?: (stroke: ReviewStroke) => void
	onErase?: (index: number) => void
	onUndo?: () => void
	showToolbar?: boolean
}) {
	const canvas = useRef<HTMLCanvasElement>(null)
	const [tool, setTool] = useState<PenToolId>('draw')
	const [colorHex, setColorHex] = useState<string>(() => loadReviewPenPrefs().colorHex)
	const [weight, setWeight] = useState<PenWeightId>(() => loadReviewPenPrefs().weight)
	const active = useRef<{
		id: number
		tool: 'draw' | 'highlight' | 'arrow'
		color: string
		weight: PenWeightId
		points: ReviewStrokePoint[]
		shape?: ReviewSnappedShape
		holdTimer: number | null
		lastX: number
		lastY: number
	} | null>(null)
	const erasingRef = useRef<number | null>(null)
	const strokesRef = useRef(strokes)
	strokesRef.current = strokes

	const selectColorHex = (next: string) => {
		const clean = normalizeHex(next) ?? REVIEW_PEN
		setColorHex(clean)
		saveReviewPenPrefs(clean, weight)
	}
	const selectWeight = (next: PenWeightId) => {
		setWeight(next)
		saveReviewPenPrefs(colorHex, next)
	}

	const render = () => {
		const el = canvas.current
		const ctx = el?.getContext('2d')
		if (!el || !ctx) return
		const scale = window.devicePixelRatio || 1
		const w = Math.max(1, Math.min(4096, Math.round(el.clientWidth * scale)))
		const h = Math.max(1, Math.min(4096, Math.round(el.clientHeight * scale)))
		if (el.width !== w || el.height !== h) {
			el.width = w
			el.height = h
		}
		ctx.clearRect(0, 0, w, h)
		for (const raw of strokesRef.current) {
			const norm = normalizeReviewStroke(raw)
			if (norm) drawRichStroke(ctx, norm, w, h, scale)
		}
		if (active.current) {
			drawRichStroke(
				ctx,
				{
					tool: active.current.tool,
					color: active.current.color,
					weight: active.current.weight,
					points: active.current.points,
					shape: active.current.shape,
				},
				w,
				h,
				scale,
			)
		}
	}

	useLayoutEffect(() => {
		const el = canvas.current
		if (!el) return
		render()
		const observer = new ResizeObserver(render)
		observer.observe(el)
		return () => observer.disconnect()
	}, [strokes])

	// Keyboard shortcuts while actively drawing in Review mode: Ctrl+Z undo, [ / ] weight.
	useEffect(() => {
		if (!onDraw) return
		const onKey = (event: KeyboardEvent) => {
			const target = event.target as HTMLElement | null
			if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
			const mod = event.metaKey || event.ctrlKey
			if (mod && !event.shiftKey && event.key.toLowerCase() === 'z' && onUndo && strokesRef.current.length > 0) {
				event.preventDefault()
				event.stopPropagation()
				onUndo()
				return
			}
			if (!mod && !event.altKey && (event.key === '[' || event.key === ']')) {
				const idx = PEN_WEIGHTS.findIndex((w) => w.id === weight)
				const nextIdx = Math.max(0, Math.min(PEN_WEIGHTS.length - 1, idx + (event.key === ']' ? 1 : -1)))
				if (nextIdx !== idx) {
					event.preventDefault()
					event.stopPropagation()
					selectWeight(PEN_WEIGHTS[nextIdx].id)
				}
			}
		}
		window.addEventListener('keydown', onKey, true)
		return () => window.removeEventListener('keydown', onKey, true)
	}, [onDraw, onUndo, weight, colorHex])

	const clearHoldTimer = () => {
		if (active.current?.holdTimer !== null && active.current?.holdTimer !== undefined) {
			window.clearTimeout(active.current.holdTimer)
			active.current.holdTimer = null
		}
	}

	const point = (event: PointerEvent<HTMLCanvasElement>): ReviewStrokePoint => {
		const rect = event.currentTarget.getBoundingClientRect()
		return {
			x: Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width))),
			y: Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height))),
			...(event.pointerType === 'pen' && event.pressure > 0 ? { p: Number(event.pressure.toFixed(3)) } : {}),
		}
	}

	const tryHoldSnap = () => {
		const cur = active.current
		const el = canvas.current
		if (!cur || !el || cur.tool === 'arrow' || cur.points.length < 4) return
		const rect = el.getBoundingClientRect()
		const pxPts = cur.points.map((p) => ({ x: p.x * rect.width, y: p.y * rect.height }))
		const snapped = recognizeSnappedShape(pxPts)
		if (!snapped) return
		if (snapped.kind === 'line') {
			cur.shape = {
				kind: 'line',
				x1: snapped.x1 / rect.width,
				y1: snapped.y1 / rect.height,
				x2: snapped.x2 / rect.width,
				y2: snapped.y2 / rect.height,
			}
		} else if (snapped.kind === 'ellipse') {
			cur.shape = {
				kind: 'ellipse',
				cx: snapped.cx / rect.width,
				cy: snapped.cy / rect.height,
				rx: snapped.rx / rect.width,
				ry: snapped.ry / rect.height,
			}
		} else {
			cur.shape = {
				kind: 'rect',
				x: snapped.x / rect.width,
				y: snapped.y / rect.height,
				w: snapped.w / rect.width,
				h: snapped.h / rect.height,
			}
		}
		render()
	}

	const eraseAt = (event: PointerEvent<HTMLCanvasElement>) => {
		if (!onErase) return
		const el = canvas.current
		if (!el) return
		const rect = el.getBoundingClientRect()
		const px = event.clientX - rect.left
		const py = event.clientY - rect.top
		for (let i = strokesRef.current.length - 1; i >= 0; i--) {
			if (hitTestReviewStroke(strokesRef.current[i], px, py, rect.width, rect.height, 12)) {
				onErase(i)
				break
			}
		}
	}

	const interactive = Boolean(onDraw)
	const liveCursor = interactive ? buildPenCursorCss(tool, colorHex) : undefined

	return (
		<>
			<canvas
				ref={canvas}
				className={`board-review-drawing ${tool === 'eraser' ? 'is-eraser' : ''}`}
				data-drawing={interactive}
				style={liveCursor ? { cursor: liveCursor } : undefined}
				aria-label="Frame drawing"
				onPointerDown={(event) => {
					if (!interactive || event.button !== 0 || active.current) return
					event.stopPropagation()
					event.preventDefault()
					event.currentTarget.setPointerCapture(event.pointerId)
					if (tool === 'eraser') {
						erasingRef.current = event.pointerId
						eraseAt(event)
						return
					}
					const pt = point(event)
					active.current = {
						id: event.pointerId,
						tool,
						color: colorHex,
						weight,
						points: [pt],
						shape: tool === 'arrow' ? { kind: 'arrow', x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y } : undefined,
						holdTimer: null,
						lastX: event.clientX,
						lastY: event.clientY,
					}
					render()
				}}
				onPointerMove={(event) => {
					if (erasingRef.current === event.pointerId) {
						event.stopPropagation()
						eraseAt(event)
						return
					}
					const cur = active.current
					if (!cur || cur.id !== event.pointerId) return
					event.stopPropagation()
					const pt = point(event)
					if (cur.tool === 'arrow') {
						const start = cur.points[0]
						cur.points = [start, pt]
						cur.shape = { kind: 'arrow', x1: start.x, y1: start.y, x2: pt.x, y2: pt.y }
						render()
						return
					}
					if (event.shiftKey) {
						clearHoldTimer()
						const start = cur.points[0]
						cur.points = [start, pt]
						cur.shape = { kind: 'line', x1: start.x, y1: start.y, x2: pt.x, y2: pt.y }
						render()
						return
					}
					if (cur.points.length < 1000) cur.points.push(pt)
					if (Math.hypot(event.clientX - cur.lastX, event.clientY - cur.lastY) > 5) {
						cur.lastX = event.clientX
						cur.lastY = event.clientY
						cur.shape = undefined
						clearHoldTimer()
						cur.holdTimer = window.setTimeout(tryHoldSnap, 350)
					}
					render()
				}}
				onPointerUp={(event) => {
					if (erasingRef.current === event.pointerId) {
						erasingRef.current = null
						return
					}
					const cur = active.current
					if (!cur || cur.id !== event.pointerId) return
					event.stopPropagation()
					clearHoldTimer()
					const finished: RichReviewStroke = {
						tool: cur.tool,
						color: cur.color,
						weight: cur.weight,
						points: cur.points,
						...(cur.shape ? { shape: cur.shape } : {}),
					}
					active.current = null
					onDraw?.(finished)
					render()
				}}
				onLostPointerCapture={() => {
					clearHoldTimer()
					erasingRef.current = null
					active.current = null
					render()
				}}
			/>
			{interactive && showToolbar && (
				<BoardPenBar
					className="x4r-pen-bar"
					popoverPlacement="below"
					activeTool={tool}
					colorHex={colorHex}
					weight={weight}
					onSelectTool={setTool}
					onSelectColorHex={selectColorHex}
					onSelectWeight={selectWeight}
					onUndo={onUndo}
					canUndo={strokes.length > 0}
				/>
			)}
		</>
	)
}
