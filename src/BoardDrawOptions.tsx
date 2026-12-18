// Explo_04 drawing options: the tool options popover anchored above the dock while a drawing
// tool is active. Tools (pen, marker, highlighter, eraser) | colours | weights | Straighten lines.
import { useEffect, useState } from 'react'
import { DefaultColorStyle, DefaultSizeStyle, b64Vecs, useValue, type Editor, type TLDrawShape, type TLHighlightShape, type VecModel } from 'tldraw'
import { MakeIcon, type MakeIconName } from './boardMakeIcons'

export type DrawingToolId = 'draw' | 'marker' | 'highlight' | 'eraser'

const TOOLS: Array<[DrawingToolId, string, MakeIconName]> = [
	['draw', 'Pen', 'pen'], ['marker', 'Marker', 'marker'], ['highlight', 'Highlighter', 'highlighter'], ['eraser', 'Eraser', 'eraser'],
]
const COLOURS = [
	['black', '#111'], ['white', '#fff'], ['red', '#e5484d'], ['orange', '#f76b15'], ['yellow', '#ffc53d'], ['green', '#30a46c'], ['violet', '#8e4ec6'],
] as const
// Three weights; the highlighter's ladder sits one step heavier.
const PEN_WEIGHTS = [['s', 'Thin', 2], ['m', 'Medium', 4], ['l', 'Thick', 7]] as const
const HIGHLIGHT_WEIGHTS = [['m', 'Thin', 2], ['l', 'Medium', 4], ['xl', 'Thick', 7]] as const

const STRAIGHTEN_KEY = 'board.draw.straighten.v1'
function readStraighten() {
	try { return localStorage.getItem(STRAIGHTEN_KEY) !== '0' } catch { return true }
}

/** A finished freehand stroke that is close enough to a line becomes a clean straight line. */
function straightenStroke(editor: Editor, shape: TLDrawShape | TLHighlightShape) {
	if (shape.props.segments.length !== 1) return
	const [segment] = shape.props.segments
	if (segment.type !== 'free') return
	const points: VecModel[] = b64Vecs.decodePoints(segment.path, segment.dim)
	if (points.length < 3) return
	const a = points[0], b = points[points.length - 1]
	const length = Math.hypot(b.x - a.x, b.y - a.y)
	if (length < 24) return
	let deviation = 0
	for (const p of points) {
		deviation = Math.max(deviation, Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / length)
	}
	if (deviation > Math.max(4, length * 0.045)) return
	const segments: TLDrawShape['props']['segments'] = [
		{ type: 'straight', path: b64Vecs.encodePoints([a, b], segment.dim), dim: segment.dim },
	]
	if (shape.type === 'highlight') {
		editor.updateShape<TLHighlightShape>({ id: shape.id, type: shape.type, props: { segments } })
	} else {
		editor.updateShape<TLDrawShape>({ id: shape.id, type: shape.type, props: { segments, isClosed: false } })
	}
}

export function BoardDrawOptions({ editor, activeTool, onSelectTool }: {
	editor: Editor
	/** The highlighted tool in the popover: draw, marker, highlight or eraser. */
	activeTool: string
	onSelectTool: (id: DrawingToolId) => void
}) {
	const size = useValue('drawing size', () => editor.getStyleForNextShape(DefaultSizeStyle), [editor])
	const colour = useValue('drawing colour', () => editor.getStyleForNextShape(DefaultColorStyle), [editor])
	const [straighten, setStraighten] = useState(readStraighten)

	useEffect(() => {
		try { localStorage.setItem(STRAIGHTEN_KEY, straighten ? '1' : '0') } catch { /* private mode */ }
		if (!straighten) return
		return editor.sideEffects.registerAfterChangeHandler('shape', (prev, next) => {
			if ((next.type !== 'draw' && next.type !== 'highlight') || prev.type !== next.type) return
			const before = prev as TLDrawShape | TLHighlightShape
			const after = next as TLDrawShape | TLHighlightShape
			if (before.props.isComplete || !after.props.isComplete) return
			queueMicrotask(() => {
				const live = editor.getShape(after.id) as TLDrawShape | TLHighlightShape | undefined
				if (live) straightenStroke(editor, live)
			})
		})
	}, [editor, straighten])

	const weights = activeTool === 'highlight' ? HIGHLIGHT_WEIGHTS : PEN_WEIGHTS
	return <div className="x4m-topts" role="toolbar" aria-label="Drawing options">
		{TOOLS.map(([id, label, icon]) => <button type="button" className="x4m-ib" key={id} title={label} aria-label={`${label} tool`}
			aria-pressed={activeTool === id} onClick={() => onSelectTool(id)}><MakeIcon name={icon} size={17} /></button>)}
		<span className="x4m-vsep" aria-hidden="true" />
		<div className="x4m-colours" role="group" aria-label="Stroke colour">
			{COLOURS.map(([name, hex]) => <button key={name} type="button" className="x4m-dot" aria-label={`Stroke colour: ${name}`} title={name[0].toUpperCase() + name.slice(1)}
				aria-pressed={colour === name} style={{ background: hex }}
				onClick={() => { editor.setStyleForNextShapes(DefaultColorStyle, name); editor.focus() }} />)}
		</div>
		{activeTool !== 'eraser' && <>
			<span className="x4m-vsep" aria-hidden="true" />
			<div className="x4m-weights" role="group" aria-label="Stroke weight">
				{weights.map(([value, label, px]) => <button key={value} type="button" className="x4m-wt" aria-label={`${label} stroke`} title={label}
					aria-pressed={size === value} onClick={() => { editor.setStyleForNextShapes(DefaultSizeStyle, value); editor.focus() }}>
					<i style={{ height: px }} />
				</button>)}
			</div>
			<span className="x4m-vsep" aria-hidden="true" />
			<label className="x4m-lbl" title="Near-straight strokes snap to a clean line. Hold Shift for a straight stroke anytime.">
				Straighten lines
				<input type="checkbox" role="switch" className="x4m-switch" checked={straighten} onChange={event => { setStraighten(event.target.checked); editor.focus() }} />
			</label>
		</>}
	</div>
}
