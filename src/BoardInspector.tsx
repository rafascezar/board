import type { Editor, TLShape } from 'tldraw'
import type { BoardMeta } from './boards'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Grid3X3, ImagePlay, Paintbrush, SlidersHorizontal } from 'lucide-react'

const COLORS = ['black', 'grey', 'blue', 'violet', 'red', 'orange', 'green'] as const
const COLOR_HEX: Record<(typeof COLORS)[number], string> = {
	black: '#111827', grey: '#94a3b8', blue: '#2563eb', violet: '#9333ea', red: '#dc2626', orange: '#ea580c', green: '#059669',
}
const STROKE_SIZES = ['s', 'm', 'l', 'xl'] as const
const STROKE_LABELS = ['Thin', 'Regular', 'Bold', 'Extra bold'] as const

type Props = {
	editor: Editor | null
	board: BoardMeta
	onSettings: (settings: NonNullable<BoardMeta['settings']>) => void
}

const editable = (shape: TLShape) => shape.type === 'geo' || shape.type === 'text' || shape.type === 'note' || shape.type === 'draw' || shape.type === 'arrow' || shape.type === 'line'
const hasStroke = (shape: TLShape) => shape.type === 'geo' || shape.type === 'draw' || shape.type === 'arrow' || shape.type === 'line'

export function BoardInspector({ editor, board, onSettings }: Props) {
	const selected = editor?.getSelectedShapes() ?? []
	const settings = board.settings ?? { background: '#f8fafc', gridEnabled: true, gridSize: 20 }
	const selectedWithStroke = selected.filter(hasStroke)
	const selectedStrokeSize = selectedWithStroke[0] && 'size' in selectedWithStroke[0].props ? selectedWithStroke[0].props.size : 'm'
	const strokeIndex = Math.max(0, STROKE_SIZES.indexOf(selectedStrokeSize as (typeof STROKE_SIZES)[number]))

	const updateProps = (props: Record<string, unknown>) => {
		if (!editor) return
		const changes = selected.filter(editable).map((shape) => ({ id: shape.id, type: shape.type, props }))
		if (changes.length) editor.updateShapes(changes as never)
	}
	const updateStrokeSize = (index: number) => {
		if (!editor) return
		const size = STROKE_SIZES[index]
		editor.updateShapes(selectedWithStroke.map((shape) => ({ id: shape.id, type: shape.type, props: { size } })) as never)
	}

	const pauseAll = () => {
		if (!editor) return
		const allMedia = editor.getCurrentPageShapes().filter((shape) => shape.type === 'image' || shape.type === 'video')
		editor.updateShapes(allMedia.map((shape) => ({ id: shape.id, type: shape.type, props: { playing: false } })) as never)
		editor.getContainer().querySelectorAll('video').forEach((video) => video.pause())
		editor.setEditingShape(null)
	}

	return <aside className="board-inspector" aria-label="Board inspector">
		<div className="inspector-heading"><div><span className="inspector-icon"><SlidersHorizontal size={16} /></span><strong>Properties</strong></div><Badge>{selected.length ? `${selected.length} selected` : 'Canvas'}</Badge></div>
		{selected.some(editable) && <section className="inspector-section"><div className="inspector-label"><Paintbrush size={14} />Appearance</div><label>Color</label><div className="swatches">{COLORS.map((color) => <button key={color} type="button" aria-label={color} style={{ background: COLOR_HEX[color] }} onClick={() => updateProps({ color })} />)}</div><label>Fill</label><div className="segmented"><button type="button" onClick={() => updateProps({ fill: 'none' })}>None</button><button type="button" onClick={() => updateProps({ fill: 'solid' })}>Solid</button></div>{selectedWithStroke.length > 0 && <><div className="range-heading"><label htmlFor="stroke-width">Stroke width</label><span>{STROKE_LABELS[strokeIndex]}</span></div><input id="stroke-width" className="property-range" type="range" min="0" max="3" step="1" value={strokeIndex} onChange={(event) => updateStrokeSize(Number(event.target.value))} aria-valuetext={STROKE_LABELS[strokeIndex]} /><div className="range-ticks"><span>Thin</span><span>Extra bold</span></div></>}</section>}
		<section className="inspector-section"><div className="inspector-label"><ImagePlay size={14} />Media</div><Button variant="outline" className="inspector-action" type="button" onClick={pauseAll}>Pause all media</Button><p className="section-hint">GIFs and videos stay paused until you play them.</p></section>
		<section className="inspector-section"><div className="inspector-label"><Grid3X3 size={14} />Canvas</div><label>Background</label><div className="backgrounds">{['#ffffff', '#f8fafc', '#eef2ff', '#111827'].map((background) => <button key={background} type="button" aria-label={background} style={{ background }} onClick={() => onSettings({ ...settings, background })} />)}</div><label className="check-row"><input type="checkbox" checked={settings.gridEnabled} onChange={(event) => onSettings({ ...settings, gridEnabled: event.target.checked })} /><span className="toggle-track"><span /></span>Show grid</label><label>Grid spacing</label><select value={settings.gridSize} onChange={(event) => onSettings({ ...settings, gridSize: Number(event.target.value) })}><option value="10">10 px</option><option value="20">20 px</option><option value="40">40 px</option><option value="80">80 px</option></select></section>
		<div className="storage-note"><ShieldCheckIcon />Stored locally · 100 MB per file</div>
	</aside>
}

function ShieldCheckIcon() {
	return <span aria-hidden="true">✓</span>
}
