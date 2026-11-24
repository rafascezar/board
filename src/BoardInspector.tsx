import type { Editor, TLShape } from 'tldraw'
import type { BoardMeta } from './boards'

const COLORS = ['black', 'grey', 'blue', 'violet', 'red', 'orange', 'green'] as const
const COLOR_HEX: Record<(typeof COLORS)[number], string> = {
	black: '#111827', grey: '#94a3b8', blue: '#2563eb', violet: '#9333ea', red: '#dc2626', orange: '#ea580c', green: '#059669',
}

type Props = {
	editor: Editor | null
	board: BoardMeta
	onSettings: (settings: NonNullable<BoardMeta['settings']>) => void
}

const editable = (shape: TLShape) => shape.type === 'geo' || shape.type === 'text' || shape.type === 'note' || shape.type === 'draw' || shape.type === 'arrow'

export function BoardInspector({ editor, board, onSettings }: Props) {
	const selected = editor?.getSelectedShapes() ?? []
	const media = selected.filter((shape) => shape.type === 'image' || shape.type === 'video')
	const settings = board.settings ?? { background: '#f8fafc', gridEnabled: true, gridSize: 20 }

	const updateProps = (props: Record<string, unknown>) => {
		if (!editor) return
		const changes = selected.filter(editable).map((shape) => ({ id: shape.id, type: shape.type, props }))
		if (changes.length) editor.updateShapes(changes as never)
	}

	const toggleMedia = () => {
		if (!editor || !media.length) return
		const shouldPlay = media.some((shape) => !(shape.props as { playing?: boolean }).playing)
		editor.updateShapes(media.map((shape) => ({ id: shape.id, type: shape.type, props: { playing: shouldPlay } })) as never)
	}

	const pauseAll = () => {
		if (!editor) return
		const allMedia = editor.getCurrentPageShapes().filter((shape) => shape.type === 'image' || shape.type === 'video')
		editor.updateShapes(allMedia.map((shape) => ({ id: shape.id, type: shape.type, props: { playing: false } })) as never)
	}

	return <aside className="board-inspector" aria-label="Board inspector">
		<div className="inspector-heading"><strong>Inspector</strong><span>{selected.length ? `${selected.length} selected` : 'Canvas'}</span></div>
		{selected.some(editable) && <section className="inspector-section"><label>Color</label><div className="swatches">{COLORS.map((color) => <button key={color} type="button" aria-label={color} style={{ background: COLOR_HEX[color] }} onClick={() => updateProps({ color })} />)}</div><label>Fill</label><div className="segmented"><button type="button" onClick={() => updateProps({ fill: 'none' })}>None</button><button type="button" onClick={() => updateProps({ fill: 'solid' })}>Solid</button></div><label>Size</label><div className="segmented">{(['s', 'm', 'l', 'xl'] as const).map((size) => <button key={size} type="button" onClick={() => updateProps({ size })}>{size.toUpperCase()}</button>)}</div></section>}
		{media.length > 0 && <section className="inspector-section"><label>Selected media</label><button className="inspector-action" type="button" onClick={toggleMedia}>{media.some((shape) => (shape.props as { playing?: boolean }).playing) ? 'Pause' : 'Play'}</button></section>}
		<section className="inspector-section"><label>Media</label><button className="inspector-action" type="button" onClick={pauseAll}>Pause all GIFs & videos</button></section>
		<section className="inspector-section"><label>Background</label><div className="backgrounds">{['#ffffff', '#f8fafc', '#eef2ff', '#111827'].map((background) => <button key={background} type="button" aria-label={background} style={{ background }} onClick={() => onSettings({ ...settings, background })} />)}</div><label className="check-row"><input type="checkbox" checked={settings.gridEnabled} onChange={(event) => onSettings({ ...settings, gridEnabled: event.target.checked })} /> Grid</label><label>Grid spacing</label><select value={settings.gridSize} onChange={(event) => onSettings({ ...settings, gridSize: Number(event.target.value) })}><option value="10">10 px</option><option value="20">20 px</option><option value="40">40 px</option><option value="80">80 px</option></select></section>
		<p className="storage-note">Media limit: 100 MB per file. Stored locally in this browser.</p>
	</aside>
}
