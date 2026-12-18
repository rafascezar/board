import { useLayoutEffect, useRef, type PointerEvent } from 'react'
import type { ReviewStroke } from './boardVideoReview'

export const REVIEW_PEN = '#e5484d'

export function BoardReviewDrawing({ strokes, onDraw }: {
	strokes: ReviewStroke[]
	onDraw?: (stroke: ReviewStroke) => void
}) {
	const canvas = useRef<HTMLCanvasElement>(null)
	const active = useRef<{ id: number; points: ReviewStroke } | null>(null)
	const render = () => {
		const el = canvas.current
		const ctx = el?.getContext('2d')
		if (!el || !ctx) return
		const scale = window.devicePixelRatio
		const w = Math.max(1, Math.min(4096, Math.round(el.clientWidth * scale)))
		const h = Math.max(1, Math.min(4096, Math.round(el.clientHeight * scale)))
		if (el.width !== w || el.height !== h) { el.width = w; el.height = h }
		ctx.clearRect(0, 0, w, h)
		ctx.lineCap = 'round'
		ctx.lineJoin = 'round'
		for (const stroke of [...strokes, active.current?.points ?? []]) {
			if (!Array.isArray(stroke)) continue
			const first = stroke[0]
			if (!first || !Number.isFinite(first.x) || !Number.isFinite(first.y)) continue
			ctx.beginPath()
			ctx.moveTo(first.x * w, first.y * h)
			ctx.lineTo(first.x * w + 0.1, first.y * h)
			for (const point of stroke.slice(1)) {
				if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) ctx.lineTo(point.x * w, point.y * h)
			}
			// Review annotations are one red pen (Explo_04 sb-review): content colour, not UI colour.
			ctx.strokeStyle = REVIEW_PEN
			ctx.lineWidth = 4 * scale
			ctx.stroke()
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
	const point = (event: PointerEvent<HTMLCanvasElement>) => {
		const rect = event.currentTarget.getBoundingClientRect()
		return {
			x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
			y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
		}
	}
	return <canvas ref={canvas} className="board-review-drawing" data-drawing={!!onDraw} aria-label="Frame drawing"
		onPointerDown={event => {
			if (!onDraw || event.button !== 0 || active.current) return
			event.stopPropagation()
			event.preventDefault()
			event.currentTarget.setPointerCapture(event.pointerId)
			active.current = { id: event.pointerId, points: [point(event)] }
			render()
		}}
		onPointerMove={event => {
			if (active.current?.id !== event.pointerId) return
			event.stopPropagation()
			if (active.current.points.length < 1000) active.current.points.push(point(event))
			render()
		}}
		onPointerUp={event => {
			if (active.current?.id !== event.pointerId) return
			event.stopPropagation()
			const { points } = active.current
			active.current = null
			onDraw?.(points)
		}}
		onLostPointerCapture={() => { active.current = null; render() }} />
}
