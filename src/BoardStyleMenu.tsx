// Board's Style menu: one dropdown in the selection bar that replaces tldraw's style panel.
// It reads tldraw's shared styles for the selection and only shows the sections that apply.
// Every choice also becomes the style for the next shape you draw, as in tldraw.
// Frames are styled through their own props/meta (see BoardFrameShape.tsx).
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import {
	AlignCenter, AlignLeft, AlignRight, ArrowRight, ChevronDown, Circle, Cloud, Diamond, Hexagon, Square, Star, Triangle,
} from 'lucide-react'
import type { ReactNode } from 'react'
import {
	ArrowShapeArrowheadEndStyle, ArrowShapeArrowheadStartStyle, ArrowShapeKindStyle, DefaultColorStyle, DefaultDashStyle,
	DefaultFillStyle, DefaultFontStyle, DefaultHorizontalAlignStyle, DefaultSizeStyle, DefaultTextAlignStyle, GeoShapeGeoStyle,
	LineShapeSplineStyle, useValue, type Editor, type StyleProp, type TLFrameShape,
} from 'tldraw'
import { getFrameBackground, getFrameTitleSize, type FrameBackground, type FrameTitleSize } from './BoardFrameShape'

/** A muted subset of tldraw's 13 colours. Other colours (e.g. from Miro) still show when selected. */
const PALETTE = ['black', 'grey', 'white', 'red', 'orange', 'yellow', 'green', 'blue', 'violet'] as const
const COLOR_NAMES: Record<string, string> = {
	black: 'Black', grey: 'Grey', white: 'White', red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green',
	blue: 'Blue', violet: 'Violet', 'light-violet': 'Light violet', 'light-blue': 'Light blue', 'light-green': 'Light green',
	'light-red': 'Light red',
}

type Option<T> = { value: T; label: string; icon?: ReactNode; text?: string }

const FILLS: Option<string>[] = [
	{ value: 'none', label: 'No fill', text: 'None' }, { value: 'semi', label: 'Tint', text: 'Tint' },
	{ value: 'solid', label: 'Solid', text: 'Solid' }, { value: 'pattern', label: 'Hatched', text: 'Hatch' },
]
const DASHES: Option<string>[] = [
	{ value: 'solid', label: 'Solid', text: 'Solid' }, { value: 'dashed', label: 'Dashed', text: 'Dashed' },
	{ value: 'dotted', label: 'Dotted', text: 'Dotted' }, { value: 'draw', label: 'Hand-drawn', text: 'Hand' },
]
const SIZES: Option<string>[] = ['s', 'm', 'l', 'xl'].map(value => ({ value, label: `Size ${value.toUpperCase()}`, text: value.toUpperCase() }))
const GEOS: Option<string>[] = [
	{ value: 'rectangle', label: 'Rectangle', icon: <Square size={15} /> },
	{ value: 'ellipse', label: 'Ellipse', icon: <Circle size={15} /> },
	{ value: 'triangle', label: 'Triangle', icon: <Triangle size={15} /> },
	{ value: 'diamond', label: 'Diamond', icon: <Diamond size={15} /> },
	{ value: 'hexagon', label: 'Hexagon', icon: <Hexagon size={15} /> },
	{ value: 'star', label: 'Star', icon: <Star size={15} /> },
	{ value: 'cloud', label: 'Cloud', icon: <Cloud size={15} /> },
	{ value: 'arrow-right', label: 'Arrow', icon: <ArrowRight size={15} /> },
]
const FONTS: Option<string>[] = [
	{ value: 'sans', label: 'Sans (DM Sans)', text: 'Sans' }, { value: 'serif', label: 'Serif', text: 'Serif' },
	{ value: 'mono', label: 'Mono', text: 'Mono' }, { value: 'draw', label: 'Hand-drawn', text: 'Hand' },
]
const ALIGNS: Option<string>[] = [
	{ value: 'start', label: 'Align left', icon: <AlignLeft size={15} /> },
	{ value: 'middle', label: 'Align centre', icon: <AlignCenter size={15} /> },
	{ value: 'end', label: 'Align right', icon: <AlignRight size={15} /> },
]
const ARROW_KINDS: Option<string>[] = [{ value: 'arc', label: 'Arc', text: 'Arc' }, { value: 'elbow', label: 'Elbow', text: 'Elbow' }]
const HEADS: Option<string>[] = [
	{ value: 'none', label: 'No arrowhead', text: 'None' }, { value: 'arrow', label: 'Arrow', text: 'Arrow' },
	{ value: 'triangle', label: 'Triangle', text: 'Tri' }, { value: 'dot', label: 'Dot', text: 'Dot' }, { value: 'bar', label: 'Bar', text: 'Bar' },
]
const SPLINES: Option<string>[] = [{ value: 'line', label: 'Straight', text: 'Straight' }, { value: 'cubic', label: 'Smooth', text: 'Smooth' }]
const OPACITIES: Option<number>[] = [1, 0.75, 0.5, 0.25, 0.1].map(value => ({ value, label: `Opacity ${value * 100}%`, text: `${value * 100}` }))
const FRAME_BACKGROUNDS: Option<FrameBackground>[] = [
	{ value: 'white', label: 'White background', text: 'White' }, { value: 'none', label: 'No background', text: 'None' },
	{ value: 'tint', label: 'Tinted background', text: 'Tint' },
]
const FRAME_TITLES: Option<FrameTitleSize>[] = [
	{ value: 'label', label: 'Small title', text: 'Label' }, { value: 'heading', label: 'Large title', text: 'Heading' },
]

/** The shared value of a style across the selection: a value, 'mixed', or undefined when no shape has it. */
type Shared = string | 'mixed' | undefined

function readShared(editor: Editor, style: StyleProp<unknown>): Shared {
	const shared = editor.getSharedStyles().get(style)
	if (!shared) return undefined
	return shared.type === 'mixed' ? 'mixed' : String(shared.value)
}

/** Apply a style to the selection and to the next shapes, as one undoable step. */
function applyStyle<T>(editor: Editor, style: StyleProp<T>, value: T) {
	editor.markHistoryStoppingPoint('Style')
	editor.run(() => {
		editor.setStyleForSelectedShapes(style, value)
		editor.setStyleForNextShapes(style, value)
	})
}

function selectedFrames(editor: Editor) {
	return editor.getSelectedShapes().filter((s): s is TLFrameShape => s.type === 'frame')
}

function updateFrames(editor: Editor, label: string, patch: (frame: TLFrameShape) => Partial<TLFrameShape>) {
	const frames = selectedFrames(editor)
	if (!frames.length) return
	editor.markHistoryStoppingPoint(label)
	editor.updateShapes(frames.map(frame => ({ id: frame.id, type: 'frame' as const, ...patch(frame) })))
}

function Row<T extends string | number>({ title, options, current, onPick, className = '' }: {
	title: string; options: Option<T>[]; current: T | 'mixed' | undefined; onPick: (value: T) => void; className?: string
}) {
	return <div className="board-style-row" role="group" aria-label={title}>
		<span className="board-style-row-title">{title}</span>
		<div className={`board-style-options ${className}`}>
			{options.map(option => (
				<Dropdown.Item key={String(option.value)} className="board-style-option" aria-label={option.label} title={option.label}
					data-active={current === option.value || String(current) === String(option.value)}
					onSelect={event => { event.preventDefault(); onPick(option.value) }}>
					{option.icon ?? option.text}
				</Dropdown.Item>
			))}
		</div>
	</div>
}

export function StyleMenu({ editor, compact = false }: { editor: Editor; compact?: boolean }) {
	const state = useValue('Board style state', () => {
		const frames = selectedFrames(editor)
		const frameColors = new Set(frames.map(frame => frame.props.color))
		const shapeColor = readShared(editor, DefaultColorStyle)
		// Colour is shared across styled shapes and frames (a frame's colour is its tint).
		const colors = new Set([...frameColors, ...(shapeColor && shapeColor !== 'mixed' ? [shapeColor] : [])])
		const hasColor = shapeColor !== undefined || frames.length > 0
		const opacity = editor.getSharedOpacity()
		const backgrounds = new Set(frames.map(getFrameBackground))
		const titles = new Set(frames.map(getFrameTitleSize))
		const textAlign = readShared(editor, DefaultTextAlignStyle)
		const labelAlign = readShared(editor, DefaultHorizontalAlignStyle)
		const align = textAlign && labelAlign ? (textAlign === labelAlign ? textAlign : 'mixed') : textAlign ?? labelAlign
		return {
			color: !hasColor ? undefined : shapeColor === 'mixed' || colors.size > 1 ? 'mixed' : [...colors][0],
			fill: readShared(editor, DefaultFillStyle),
			dash: readShared(editor, DefaultDashStyle),
			size: readShared(editor, DefaultSizeStyle),
			geo: readShared(editor, GeoShapeGeoStyle),
			font: readShared(editor, DefaultFontStyle),
			align: align?.replace('-legacy', ''),
			hasTextAlign: textAlign !== undefined,
			hasLabelAlign: labelAlign !== undefined,
			arrowKind: readShared(editor, ArrowShapeKindStyle),
			headStart: readShared(editor, ArrowShapeArrowheadStartStyle),
			headEnd: readShared(editor, ArrowShapeArrowheadEndStyle),
			spline: readShared(editor, LineShapeSplineStyle),
			opacity: opacity.type === 'mixed' ? 'mixed' as const : opacity.value,
			frames: frames.length,
			background: backgrounds.size === 1 ? [...backgrounds][0] : backgrounds.size ? 'mixed' as const : undefined,
			title: titles.size === 1 ? [...titles][0] : titles.size ? 'mixed' as const : undefined,
		}
	}, [editor])
	const readOnly = useValue('Board read only', () => editor.getIsReadonly(), [editor])
	const swatches = useValue('Board style swatches', () => {
		const colors = editor.getCurrentTheme().colors[editor.getColorMode()] as Record<string, { solid?: string }>
		return Object.fromEntries(Object.keys(COLOR_NAMES).map(name => [name, colors[name]?.solid ?? '#888']))
	}, [editor])
	if (readOnly) return null

	const pickColor = (color: string) => {
		editor.markHistoryStoppingPoint('Colour')
		editor.run(() => {
			if (state.color !== undefined && readShared(editor, DefaultColorStyle) !== undefined) {
				editor.setStyleForSelectedShapes(DefaultColorStyle, color as never)
			}
			editor.setStyleForNextShapes(DefaultColorStyle, color as never)
			// Picking a colour for a frame tints it (unless its background is deliberately none).
			const frames = selectedFrames(editor)
			if (frames.length) editor.updateShapes(frames.map(frame => ({
				id: frame.id, type: 'frame' as const, props: { color: color as TLFrameShape['props']['color'] },
				meta: { ...frame.meta, boardFrameFill: getFrameBackground(frame) === 'none' ? 'none' : 'tint' },
			})))
		})
	}
	const colorOptions = [...PALETTE, ...(state.color && state.color !== 'mixed' && !PALETTE.includes(state.color as never) ? [state.color] : [])]

	return <Dropdown.Root modal={false}>
		<Dropdown.Trigger className={compact ? undefined : 'board-arrange'} aria-label="Style" title={compact ? 'Arrow colour and style' : undefined}>
			{compact && state.color ? <span className="x4-arrow-color" style={{ background: swatches[state.color] }} /> : <>Style <ChevronDown size={14} /></>}
		</Dropdown.Trigger>
		<Dropdown.Portal>
			<Dropdown.Content className="board-control-menu board-style-menu" align="center" sideOffset={10} collisionPadding={10}
				onCloseAutoFocus={event => { event.preventDefault(); editor.focus() }}>
				{state.color !== undefined && <div className="board-style-row" role="group" aria-label="Colour">
					<span className="board-style-row-title">Colour</span>
					<div className="board-style-swatches">
						{colorOptions.map(color => (
							<Dropdown.Item key={color} className="board-style-swatch" aria-label={COLOR_NAMES[color] ?? color} title={COLOR_NAMES[color] ?? color}
								data-active={state.color === color} data-color={color}
								onSelect={event => { event.preventDefault(); pickColor(color) }}>
								<span style={{ background: swatches[color] }} />
							</Dropdown.Item>
						))}
					</div>
				</div>}
				{state.fill !== undefined && <Row title="Fill" options={FILLS} current={state.fill} onPick={v => applyStyle(editor, DefaultFillStyle, v as never)} />}
				{state.dash !== undefined && <Row title="Outline" options={DASHES} current={state.dash} onPick={v => applyStyle(editor, DefaultDashStyle, v as never)} />}
				{state.size !== undefined && <Row title="Size" options={SIZES} current={state.size} onPick={v => applyStyle(editor, DefaultSizeStyle, v as never)} />}
				{state.geo !== undefined && <Row title="Shape" options={GEOS} current={state.geo} className="is-icons" onPick={v => applyStyle(editor, GeoShapeGeoStyle, v as never)} />}
				{state.font !== undefined && <Row title="Typeface" options={FONTS} current={state.font} className="is-fonts" onPick={v => applyStyle(editor, DefaultFontStyle, v as never)} />}
				{state.align !== undefined && <Row title="Align" options={ALIGNS} current={state.align} className="is-icons" onPick={v => {
					editor.markHistoryStoppingPoint('Align text')
					editor.run(() => {
						if (state.hasTextAlign) { editor.setStyleForSelectedShapes(DefaultTextAlignStyle, v as never); editor.setStyleForNextShapes(DefaultTextAlignStyle, v as never) }
						if (state.hasLabelAlign) { editor.setStyleForSelectedShapes(DefaultHorizontalAlignStyle, v as never); editor.setStyleForNextShapes(DefaultHorizontalAlignStyle, v as never) }
					})
				}} />}
				{state.arrowKind !== undefined && <Row title="Route" options={ARROW_KINDS} current={state.arrowKind} onPick={v => applyStyle(editor, ArrowShapeKindStyle, v as never)} />}
				{state.headStart !== undefined && <Row title="Start" options={HEADS} current={state.headStart} onPick={v => applyStyle(editor, ArrowShapeArrowheadStartStyle, v as never)} />}
				{state.headEnd !== undefined && <Row title="End" options={HEADS} current={state.headEnd} onPick={v => applyStyle(editor, ArrowShapeArrowheadEndStyle, v as never)} />}
				{state.spline !== undefined && <Row title="Line" options={SPLINES} current={state.spline} onPick={v => applyStyle(editor, LineShapeSplineStyle, v as never)} />}
				{state.frames > 0 && <>
					<Row title="Background" options={FRAME_BACKGROUNDS} current={state.background} onPick={v =>
						updateFrames(editor, 'Frame background', frame => ({ meta: { ...frame.meta, boardFrameFill: v } }))} />
					<Row title="Title" options={FRAME_TITLES} current={state.title} onPick={v =>
						updateFrames(editor, 'Frame title', frame => ({ meta: { ...frame.meta, boardFrameTitle: v } }))} />
				</>}
				<Row title="Opacity" options={OPACITIES} current={state.opacity} onPick={v => {
					editor.markHistoryStoppingPoint('Opacity')
					editor.run(() => { editor.setOpacityForSelectedShapes(v); editor.setOpacityForNextShapes(v) })
				}} />
			</Dropdown.Content>
		</Dropdown.Portal>
	</Dropdown.Root>
}
