import { useEffect, useRef, type PointerEvent } from 'react'
import type { Editor } from 'tldraw'

type Point = { x: number; y: number }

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

export function BoardLasso({ editor, onClose }: { editor: Editor; onClose: () => void }) {
	const canvas = useRef<HTMLCanvasElement>(null)
	const path = useRef<{ pointer: number; points: Point[] } | null>(null)
	const point = (event: PointerEvent<HTMLCanvasElement>) => {
		const rect = event.currentTarget.getBoundingClientRect()
		return { x: event.clientX - rect.left, y: event.clientY - rect.top }
	}
	const draw = () => {
		const el = canvas.current
		const ctx = el?.getContext('2d')
		const points = path.current?.points
		if (!el || !ctx || !points?.length) return
		ctx.clearRect(0, 0, el.width, el.height)
		ctx.beginPath()
		ctx.moveTo(points[0].x, points[0].y)
		for (const p of points.slice(1)) ctx.lineTo(p.x, p.y)
		ctx.closePath()
		ctx.fillStyle = 'rgb(120 120 120 / 18%)'
		ctx.fill()
		ctx.strokeStyle = '#111'
		ctx.setLineDash([4, 3])
		ctx.stroke()
	}
	useEffect(() => {
		const el = canvas.current
		if (!el) return
		const size = () => { el.width = el.clientWidth; el.height = el.clientHeight; draw() }
		size()
		const observer = new ResizeObserver(size)
		observer.observe(el)
		const escape = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return
			event.preventDefault()
			event.stopPropagation()
			onClose()
			editor.focus()
		}
		window.addEventListener('keydown', escape, true)
		return () => { observer.disconnect(); window.removeEventListener('keydown', escape, true) }
	}, [editor, onClose])
	return <canvas ref={canvas} className="board-lasso-surface" aria-label="Freeform selection"
		onPointerDown={event => {
			if (event.button !== 0 || path.current) return
			event.currentTarget.setPointerCapture(event.pointerId)
			path.current = { pointer: event.pointerId, points: [point(event)] }
		}}
		onPointerMove={event => {
			if (path.current?.pointer !== event.pointerId) return
			path.current.points.push(point(event))
			draw()
		}}
		onPointerUp={event => {
			if (path.current?.pointer !== event.pointerId) return
			const rect = event.currentTarget.getBoundingClientRect()
			const polygon = path.current.points.map(p => editor.screenToPage({ x: p.x + rect.left, y: p.y + rect.top }))
			const ids = editor.getSortedChildIdsForParent(editor.getFocusedGroupId()).filter(id => {
				if (editor.isShapeOrAncestorLocked(id)) return false
				const center = editor.getShapePageBounds(id)?.center
				return !!center && contains(polygon, center)
			})
			if (polygon.length > 2) editor.setSelectedShapes(event.shiftKey ? [...new Set([...editor.getSelectedShapeIds(), ...ids])] : ids)
			onClose()
			editor.focus()
		}}
		onPointerCancel={onClose} />
}
