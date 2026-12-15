// Interactive floating Minimap (Phase 4): shows all shapes on the current page,
// live viewport frame, click/drag to pan, and quick zoom-to-fit.
import { useRef } from 'react'
import { useValue, type Editor } from 'tldraw'
import { Maximize, X } from 'lucide-react'

const MAP_W = 204
const MAP_H = 136
const PAD = 10

export function BoardMinimap({ editor, onClose }: { editor: Editor; onClose: () => void }) {
	const svgRef = useRef<SVGSVGElement>(null)
	const draggingRef = useRef(false)

	const snapshot = useValue('board minimap', () => {
		const shapes = editor.getCurrentPageShapes()
		const vp = editor.getViewportPageBounds()
		let minX = vp.minX, minY = vp.minY, maxX = vp.maxX, maxY = vp.maxY
		const rects: Array<{ id: string; x: number; y: number; w: number; h: number; kind: string; selected: boolean }> = []
		const selectedSet = new Set(editor.getSelectedShapeIds())
		for (const shape of shapes) {
			const b = editor.getShapePageBounds(shape)
			if (!b) continue
			minX = Math.min(minX, b.minX)
			minY = Math.min(minY, b.minY)
			maxX = Math.max(maxX, b.maxX)
			maxY = Math.max(maxY, b.maxY)
			rects.push({ id: shape.id, x: b.x, y: b.y, w: b.w, h: b.h, kind: shape.type, selected: selectedSet.has(shape.id) })
		}
		const spanW = Math.max(maxX - minX, 1)
		const spanH = Math.max(maxY - minY, 1)
		const scale = Math.min((MAP_W - PAD * 2) / spanW, (MAP_H - PAD * 2) / spanH)
		const offsetX = PAD + (MAP_W - PAD * 2 - spanW * scale) / 2
		const offsetY = PAD + (MAP_H - PAD * 2 - spanH * scale) / 2
		return { minX, minY, scale, offsetX, offsetY, vp, rects }
	}, [editor])

	const panToClientPoint = (clientX: number, clientY: number) => {
		const svg = svgRef.current
		if (!svg) return
		const box = svg.getBoundingClientRect()
		const mx = clientX - box.left
		const my = clientY - box.top
		const pageX = snapshot.minX + (mx - snapshot.offsetX) / snapshot.scale
		const pageY = snapshot.minY + (my - snapshot.offsetY) / snapshot.scale
		editor.centerOnPoint({ x: pageX, y: pageY })
	}

	const toMapX = (x: number) => snapshot.offsetX + (x - snapshot.minX) * snapshot.scale
	const toMapY = (y: number) => snapshot.offsetY + (y - snapshot.minY) * snapshot.scale

	return (
		<aside className="board-minimap" aria-label="Canvas minimap">
			<div className="board-minimap-header">
				<span>Minimap · {snapshot.rects.length}</span>
				<div>
					<button type="button" title="Zoom to fit" aria-label="Zoom to fit" onClick={() => editor.zoomToFit({ animation: { duration: 240 } })}>
						<Maximize size={12} />
					</button>
					<button type="button" title="Hide minimap" aria-label="Hide minimap" onClick={onClose}>
						<X size={12} />
					</button>
				</div>
			</div>
			<svg
				ref={svgRef}
				width={MAP_W}
				height={MAP_H}
				className="board-minimap-svg"
				onPointerDown={(e) => {
					e.stopPropagation()
					draggingRef.current = true
					;(e.currentTarget as Element).setPointerCapture(e.pointerId)
					panToClientPoint(e.clientX, e.clientY)
				}}
				onPointerMove={(e) => {
					if (!draggingRef.current) return
					panToClientPoint(e.clientX, e.clientY)
				}}
				onPointerUp={() => { draggingRef.current = false }}
			>
				{snapshot.rects.map((r) => (
					<rect
						key={r.id}
						x={toMapX(r.x)}
						y={toMapY(r.y)}
						width={Math.max(2, r.w * snapshot.scale)}
						height={Math.max(2, r.h * snapshot.scale)}
						rx={1}
						className={`minimap-shape kind-${r.kind} ${r.selected ? 'is-selected' : ''}`}
					/>
				))}
				<rect
					x={toMapX(snapshot.vp.x)}
					y={toMapY(snapshot.vp.y)}
					width={Math.max(8, snapshot.vp.w * snapshot.scale)}
					height={Math.max(6, snapshot.vp.h * snapshot.scale)}
					rx={2}
					className="minimap-viewport"
				/>
			</svg>
		</aside>
	)
}
