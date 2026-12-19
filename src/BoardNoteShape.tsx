import {
	Group2d,
	NoteShapeUtil,
	Rectangle2d,
	toRichText,
	type Editor,
	type JsonValue,
	type TLNoteShape,
	type TLShapeId,
} from 'tldraw'

export type StickyColorId =
	| 'white'
	| 'grey'
	| 'coral'
	| 'peach'
	| 'yellow'
	| 'mint'
	| 'aqua'
	| 'sky'
	| 'lavender'
	| 'pink'

export type StickyColorDef = {
	id: StickyColorId
	label: string
	fill: string
	fold: string
	ink: string
	tldraw: TLNoteShape['props']['color']
}

export const STICKY_COLORS: StickyColorDef[] = [
	{ id: 'white', label: 'White', fill: '#ffffff', fold: '#e4e4e7', ink: '#18181b', tldraw: 'white' },
	{ id: 'grey', label: 'Warm Grey', fill: '#eceef1', fold: '#d4d8df', ink: '#18181b', tldraw: 'grey' },
	{ id: 'coral', label: 'Coral', fill: '#ffc7be', fold: '#f4a395', ink: '#3a1712', tldraw: 'light-red' },
	{ id: 'peach', label: 'Peach', fill: '#ffd9ad', fold: '#f4bc7a', ink: '#3b220a', tldraw: 'orange' },
	{ id: 'yellow', label: 'Butter Yellow', fill: '#ffe68c', fold: '#f0ca4e', ink: '#332908', tldraw: 'yellow' },
	{ id: 'mint', label: 'Mint', fill: '#c2f0c8', fold: '#96de9f', ink: '#103118', tldraw: 'light-green' },
	{ id: 'aqua', label: 'Aqua', fill: '#b8f3e8', fold: '#88e0d0', ink: '#0e312c', tldraw: 'green' },
	{ id: 'sky', label: 'Sky Blue', fill: '#bde0fe', fold: '#8ec4f5', ink: '#102840', tldraw: 'light-blue' },
	{ id: 'lavender', label: 'Lavender', fill: '#dcd0ff', fold: '#b9a7f4', ink: '#231742', tldraw: 'light-violet' },
	{ id: 'pink', label: 'Pink', fill: '#ffc8e4', fold: '#f29bc6', ink: '#3c122a', tldraw: 'violet' },
]

const STICKY_COLOR_KEY = 'board.sticky.lastColor'
const STICKY_AUTHOR_KEY = 'board.sticky.author'
const STICKY_AUTHOR_ON_KEY = 'board.sticky.showAuthor'

export function getStickyColorDef(shape: TLNoteShape): StickyColorDef {
	const metaColor = (shape.meta as { boardNoteColor?: string } | undefined)?.boardNoteColor
	if (metaColor) {
		const found = STICKY_COLORS.find((c) => c.id === metaColor)
		if (found) return found
	}
	const byTldraw = STICKY_COLORS.find((c) => c.tldraw === shape.props.color)
	return byTldraw ?? STICKY_COLORS[4] // Butter Yellow default
}

export function getLastStickyColor(): StickyColorId {
	try {
		const saved = localStorage.getItem(STICKY_COLOR_KEY)
		if (saved && STICKY_COLORS.some((c) => c.id === saved)) return saved as StickyColorId
	} catch { /* ignore */ }
	return 'yellow'
}

export function setLastStickyColor(id: StickyColorId) {
	try { localStorage.setItem(STICKY_COLOR_KEY, id) } catch { /* ignore */ }
}

export function getStickyAuthorName(): string {
	try {
		const saved = localStorage.getItem(STICKY_AUTHOR_KEY)
		if (saved && saved.trim()) return saved.trim()
	} catch { /* ignore */ }
	return 'Rafa Cezar'
}

export function setStickyAuthorName(name: string) {
	try { localStorage.setItem(STICKY_AUTHOR_KEY, name.trim() || 'Rafa Cezar') } catch { /* ignore */ }
}

export function getShowStickyAuthorDefault(): boolean {
	try {
		return localStorage.getItem(STICKY_AUTHOR_ON_KEY) !== 'false'
	} catch { return true }
}

export function setShowStickyAuthorDefault(show: boolean) {
	try { localStorage.setItem(STICKY_AUTHOR_ON_KEY, String(show)) } catch { /* ignore */ }
}

export function getStickyAuthor(shape: TLNoteShape): string | null {
	const meta = shape.meta as { boardNoteAuthor?: string | false } | undefined
	if (meta?.boardNoteAuthor === false) return null
	if (typeof meta?.boardNoteAuthor === 'string' && meta.boardNoteAuthor.trim()) return meta.boardNoteAuthor.trim()
	return null
}

export function isStickyWide(shape: TLNoteShape): boolean {
	return Boolean((shape.meta as { boardNoteWide?: boolean } | undefined)?.boardNoteWide)
}

let lastTiltSign = 1
/** Subtle, organic paper rotation (±1.1° to ±2.8°), alternating direction so consecutive notes feel tactile. */
export function nextStickyRotation(): number {
	lastTiltSign = -lastTiltSign
	const deg = (1.1 + Math.random() * 1.7) * lastTiltSign
	return Number(((deg * Math.PI) / 180).toFixed(4))
}

function isRichTextEmpty(richText: unknown): boolean {
	if (!richText || typeof richText !== 'object') return true
	const content = (richText as { content?: unknown[] }).content
	if (!Array.isArray(content) || content.length === 0) return true
	const walk = (node: unknown): boolean => {
		if (!node || typeof node !== 'object') return false
		const n = node as { text?: string; content?: unknown[] }
		if (typeof n.text === 'string' && n.text.trim().length > 0) return true
		if (Array.isArray(n.content)) return n.content.some(walk)
		return false
	}
	return !content.some(walk)
}

export const STICKY_BASE_SIZE = 200
export const STICKY_WIDE_WIDTH = 304

export class BoardNoteShapeUtil extends NoteShapeUtil {
	override getGeometry(shape: TLNoteShape) {
		const wide = isStickyWide(shape)
		if (!wide) return super.getGeometry(shape)
		const w = STICKY_WIDE_WIDTH * shape.props.scale
		const h = (STICKY_BASE_SIZE + shape.props.growY) * shape.props.scale
		return new Group2d({ children: [new Rectangle2d({ width: w, height: h, isFilled: true })] })
	}

	override indicator(shape: TLNoteShape) {
		const wide = isStickyWide(shape)
		if (!wide) return super.indicator(shape)
		const w = STICKY_WIDE_WIDTH * shape.props.scale
		const h = (STICKY_BASE_SIZE + shape.props.growY) * shape.props.scale
		return <rect width={w} height={h} rx={5} />
	}

	override getIndicatorPath(shape: TLNoteShape) {
		const wide = isStickyWide(shape)
		if (!wide) return super.getIndicatorPath(shape)
		const w = STICKY_WIDE_WIDTH * shape.props.scale
		const h = (STICKY_BASE_SIZE + shape.props.growY) * shape.props.scale
		const path = new Path2D()
		path.roundRect(0, 0, w, h, 5)
		return path
	}

	override component(shape: TLNoteShape) {
		const content = super.component(shape)
		const color = getStickyColorDef(shape)
		const wide = isStickyWide(shape)
		const author = getStickyAuthor(shape)
		const empty = isRichTextEmpty(shape.props.richText)
		const isEditing = this.editor.getEditingShapeId() === shape.id
		const style = {
			'--sticky-fill': color.fill,
			'--sticky-fold': color.fold,
			'--sticky-ink': color.ink,
		} as React.CSSProperties

		return (
			<div
				className={`board-sticky${wide ? ' is-wide' : ''}${author ? ' has-author' : ''}${empty && !isEditing ? ' is-empty' : ''}`}
				style={style}
			>
				{content}
				{empty && !isEditing && (
					<span className="board-sticky-placeholder" aria-hidden="true">Add text</span>
				)}
				{author && (
					<span className="board-sticky-author" aria-hidden="true">{author}</span>
				)}
				<span className="board-sticky-curl" aria-hidden="true" />
			</div>
		)
	}
}

/**
 * Registers side-effects for playful tactile Sticky Notes:
 * - Every newly dropped note gets a slight organic random rotation (±1.1° to ±2.8°),
 *   top-left alignment, last-used pastel color, and optional author stamp.
 */
export function registerBoardStickyNotes(editor: Editor): () => void {
	return editor.sideEffects.registerBeforeCreateHandler('shape', (shape) => {
		if (shape.type !== 'note') return shape
		const meta = (shape.meta ?? {}) as Record<string, unknown>
		if (meta.boardNoteInit) return shape
		const colorId = (typeof meta.boardNoteColor === 'string' ? meta.boardNoteColor : getLastStickyColor()) as StickyColorId
		const colorDef = STICKY_COLORS.find((c) => c.id === colorId) ?? STICKY_COLORS[4]
		const showAuthor = getShowStickyAuthorDefault()
		const nextRotation = shape.rotation === 0 ? nextStickyRotation() : shape.rotation
		const authorValue: JsonValue =
			typeof meta.boardNoteAuthor === 'string' || meta.boardNoteAuthor === false
				? meta.boardNoteAuthor
				: (showAuthor ? getStickyAuthorName() : false)
		return {
			...shape,
			rotation: nextRotation,
			props: {
				...shape.props,
				color: colorDef.tldraw,
				align: 'start',
				verticalAlign: 'start',
			},
			meta: {
				...shape.meta,
				boardNoteInit: true,
				boardNoteColor: colorDef.id,
				boardNoteAuthor: authorValue,
			},
		}
	})
}

/** Spawns an adjacent sticky note in one of 4 directions with a fresh subtle random rotation and enters text edit mode. */
export function spawnAdjacentSticky(
	editor: Editor,
	source: TLNoteShape,
	dir: 'right' | 'left' | 'down' | 'up',
): TLShapeId {
	const bounds = editor.getShapePageBounds(source)
	const wide = isStickyWide(source)
	const w = (wide ? STICKY_WIDE_WIDTH : STICKY_BASE_SIZE) * source.props.scale
	const h = (STICKY_BASE_SIZE + source.props.growY) * source.props.scale
	const gap = 24
	const baseX = bounds ? bounds.x : source.x
	const baseY = bounds ? bounds.y : source.y
	const x = dir === 'right' ? baseX + (bounds?.w ?? w) + gap : dir === 'left' ? baseX - w - gap : baseX
	const y = dir === 'down' ? baseY + (bounds?.h ?? h) + gap : dir === 'up' ? baseY - h - gap : baseY
	const colorDef = getStickyColorDef(source)
	const author = getStickyAuthor(source)

	editor.markHistoryStoppingPoint('Add adjacent sticky')
	const id = `shape:sticky-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}` as TLShapeId
	editor.createShape({
		id,
		type: 'note',
		x,
		y,
		rotation: nextStickyRotation(),
		parentId: source.parentId,
		props: {
			color: colorDef.tldraw,
			size: source.props.size,
			font: source.props.font,
			align: 'start',
			verticalAlign: 'start',
			scale: source.props.scale,
			richText: toRichText(''),
		},
		meta: {
			boardNoteInit: true,
			boardNoteColor: colorDef.id,
			boardNoteWide: wide,
			boardNoteAuthor: author ?? false,
		},
	})
	editor.select(id)
	editor.setEditingShape(id)
	return id
}
