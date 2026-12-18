// Freeform (lasso) selection, Explo_04 "Selecting":
//   - Lasso tool (dock button): drag to draw; Shift adds to the selection, Alt removes from it.
//   - Anywhere on the canvas with the Select tool: Alt+drag on empty canvas (or a frame's
//     background) draws a lasso; Alt+Shift+drag removes. Alt+drag on an item still duplicates it.
// The path is an ink hairline (dashed, as in the design) over a faint ink wash with a dot where
// it started; items it encloses are hinted live and selected on release.
import { useEffect, useRef, useState } from 'react'
import type { Editor, TLShapeId } from 'tldraw'

type Point = { x: number; y: number }
export type LassoMode = 'replace' | 'add' | 'remove'
export type LassoStart = { pointerId: number; clientX: number; clientY: number; mode: LassoMode }

function contains(points: Point[], point: Point) {
	let inside = false
	for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
		const a = points[i]
		const b = points[j]
		if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) {
			inside = !inside
		}
	}
	return inside
}

/** Shapes whose centre lies inside the page-space polygon: top-level items and items in frames, never a child together with its frame. */
function shapesInPolygon(editor: Editor, polygon: Point[]): TLShapeId[] {
	if (polygon.length < 3) return []
	const focused = editor.getFocusedGroupId()
	const candidates: TLShapeId[] = []
	const visit = (parentId: typeof focused) => {
		for (const id of editor.getSortedChildIdsForParent(parentId)) {
			const shape = editor.getShape(id)
			if (!shape) continue
			candidates.push(id)
			if (shape.type === 'frame') visit(id)
		}
	}
	visit(focused)
	const hits = new Set(candidates.filter(id => {
		if (editor.isShapeOrAncestorLocked(id)) return false
		const center = editor.getShapePageBounds(id)?.center
		return !!center && contains(polygon, center)
	}))
	return [...hits].filter(id => !editor.getShapeAncestors(id).some(ancestor => hits.has(ancestor.id)))
}

function combine(editor: Editor, ids: TLShapeId[], mode: LassoMode) {
	const current = editor.getSelectedShapeIds()
	if (mode === 'add') {
		const all = new Set([...current, ...ids])
		return [...all].filter(id => !editor.getShapeAncestors(id).some(ancestor => all.has(ancestor.id)))
	}
	if (mode === 'remove') {
		const drop = new Set(ids)
		return current.filter(id => !drop.has(id))
	}
	return ids
}

export function BoardLasso({ editor, onClose, start }: { editor: Editor; onClose: () => void; start?: LassoStart }) {
	const canvas = useRef<HTMLCanvasElement>(null)
	const path = useRef<{ pointer: number; points: Point[]; mode: LassoMode } | null>(null)
	const onCloseRef = useRef(onClose)
	onCloseRef.current = onClose

	const toLocal = (clientX: number, clientY: number) => {
		const rect = canvas.current?.getBoundingClientRect()
		return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) }
	}
	const toPage = (points: Point[]) => {
		const rect = canvas.current?.getBoundingClientRect()
		return points.map(p => editor.screenToPage({ x: p.x + (rect?.left ?? 0), y: p.y + (rect?.top ?? 0) }))
	}

	const draw = () => {
		const el = canvas.current
		const ctx = el?.getContext('2d')
		const points = path.current?.points
		if (!el || !ctx) return
		const dpr = window.devicePixelRatio || 1
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
		ctx.clearRect(0, 0, el.width, el.height)
		if (!points?.length) return
		const ink = getComputedStyle(el).getPropertyValue('--ds-ink').trim() || '#111111'
		ctx.beginPath()
		ctx.moveTo(points[0].x, points[0].y)
		for (const p of points.slice(1)) ctx.lineTo(p.x, p.y)
		ctx.closePath()
		ctx.globalAlpha = 0.04
		ctx.fillStyle = ink
		ctx.fill()
		ctx.globalAlpha = 1
		ctx.strokeStyle = ink
		ctx.lineWidth = 1.25
		ctx.lineJoin = 'round'
		ctx.setLineDash([5, 4])
		ctx.stroke()
		ctx.setLineDash([])
		ctx.beginPath()
		ctx.arc(points[0].x, points[0].y, 4, 0, Math.PI * 2)
		ctx.fillStyle = ink
		ctx.fill()
	}

	// Pointer tracking runs on window so an Alt+drag that began on the canvas keeps going here.
	useEffect(() => {
		let raf = 0
		const hint = () => {
			raf = 0
			const current = path.current
			if (!current) return
			editor.setHintingShapes(current.mode === 'remove' ? [] : shapesInPolygon(editor, toPage(current.points)))
		}
		const move = (event: PointerEvent) => {
			const current = path.current
			if (!current || current.pointer !== event.pointerId) return
			current.points.push(toLocal(event.clientX, event.clientY))
			draw()
			if (!raf) raf = requestAnimationFrame(hint)
		}
		const up = (event: PointerEvent) => {
			const current = path.current
			if (!current || current.pointer !== event.pointerId) return
			path.current = null
			editor.setHintingShapes([])
			const ids = shapesInPolygon(editor, toPage(current.points))
			if (current.points.length > 2) editor.setSelectedShapes(combine(editor, ids, current.mode))
			draw()
			onCloseRef.current()
			editor.focus()
		}
		const cancel = (event: PointerEvent) => {
			if (path.current?.pointer !== event.pointerId) return
			path.current = null
			editor.setHintingShapes([])
			onCloseRef.current()
		}
		window.addEventListener('pointermove', move)
		window.addEventListener('pointerup', up)
		window.addEventListener('pointercancel', cancel)
		return () => {
			if (raf) cancelAnimationFrame(raf)
			window.removeEventListener('pointermove', move)
			window.removeEventListener('pointerup', up)
			window.removeEventListener('pointercancel', cancel)
			editor.setHintingShapes([])
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [editor])

	useEffect(() => {
		const el = canvas.current
		if (!el) return
		const size = () => {
			const dpr = window.devicePixelRatio || 1
			el.width = Math.round(el.clientWidth * dpr)
			el.height = Math.round(el.clientHeight * dpr)
			draw()
		}
		size()
		if (start && !path.current) {
			path.current = { pointer: start.pointerId, points: [toLocal(start.clientX, start.clientY)], mode: start.mode }
			draw()
		}
		const observer = new ResizeObserver(size)
		observer.observe(el)
		const escape = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return
			event.preventDefault()
			event.stopPropagation()
			path.current = null
			onCloseRef.current()
			editor.focus()
		}
		window.addEventListener('keydown', escape, true)
		return () => { observer.disconnect(); window.removeEventListener('keydown', escape, true) }
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [editor, start])

	return <canvas ref={canvas} className="board-lasso-surface" data-passive={start ? 'true' : undefined} aria-label="Freeform selection"
		onPointerDown={event => {
			if (event.button !== 0 || path.current) return
			event.currentTarget.setPointerCapture(event.pointerId)
			const mode: LassoMode = event.altKey ? 'remove' : event.shiftKey ? 'add' : 'replace'
			path.current = { pointer: event.pointerId, points: [toLocal(event.clientX, event.clientY)], mode }
		}} />
}

/**
 * Alt+drag lasso on the canvas while the Select tool is idle. Mount once per editor; renders the
 * lasso surface only while a lasso is being drawn.
 */
export function BoardAltLasso({ editor }: { editor: Editor }) {
	const [start, setStart] = useState<LassoStart | null>(null)
	useEffect(() => {
		const onDown = (event: PointerEvent) => {
			if (event.button !== 0 || !event.altKey || event.ctrlKey || event.metaKey) return
			const target = event.target instanceof Element ? event.target : null
			if (!target?.closest('.tl-canvas') || !editor.getContainer().contains(target)) return
			if (editor.getCurrentToolId() !== 'select' || !editor.isIn('select.idle') || editor.getEditingShapeId()) return
			const point = editor.screenToPage({ x: event.clientX, y: event.clientY })
			const hit = editor.getShapeAtPoint(point, { hitInside: false, margin: 0, renderingOnly: true })
			if (hit && hit.type !== 'frame') return // Alt+drag on an item duplicates it (tldraw)
			if (hit?.type === 'frame' && editor.getSelectedShapeIds().includes(hit.id)) return
			event.preventDefault()
			event.stopPropagation()
			setStart({ pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, mode: event.shiftKey ? 'remove' : 'replace' })
		}
		window.addEventListener('pointerdown', onDown, true)
		return () => window.removeEventListener('pointerdown', onDown, true)
	}, [editor])
	if (!start) return null
	return <BoardLasso key={start.pointerId + ':' + start.clientX + ':' + start.clientY} editor={editor} start={start} onClose={() => setStart(null)} />
}
