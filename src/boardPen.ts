// Unified Pro Pen constants, curated palettes, HSB/Hex helpers, live SVG tool cursors,
// and Hold-to-Snap geometry recognizer. Shared across Canvas, Images, and Video Review.

export type PenToolId = 'draw' | 'highlight' | 'arrow' | 'eraser'
export type PenWeightId = 's' | 'm' | 'l'

export const PEN_TOOLS: ReadonlyArray<{ id: PenToolId; label: string; icon: 'pen' | 'highlighter' | 'arrow' | 'eraser'; shortcut?: string }> = [
	{ id: 'draw', label: 'Pen', icon: 'pen', shortcut: 'D' },
	{ id: 'highlight', label: 'Highlighter', icon: 'highlighter' },
	{ id: 'arrow', label: 'Arrow', icon: 'arrow', shortcut: 'A' },
	{ id: 'eraser', label: 'Eraser', icon: 'eraser' },
]

export type PenSwatch = {
	id: string
	label: string
	hex: string
	tldrawColor?: 'black' | 'white' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'violet'
}

export type PenPaletteId = 'studio' | 'pastel' | 'neon'

export const PEN_PALETTES: ReadonlyArray<{ id: PenPaletteId; name: string; swatches: readonly PenSwatch[] }> = [
	{
		id: 'studio',
		name: 'Studio',
		swatches: [
			{ id: 'black', label: 'Ink', hex: '#111111', tldrawColor: 'black' },
			{ id: 'red', label: 'Red', hex: '#e5484d', tldrawColor: 'red' },
			{ id: 'orange', label: 'Orange', hex: '#f76b15', tldrawColor: 'orange' },
			{ id: 'yellow', label: 'Yellow', hex: '#ffc53d', tldrawColor: 'yellow' },
			{ id: 'green', label: 'Green', hex: '#30a46c', tldrawColor: 'green' },
			{ id: 'blue', label: 'Blue', hex: '#3b82f6', tldrawColor: 'blue' },
			{ id: 'violet', label: 'Violet', hex: '#8e4ec6', tldrawColor: 'violet' },
			{ id: 'white', label: 'White', hex: '#ffffff', tldrawColor: 'white' },
		],
	},
	{
		id: 'pastel',
		name: 'Pastel',
		swatches: [
			{ id: 'charcoal', label: 'Charcoal', hex: '#334155' },
			{ id: 'rose', label: 'Rose', hex: '#fb7185' },
			{ id: 'peach', label: 'Peach', hex: '#fdba74' },
			{ id: 'butter', label: 'Butter', hex: '#fde047' },
			{ id: 'mint', label: 'Mint', hex: '#6ee7b7' },
			{ id: 'sky', label: 'Sky', hex: '#7dd3fc' },
			{ id: 'lavender', label: 'Lavender', hex: '#c4b5fd' },
			{ id: 'cream', label: 'Cream', hex: '#fef9c3' },
		],
	},
	{
		id: 'neon',
		name: 'Review Neon',
		swatches: [
			{ id: 'white-n', label: 'White', hex: '#ffffff', tldrawColor: 'white' },
			{ id: 'signal', label: 'Signal Red', hex: '#ff3b5c' },
			{ id: 'tangerine', label: 'Tangerine', hex: '#ff7a00' },
			{ id: 'cyber', label: 'Cyber Yellow', hex: '#ffe600' },
			{ id: 'acid', label: 'Acid Green', hex: '#00e676' },
			{ id: 'cyan', label: 'Electric Cyan', hex: '#00d4ff' },
			{ id: 'magenta', label: 'Magenta', hex: '#ff2e93' },
			{ id: 'black-n', label: 'Black', hex: '#111111', tldrawColor: 'black' },
		],
	},
]

export const PEN_COLOURS = PEN_PALETTES[0].swatches

export const PEN_WEIGHTS: ReadonlyArray<{ id: PenWeightId; label: string; strokePx: number; canvasSize: 's' | 'm' | 'l'; highlightSize: 'm' | 'l' | 'xl'; reviewPx: number; highlightReviewPx: number }> = [
	{ id: 's', label: 'Thin', strokePx: 1.6, canvasSize: 's', highlightSize: 'm', reviewPx: 2.5, highlightReviewPx: 14 },
	{ id: 'm', label: 'Medium', strokePx: 2.9, canvasSize: 'm', highlightSize: 'l', reviewPx: 4.5, highlightReviewPx: 22 },
	{ id: 'l', label: 'Thick', strokePx: 4.6, canvasSize: 'l', highlightSize: 'xl', reviewPx: 7.5, highlightReviewPx: 32 },
]

export function normalizeHex(input: string): string | null {
	const raw = input.trim().replace(/^#/, '')
	if (/^[0-9a-f]{3}$/i.test(raw)) {
		return `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`.toLowerCase()
	}
	if (/^[0-9a-f]{6}$/i.test(raw)) {
		return `#${raw}`.toLowerCase()
	}
	return null
}

export function colourHexFromId(idOrHex: string): string {
	const direct = normalizeHex(idOrHex)
	if (direct) return direct
	for (const pal of PEN_PALETTES) {
		const hit = pal.swatches.find((s) => s.id === idOrHex)
		if (hit) return hit.hex
	}
	return '#e5484d'
}

export function hexToHsv(hex: string): { h: number; s: number; v: number } {
	const clean = normalizeHex(hex) ?? '#e5484d'
	const r = parseInt(clean.slice(1, 3), 16) / 255
	const g = parseInt(clean.slice(3, 5), 16) / 255
	const b = parseInt(clean.slice(5, 7), 16) / 255
	const max = Math.max(r, g, b)
	const min = Math.min(r, g, b)
	const d = max - min
	let h = 0
	if (d > 1e-6) {
		if (max === r) h = (((g - b) / d) % 6) * 60
		else if (max === g) h = ((b - r) / d + 2) * 60
		else h = ((r - g) / d + 4) * 60
		if (h < 0) h += 360
	}
	const s = max === 0 ? 0 : d / max
	return { h, s, v: max }
}

export function hsvToHex(h: number, s: number, v: number): string {
	const hh = ((h % 360) + 360) % 360
	const ss = Math.max(0, Math.min(1, s))
	const vv = Math.max(0, Math.min(1, v))
	const c = vv * ss
	const x = c * (1 - Math.abs(((hh / 60) % 2) - 1))
	const m = vv - c
	let r = 0, g = 0, b = 0
	if (hh < 60) { r = c; g = x }
	else if (hh < 120) { r = x; g = c }
	else if (hh < 180) { g = c; b = x }
	else if (hh < 240) { g = x; b = c }
	else if (hh < 300) { r = x; b = c }
	else { r = c; b = x }
	const toHex = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, '0')
	return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

/**
 * Generates a crisp zero-latency OS/GPU SVG cursor showing the active tool icon + ink color dot
 * right at the pointer tip, readable over both light and dark media.
 */
export function buildPenCursorCss(tool: PenToolId, hex: string): string {
	const color = normalizeHex(hex) ?? '#111111'
	let svg = ''
	let hotX = 3
	let hotY = 25

	if (tool === 'draw') {
		hotX = 3
		hotY = 25
		svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">` +
			`<path d="M18.5 4.2a2.4 2.4 0 0 1 3.4 3.4L9.2 20.3l-5.2 1.4 1.4-5.2z" fill="#ffffff" stroke="#111111" stroke-width="1.8" stroke-linejoin="round"/>` +
			`<circle cx="3.5" cy="24.5" r="3" fill="${color}" stroke="#ffffff" stroke-width="1.2"/>` +
			`</svg>`
	} else if (tool === 'highlight') {
		hotX = 4
		hotY = 24
		svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">` +
			`<path d="M15.5 4.5 23 12 12.5 22.5 5 15z" fill="#ffffff" stroke="#111111" stroke-width="1.8" stroke-linejoin="round"/>` +
			`<path d="M5 15 12.5 22.5 8 24.5 3.5 20z" fill="${color}" stroke="#111111" stroke-width="1.4" stroke-linejoin="round"/>` +
			`</svg>`
	} else if (tool === 'arrow') {
		hotX = 4
		hotY = 4
		svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">` +
			`<path d="M4 1v6M1 4h6" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round"/>` +
			`<path d="M4 1v6M1 4h6" stroke="#111111" stroke-width="1.5" stroke-linecap="round"/>` +
			`<g transform="translate(8,8)">` +
			`<path d="M2 14 14 2M7 2h7v7" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>` +
			`<path d="M2 14 14 2M7 2h7v7" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` +
			`</g></svg>`
	} else {
		hotX = 6
		hotY = 22
		svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">` +
			`<path d="M7.5 23.5 3.8 19.8a1.4 1.4 0 0 1 0-2L14.2 7.4a1.4 1.4 0 0 1 2 0l6.4 6.4a1.4 1.4 0 0 1 0 2L14.5 23.5z" fill="#ffffff" stroke="#111111" stroke-width="1.7" stroke-linejoin="round"/>` +
			`<path d="M7.5 23.5 3.8 19.8a1.4 1.4 0 0 1 0-2l4.4-4.4 8.4 8.4-2.1 1.7z" fill="#fda4af" stroke="#111111" stroke-width="1.5" stroke-linejoin="round"/>` +
			`</svg>`
	}
	return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hotX} ${hotY}, crosshair`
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
