// Lightweight shape util extensions so custom hex ink colors picked from the Pro Pen
// Color Wheel / Eyedropper / Palettes render faithfully on native tldraw draw, highlight, and arrow shapes.
import type { CSSProperties } from 'react'
import {
	ArrowShapeUtil,
	DrawShapeUtil,
	HighlightShapeUtil,
	type TLArrowShape,
	type TLDrawShape,
	type TLHighlightShape,
} from 'tldraw'
import { normalizeHex } from './boardPen'

function readCustomInk(meta: Record<string, unknown> | undefined): string | null {
	const raw = meta?.boardColor
	return typeof raw === 'string' ? normalizeHex(raw) : null
}

export class BoardDrawShapeUtil extends DrawShapeUtil {
	override component(shape: TLDrawShape) {
		const content = super.component(shape)
		const ink = readCustomInk(shape.meta as Record<string, unknown> | undefined)
		if (!ink) return content
		return (
			<div className="board-custom-ink is-draw" style={{ '--board-ink': ink } as CSSProperties}>
				{content}
			</div>
		)
	}
}

export class BoardHighlightShapeUtil extends HighlightShapeUtil {
	override component(shape: TLHighlightShape) {
		const content = super.component(shape)
		const ink = readCustomInk(shape.meta as Record<string, unknown> | undefined)
		if (!ink) return content
		return (
			<div className="board-custom-ink is-highlight" style={{ '--board-ink': ink } as CSSProperties}>
				{content}
			</div>
		)
	}
}

export class BoardArrowShapeUtil extends ArrowShapeUtil {
	override component(shape: TLArrowShape) {
		const content = super.component(shape)
		const ink = readCustomInk(shape.meta as Record<string, unknown> | undefined)
		if (!ink) return content
		return (
			<div className="board-custom-ink is-arrow" style={{ '--board-ink': ink } as CSSProperties}>
				{content}
			</div>
		)
	}
}
