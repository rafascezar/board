import { useRef, useState } from 'react'
import {
	BaseBoxShapeUtil,
	HTMLContainer,
	T,
	toRichText,
	type Editor,
	type RecordProps,
	type TLBaseShape,
	type TLShapeId,
} from 'tldraw'
import {
	STICKY_BASE_SIZE,
	STICKY_COLORS,
	getShowStickyAuthorDefault,
	getStickyAuthorName,
	nextStickyRotation,
	type StickyColorId,
} from './BoardNoteShape'

export type BoardStickyStackShapeProps = {
	w: number
	h: number
	color: StickyColorId
}

declare module 'tldraw' {
	export interface TLGlobalShapePropsMap {
		'board-sticky-stack': BoardStickyStackShapeProps
	}
}

export type BoardStickyStackShape = TLBaseShape<'board-sticky-stack', BoardStickyStackShapeProps>

export const STICKY_STACK_W = 200
export const STICKY_STACK_H = 216

function getStackColor(colorId: string) {
	return STICKY_COLORS.find((c) => c.id === colorId) ?? STICKY_COLORS[4]
}

export function createStickyStack(editor: Editor, color: StickyColorId, point?: { x: number; y: number }): TLShapeId {
	const center = point ?? editor.getViewportPageBounds().center
	const id = `shape:stack-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}` as TLShapeId
	editor.markHistoryStoppingPoint('Drop sticky pad')
	editor.createShape({
		id,
		type: 'board-sticky-stack',
		x: center.x - STICKY_STACK_W / 2,
		y: center.y - STICKY_STACK_H / 2,
		rotation: Number((((Math.random() * 2.4 - 1.2) * Math.PI) / 180).toFixed(4)),
		props: {
			w: STICKY_STACK_W,
			h: STICKY_STACK_H,
			color,
		},
	})
	editor.setCurrentTool('select')
	editor.select(id)
	return id
}

function StickyStackView({ shape, editor }: { shape: BoardStickyStackShape; editor: Editor }) {
	const color = getStackColor(shape.props.color)
	const [peeling, setPeeling] = useState(false)
	const dragRef = useRef<{
		pointerId: number
		startX: number
		startY: number
		noteId: TLShapeId | null
		rot: number
	} | null>(null)

	const spawnPeeledNote = (clientX: number, clientY: number, rot: number): TLShapeId => {
		const pt = editor.screenToPage({ x: clientX, y: clientY })
		const id = `shape:sticky-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}` as TLShapeId
		const showAuthor = getShowStickyAuthorDefault()
		editor.markHistoryStoppingPoint('Peel sticky note')
		editor.createShape({
			id,
			type: 'note',
			x: pt.x - STICKY_BASE_SIZE / 2,
			y: pt.y - STICKY_BASE_SIZE / 2,
			rotation: rot,
			parentId: shape.parentId,
			props: {
				color: color.tldraw,
				size: 's',
				font: 'sans',
				align: 'start',
				verticalAlign: 'start',
				scale: 1,
				richText: toRichText(''),
			},
			meta: {
				boardNoteInit: true,
				boardNoteColor: color.id,
				boardNoteAuthor: showAuthor ? getStickyAuthorName() : false,
			},
		})
		return id
	}

	const onSheetPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0 || editor.getIsReadonly() || editor.isShapeOrAncestorLocked(shape)) return
		// Top 28px strip moves the pad itself via normal tldraw drag; Alt+drag also moves the pad.
		const rect = event.currentTarget.getBoundingClientRect()
		if (event.altKey || event.clientY - rect.top < 28) return
		event.stopPropagation()
		event.currentTarget.setPointerCapture(event.pointerId)
		dragRef.current = {
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			noteId: null,
			rot: nextStickyRotation(),
		}
		setPeeling(true)
	}

	const onSheetPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
		const drag = dragRef.current
		if (!drag || drag.pointerId !== event.pointerId) return
		event.stopPropagation()
		const dist = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY)
		if (!drag.noteId && dist >= 8) {
			drag.noteId = spawnPeeledNote(event.clientX, event.clientY, drag.rot)
			editor.select(drag.noteId)
		} else if (drag.noteId) {
			const pt = editor.screenToPage({ x: event.clientX, y: event.clientY })
			editor.updateShape({
				id: drag.noteId,
				type: 'note',
				x: pt.x - STICKY_BASE_SIZE / 2,
				y: pt.y - STICKY_BASE_SIZE / 2,
			})
		}
	}

	const finishPeel = (event: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
		const drag = dragRef.current
		if (!drag || drag.pointerId !== event.pointerId) return
		dragRef.current = null
		setPeeling(false)
		if (cancelled) return
		event.stopPropagation()
		if (drag.noteId) {
			editor.select(drag.noteId)
			editor.setEditingShape(drag.noteId)
		} else {
			// Single click on the sheet selects the pad (so you can change its color or delete it)
			editor.select(shape.id)
		}
	}

	const uid = `st-${shape.id.replace(/[^a-zA-Z0-9]/g, '')}`

	return (
		<HTMLContainer
			className={`board-stack-pad${peeling ? ' is-peeling' : ''}`}
			style={{
				'--stack-fill': color.fill,
				'--stack-fold': color.fold,
				'--stack-ink': color.ink,
			} as React.CSSProperties}
		>
			<div
				className="board-stack-hit"
				title="Drag to peel a sticky note · drag top edge to move pad"
				onPointerDown={onSheetPointerDown}
				onPointerMove={onSheetPointerMove}
				onPointerUp={(e) => finishPeel(e, false)}
				onPointerCancel={(e) => finishPeel(e, true)}
			>
				{/* Pure real-world Post-it pad illustration — zero modal frame */}
				<svg
					className="board-stack-svg"
					viewBox="0 0 200 216"
					width={shape.props.w}
					height={shape.props.h}
					aria-label="Sticky note pad"
				>
					<defs>
						{/* Deep soft table shadow under the stack */}
						<filter id={`${uid}-shadow`} x="-15%" y="-10%" width="130%" height="130%">
							<feDropShadow dx="0" dy="8" stdDeviation="6" floodColor="#000000" floodOpacity="0.18" />
							<feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#000000" floodOpacity="0.10" />
						</filter>
						{/* Cast shadow of the lifted/curled top sheet onto the sheet below */}
						<linearGradient id={`${uid}-under`} x1="0" y1="0" x2="0" y2="1">
							<stop offset="0%" stopColor="#000000" stopOpacity="0.34" />
							<stop offset="55%" stopColor="#000000" stopOpacity="0.16" />
							<stop offset="100%" stopColor="#000000" stopOpacity="0.02" />
						</linearGradient>
						{/* Subtle warm gradient across the top sheet */}
						<linearGradient id={`${uid}-top`} x1="0" y1="0" x2="0.85" y2="1">
							<stop offset="0%" stopColor={color.fill} />
							<stop offset="72%" stopColor={color.fill} />
							<stop offset="100%" stopColor={color.fold} stopOpacity="0.45" />
						</linearGradient>
						{/* Underside of the curled bottom-right corner */}
						<linearGradient id={`${uid}-curl`} x1="0.2" y1="0.2" x2="0.95" y2="0.95">
							<stop offset="0%" stopColor="#ffffff" stopOpacity="0.55" />
							<stop offset="35%" stopColor={color.fill} />
							<stop offset="100%" stopColor={color.fold} />
						</linearGradient>
					</defs>

					<g filter={`url(#${uid}-shadow)`}>
						{/* Thick lower paper block (stacked pages) */}
						<rect x="6" y="18" width="188" height="190" rx="2" fill={color.fold} />
						{/* Subtle horizontal paper striations along the bottom stacked edge */}
						<rect x="6" y="192" width="188" height="16" rx="1.5" fill="#000000" opacity="0.11" />
						<line x1="6" y1="196" x2="194" y2="196" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="1" />
						<line x1="6" y1="200" x2="194" y2="200" stroke="#000000" strokeOpacity="0.10" strokeWidth="1" />
						<line x1="6" y1="204" x2="194" y2="204" stroke="#ffffff" strokeOpacity="0.14" strokeWidth="1" />

						{/* Second sheet exposed beneath the lifted top sheet */}
						<rect x="6" y="10" width="188" height="182" rx="2" fill={color.fill} />
						{/* Realistic dark shadow cast by the curled top sheet onto the second sheet */}
						<path
							d="M6 168 Q104 166 194 140 L194 192 L6 192 Z"
							fill={`url(#${uid}-under)`}
						/>

						{/* Top sheet with organic lifted bottom edge & curved bottom-right peel */}
						<path
							className="board-stack-sheet"
							d="M6 6 L194 6 L194 146 Q180 128 176 122 Q132 152 84 166 Q44 176 3 177 Z"
							fill={color.fill}
						/>
						{/* Subtle specular highlight along top glue edge */}
						<line x1="7" y1="7" x2="193" y2="7" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.2" />

						{/* Curled bottom-right paper flap catching the light */}
						<path
							className="board-stack-curl"
							d="M90 164 Q138 148 176 122 Q185 135 194 146 Q152 156 90 164 Z"
							fill={`url(#${uid}-curl)`}
						/>
					</g>
				</svg>
				{/* Subtle grip indicator only on top edge hover so moving the pad is obvious */}
				<span className="board-stack-grip" aria-hidden="true" />
			</div>
		</HTMLContainer>
	)
}

export class BoardStickyStackShapeUtil extends BaseBoxShapeUtil<BoardStickyStackShape> {
	static override type = 'board-sticky-stack' as const
	static override props: RecordProps<BoardStickyStackShape> = {
		w: T.number,
		h: T.number,
		color: T.string as unknown as RecordProps<BoardStickyStackShape>['color'],
	}

	override canResize() {
		return false
	}

	override getDefaultProps(): BoardStickyStackShape['props'] {
		return {
			w: STICKY_STACK_W,
			h: STICKY_STACK_H,
			color: 'yellow',
		}
	}

	override component(shape: BoardStickyStackShape) {
		return <StickyStackView shape={shape} editor={this.editor} />
	}

	override indicator(shape: BoardStickyStackShape) {
		return <rect x={6} y={6} width={shape.props.w - 12} height={shape.props.h - 14} rx={3} />
	}

	override getIndicatorPath(shape: BoardStickyStackShape) {
		const path = new Path2D()
		path.rect(6, 6, shape.props.w - 12, shape.props.h - 14)
		return path
	}
}
