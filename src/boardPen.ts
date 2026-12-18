// Unified Pro Pen constants, palette, weights, and Hold-to-Snap geometry recognizer.
// Shared across the Canvas pen, Image annotations, and Video Review drawing.

export type PenToolId = 'draw' | 'highlight' | 'arrow' | 'eraser'
export type PenWeightId = 's' | 'm' | 'l'

export const PEN_TOOLS: ReadonlyArray<{ id: PenToolId; label: string; icon: 'pen' | 'highlighter' | 'arrow' | 'eraser'; shortcut?: string }> = [
	{ id: 'draw', label: 'Pen', icon: 'pen', shortcut: 'D' },
	{ id: 'highlight', label: 'Highlighter', icon: 'highlighter' },
	{ id: 'arrow', label: 'Arrow', icon: 'arrow', shortcut: 'A' },
	{ id: 'eraser', label: 'Eraser', icon: 'eraser' },
]

export const PEN_COLOURS = [
	{ id: 'black', label: 'Ink', hex: '#111111' },
	{ id: 'white', label: 'White', hex: '#ffffff' },
	{ id: 'red', label: 'Red', hex: '#e5484d' },
	{ id: 'orange', label: 'Orange', hex: '#f76b15' },
	{ id: 'yellow', label: 'Yellow', hex: '#ffc53d' },
	{ id: 'green', label: 'Green', hex: '#30a46c' },
	{ id: 'violet', label: 'Violet', hex: '#8e4ec6' },
] as const

export type PenColourId = (typeof PEN_COLOURS)[number]['id']

export const PEN_WEIGHTS: ReadonlyArray<{ id: PenWeightId; label: string; barPx: number; canvasSize: 's' | 'm' | 'l'; highlightSize: 'm' | 'l' | 'xl'; reviewPx: number; highlightReviewPx: number }> = [
	{ id: 's', label: 'Thin', barPx: 2, canvasSize: 's', highlightSize: 'm', reviewPx: 2.5, highlightReviewPx: 14 },
	{ id: 'm', label: 'Medium', barPx: 4, canvasSize: 'm', highlightSize: 'l', reviewPx: 4.5, highlightReviewPx: 22 },
	{ id: 'l', label: 'Thick', barPx: 7, canvasSize: 'l', highlightSize: 'xl', reviewPx: 7.5, highlightReviewPx: 32 },
]

export function colourHexFromId(id: string): string {
	return PEN_COLOURS.find((c) => c.id === id)?.hex ?? '#e5484d'
}

export type Point2D = { x: number; y: number }

export type SnappedShape =
	| { kind: 'line'; x1: number; y1: number; x2: number; y2: number }
	| { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
	| { kind: 'rect'; x: number; y: number; w: number; h: number }

/**
 * Recognizes an intentional straight line, circle/ellipse, or rectangle from a freehand stroke.
 * Designed for Hold-to-Snap (~350ms pause at stroke end) in both page space and screen pixel space.
 */
export function recognizeSnappedShape(points: readonly Point2D[]): SnappedShape | null {
	if (points.length < 3) return null
	const first = points[0]
	const last = points[points.length - 1]

	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	let pathLen = 0
	for (let i = 0; i < points.length; i++) {
		const p = points[i]
		if (p.x < minX) minX = p.x
		if (p.y < minY) minY = p.y
		if (p.x > maxX) maxX = p.x
		if (p.y > maxY) maxY = p.y
		if (i > 0) pathLen += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y)
	}

	const w = maxX - minX
	const h = maxY - minY
	const maxDim = Math.max(w, h)
	const minDim = Math.min(w, h)
	if (maxDim < 20 || pathLen < 20) return null

	// 1. Straight line check
	const chord = Math.hypot(last.x - first.x, last.y - first.y)
	if (chord >= 20 && pathLen / chord < 1.14) {
		let maxDev = 0
		for (const p of points) {
			const dev = Math.abs((last.x - first.x) * (first.y - p.y) - (first.x - p.x) * (last.y - first.y)) / chord
			if (dev > maxDev) maxDev = dev
		}
		if (maxDev <= Math.max(8, chord * 0.065)) {
			return { kind: 'line', x1: first.x, y1: first.y, x2: last.x, y2: last.y }
		}
	}

	// Closed shape checks require start/end to be reasonably close and non-degenerate bounds.
	const closeDist = Math.hypot(last.x - first.x, last.y - first.y)
	if (minDim < 18 || closeDist > Math.max(28, maxDim * 0.36)) return null

	const cx = (minX + maxX) / 2
	const cy = (minY + maxY) / 2
	const rx = w / 2
	const ry = h / 2

	// 2. Circle / Ellipse score: RMS of normalized radial distance from unit ellipse
	let ellipseErrSq = 0
	for (const p of points) {
		const nx = (p.x - cx) / Math.max(rx, 1)
		const ny = (p.y - cy) / Math.max(ry, 1)
		const d = Math.hypot(nx, ny) - 1
		ellipseErrSq += d * d
	}
	const ellipseRms = Math.sqrt(ellipseErrSq / points.length)

	// 3. Rectangle score: average distance of points to the nearest bounding-box edge + all 4 edges covered
	let rectErrSum = 0
	let hitLeft = 0
	let hitRight = 0
	let hitTop = 0
	let hitBottom = 0
	const edgeTol = Math.max(10, minDim * 0.18)
	for (const p of points) {
		const dL = Math.abs(p.x - minX)
		const dR = Math.abs(maxX - p.x)
		const dT = Math.abs(p.y - minY)
		const dB = Math.abs(maxY - p.y)
		const dMin = Math.min(dL, dR, dT, dB)
		rectErrSum += dMin
		if (dL <= edgeTol) hitLeft++
		if (dR <= edgeTol) hitRight++
		if (dT <= edgeTol) hitTop++
		if (dB <= edgeTol) hitBottom++
	}
	const rectAvg = rectErrSum / points.length / Math.max(minDim, 1)
	const allEdgesCovered = hitLeft >= 2 && hitRight >= 2 && hitTop >= 2 && hitBottom >= 2

	if (allEdgesCovered && rectAvg < 0.11 && rectAvg * 1.4 < ellipseRms) {
		return { kind: 'rect', x: minX, y: minY, w, h }
	}
	if (ellipseRms < 0.22) {
		// Snap near-circles to a true circle for crispness.
		const aspect = rx / Math.max(ry, 1)
		if (aspect >= 0.84 && aspect <= 1.19) {
			const r = (rx + ry) / 2
			return { kind: 'ellipse', cx, cy, rx: r, ry: r }
		}
		return { kind: 'ellipse', cx, cy, rx, ry }
	}
	if (allEdgesCovered && rectAvg < 0.14) {
		return { kind: 'rect', x: minX, y: minY, w, h }
	}
	return null
}

/** Sample a crisp 64-point closed ellipse polyline for native draw/highlight shapes. */
export function sampleEllipsePoints(cx: number, cy: number, rx: number, ry: number, steps = 64): Point2D[] {
	const pts: Point2D[] = []
	for (let i = 0; i <= steps; i++) {
		const a = (i / steps) * Math.PI * 2
		pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry })
	}
	return pts
}
