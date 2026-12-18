// Unified Miro-inspired Pro Pen constants, 3-preset storage, HSB/Hex helpers,
// live SVG tool cursors, and Hold-to-Snap geometry recognizer.
// Shared across Canvas, Images, and Video Review.

export type PenToolId = 'draw' | 'highlight' | 'eraser'

export const PEN_TOOLS: ReadonlyArray<{ id: PenToolId; label: string; icon: 'pen' | 'highlighter' | 'eraser'; shortcut?: string }> = [
	{ id: 'draw', label: 'Pen', icon: 'pen', shortcut: 'D' },
	{ id: 'highlight', label: 'Highlighter', icon: 'highlighter' },
	{ id: 'eraser', label: 'Eraser', icon: 'eraser' },
]

export type PenPreset = {
	color: string
	thickness: number // 1..16
}

export const DEFAULT_PEN_PRESETS: [PenPreset, PenPreset, PenPreset] = [
	{ color: '#111111', thickness: 2 },
	{ color: '#e5484d', thickness: 6 },
	{ color: '#30a46c', thickness: 10 },
]

export const DEFAULT_HIGHLIGHT_PRESETS: [PenPreset, PenPreset, PenPreset] = [
	{ color: '#ffc53d', thickness: 6 },
	{ color: '#30a46c', thickness: 10 },
	{ color: '#e5484d', thickness: 14 },
]

/** Miro-inspired 5-column curated color grid (20 studio & review colors). */
export const PEN_DEFAULT_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
	{ hex: '#fef08a', label: 'Butter' },
	{ hex: '#ffc53d', label: 'Yellow' },
	{ hex: '#b47d1e', label: 'Ochre' },
	{ hex: '#ffffff', label: 'White' },
	{ hex: '#f3d5b5', label: 'Sand' },

	{ hex: '#f78c40', label: 'Orange' },
	{ hex: '#9a4d12', label: 'Amber' },
	{ hex: '#e5e5e5', label: 'Silver' },
	{ hex: '#f6b8b8', label: 'Blush' },
	{ hex: '#e5484d', label: 'Red' },

	{ hex: '#b91c1c', label: 'Crimson' },
	{ hex: '#a3a3a3', label: 'Grey' },
	{ hex: '#a7f3d0', label: 'Mint' },
	{ hex: '#30a46c', label: 'Green' },
	{ hex: '#166534', label: 'Forest' },

	{ hex: '#525252', label: 'Graphite' },
	{ hex: '#bfdbfe', label: 'Sky' },
	{ hex: '#3b82f6', label: 'Blue' },
	{ hex: '#8e4ec6', label: 'Violet' },
	{ hex: '#111111', label: 'Ink' },
]

const PRESETS_KEY_PREFIX = 'board.pen.presets.v2'

export type PenPresetStore = {
	active: number
	presets: [PenPreset, PenPreset, PenPreset]
}

export function loadPenPresetStore(scope: 'canvas' | 'review', tool: 'draw' | 'highlight'): PenPresetStore {
	const defaults = tool === 'highlight' ? DEFAULT_HIGHLIGHT_PRESETS : DEFAULT_PEN_PRESETS
	const defaultActive = scope === 'review' && tool === 'draw' ? 1 : 0
	try {
		const raw = localStorage.getItem(`${PRESETS_KEY_PREFIX}.${scope}.${tool}`)
		if (raw) {
			const parsed = JSON.parse(raw) as Partial<PenPresetStore>
			if (Array.isArray(parsed.presets) && parsed.presets.length === 3) {
				const presets = parsed.presets.map((p, idx) => ({
					color: normalizeHex(p?.color ?? '') ?? defaults[idx].color,
					thickness: clampThickness(typeof p?.thickness === 'number' ? p.thickness : defaults[idx].thickness),
				})) as [PenPreset, PenPreset, PenPreset]
				const active = typeof parsed.active === 'number' && parsed.active >= 0 && parsed.active <= 2 ? Math.floor(parsed.active) : defaultActive
				return { active, presets }
			}
		}
	} catch { /* ignore */ }
	return {
		active: defaultActive,
		presets: [{ ...defaults[0] }, { ...defaults[1] }, { ...defaults[2] }],
	}
}

export function savePenPresetStore(scope: 'canvas' | 'review', tool: 'draw' | 'highlight', store: PenPresetStore) {
	try {
		localStorage.setItem(`${PRESETS_KEY_PREFIX}.${scope}.${tool}`, JSON.stringify(store))
	} catch { /* ignore */ }
}

export function clampThickness(v: number): number {
	if (!Number.isFinite(v)) return 6
	return Math.max(1, Math.min(16, Math.round(v)))
}

export function thicknessToTldrawSize(thickness: number, isHighlight: boolean): 's' | 'm' | 'l' | 'xl' {
	const t = clampThickness(thickness)
	if (isHighlight) {
		if (t <= 5) return 'm'
		if (t <= 10) return 'l'
		return 'xl'
	}
	if (t <= 3) return 's'
	if (t <= 7) return 'm'
	if (t <= 12) return 'l'
	return 'xl'
}

export function thicknessToDotPx(thickness: number): number {
	const t = clampThickness(thickness)
	// Smoothly scales from 4px (thickness 1) to 18px (thickness 16) inside the 32px circular preset spot.
	return Math.round(4 + ((t - 1) / 15) * 14)
}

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

export function isLightHex(hex: string): boolean {
	const clean = normalizeHex(hex) ?? '#111111'
	const r = parseInt(clean.slice(1, 3), 16)
	const g = parseInt(clean.slice(3, 5), 16)
	const b = parseInt(clean.slice(5, 7), 16)
	return (r * 299 + g * 587 + b * 114) / 1000 > 186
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
 * Generates a crisp zero-latency OS/GPU SVG cursor matching our exact Miro-style Pen,
 * Highlighter, and Eraser icons, with a live-tinted ink dot right at the nib tip.
 */
export function buildPenCursorCss(tool: PenToolId, hex: string): string {
	const color = normalizeHex(hex) ?? '#111111'
	let svg = ''
	let hotX = 4
	let hotY = 23

	if (tool === 'draw') {
		hotX = 4
		hotY = 23
		svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">` +
			`<path d="M17.5 4.5 11.2 10.8c-1.2 1.2-2.2 3.1-3.1 5.6-.3.9-.5 1.6-.8 2.5.9-.2 1.6-.4 2.5-.8 2.5-.9 4.4-1.9 5.6-3.1l6.3-6.3" fill="#ffffff" stroke="#111111" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>` +
			`<path d="M10 14.3 13.7 18" stroke="#111111" stroke-width="1.7" stroke-linecap="round"/>` +
			`<circle cx="4.5" cy="22.8" r="3" fill="${color}" stroke="#ffffff" stroke-width="1.3"/>` +
			`</svg>`
	} else if (tool === 'highlight') {
		hotX = 5
		hotY = 22
		svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">` +
			`<path d="M17.5 5.5 23.5 11.5 16.5 18.5 10.5 12.5z" fill="#ffffff" stroke="#111111" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` +
			`<path d="M10.5 12.5 9 17 12 20 16.5 18.5z" fill="#ffffff" stroke="#111111" stroke-width="1.8" stroke-linejoin="round"/>` +
			`<path d="M9 17 4.5 21.5h6L12 20z" fill="${color}" stroke="#111111" stroke-width="1.6" stroke-linejoin="round"/>` +
			`</svg>`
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

	const closeDist = Math.hypot(last.x - first.x, last.y - first.y)
	if (minDim < 18 || closeDist > Math.max(28, maxDim * 0.36)) return null

	const cx = (minX + maxX) / 2
	const cy = (minY + maxY) / 2
	const rx = w / 2
	const ry = h / 2

	let ellipseErrSq = 0
	for (const p of points) {
		const nx = (p.x - cx) / Math.max(rx, 1)
		const ny = (p.y - cy) / Math.max(ry, 1)
		const d = Math.hypot(nx, ny) - 1
		ellipseErrSq += d * d
	}
	const ellipseRms = Math.sqrt(ellipseErrSq / points.length)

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
