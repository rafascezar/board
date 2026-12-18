// Board's canvas background: a FigJam-style dot grid (or lines, or nothing) drawn behind shapes,
// and the Canvas menu that picks the background colour, pattern, spacing and grid snapping.
// The pattern is separate from tldraw's grid mode, which only controls snapping here.
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { Moon, SlidersHorizontal, Sun } from 'lucide-react'
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { atom, react, useEditor, useValue } from 'tldraw'
import type { BoardMeta } from './boards'
import { Button } from './components/ui/button'
import { Keys } from './BoardKeys'
import {
	getBoardNamingConfig,
	saveNamingDefaults,
	type NameLabelMode,
} from './boardNaming'
import { getBoardMediaLabels, mediaLabelsAtom, saveDefaultMediaLabels } from './boardMediaState'

export type GridStyle = 'dots' | 'lines' | 'none'
export type BoardSettings = NonNullable<BoardMeta['settings']>

/** Read by the background pattern inside tldraw; App keeps it in step with the open board. */
export const boardGrid = atom<{ style: GridStyle; size: number }>('board grid', { style: 'dots', size: 20 })

export const DEFAULT_BACKGROUND = '#f1f1ef'
export const DEFAULT_DARK_BACKGROUND = '#0e0e0f'
const LEGACY_BACKGROUNDS = new Set(['#f8fafc', '#f9f7f2', '#f6f6f4'])

/** Each mode has its own set of backgrounds; a board remembers one colour per mode. */
const LIGHT_BACKGROUNDS = [
	{ value: DEFAULT_BACKGROUND, label: 'Paper' },
	{ value: '#ffffff', label: 'White' },
	{ value: '#f5f0e6', label: 'Warm' },
	{ value: '#edf0f4', label: 'Cool' },
] as const
const DARK_BACKGROUNDS = [
	{ value: DEFAULT_DARK_BACKGROUND, label: 'Charcoal' },
	{ value: '#1c1c1f', label: 'Graphite' },
	{ value: '#1a1714', label: 'Warm' },
	{ value: '#0e141c', label: 'Cool' },
] as const

/** The board's background colour for the current mode. Older boards stored light values that now mean "Paper". */
export function getBoardBackground(settings: BoardMeta['settings'], dark = Boolean(settings?.darkMode)) {
	if (dark) return !settings?.darkBackground || settings.darkBackground === '#0f0f10' ? DEFAULT_DARK_BACKGROUND : settings.darkBackground
	const value = settings?.background
	return !value || LEGACY_BACKGROUNDS.has(value) ? DEFAULT_BACKGROUND : value
}
export const getGridStyle = (settings: BoardMeta['settings']): GridStyle => settings?.gridStyle ?? 'dots'

/** Below this on-screen spacing, every other dot fades out (as you zoom out). */
const MIN_SPACING = 18

function placeLayer(layer: SVGPatternElement | null, rect: SVGRectElement | null, spacing: number, x: number, y: number, opacity: number, style: GridStyle) {
	if (!layer || !rect) return
	rect.setAttribute('opacity', String(opacity))
	if (opacity <= 0) return
	const mark = layer.firstElementChild as SVGElement
	if (style === 'dots') {
		// The dot sits in the tile centre, so the tile starts half a step before each grid point.
		layer.setAttribute('x', String(x - spacing / 2))
		layer.setAttribute('y', String(y - spacing / 2))
		mark.setAttribute('cx', String(spacing / 2))
		mark.setAttribute('cy', String(spacing / 2))
	} else {
		layer.setAttribute('x', String(x))
		layer.setAttribute('y', String(y))
		mark.setAttribute('d', `M0 0.5H${spacing}M0.5 0V${spacing}`)
	}
	layer.setAttribute('width', String(spacing))
	layer.setAttribute('height', String(spacing))
}

export function BoardGridPattern() {
	const editor = useEditor()
	const style = useValue('board grid style', () => boardGrid.get().style, [])
	const id = useId().replace(/[^a-zA-Z0-9]/g, '')
	const svg = useRef<SVGSVGElement>(null)

	useLayoutEffect(() => {
		if (style === 'none') return
		// Follow the camera without React re-renders.
		return react('board grid camera', () => {
			const el = svg.current
			if (!el) return
			const { x, y, z } = editor.getCamera()
			const base = boardGrid.get().size * z
			const level = base >= MIN_SPACING ? 0 : Math.ceil(Math.log2(MIN_SPACING / base))
			const coarse = base * 2 ** level
			const fine = coarse / 2
			// The finer level fades in as it opens up, so zooming never pops.
			const fineOpacity = level > 0 ? Math.min(1, Math.max(0, (fine - MIN_SPACING / 2) / (MIN_SPACING / 2))) : 0
			const ox = x * z
			const oy = y * z
			const [coarseRect, fineRect] = el.querySelectorAll('rect')
			placeLayer(el.querySelector(`#${id}c`), coarseRect, coarse, ox, oy, 1, style)
			placeLayer(el.querySelector(`#${id}f`), fineRect, fine, ox, oy, fineOpacity, style)
		})
	}, [editor, style, id])

	if (style === 'none') return null
	const mark = style === 'dots' ? <circle r="0.75" /> : <path />
	return <svg ref={svg} className={`board-grid-pattern is-${style}`} aria-hidden="true">
		<defs>
			<pattern id={`${id}c`} patternUnits="userSpaceOnUse">{mark}</pattern>
			<pattern id={`${id}f`} patternUnits="userSpaceOnUse">{mark}</pattern>
		</defs>
		<rect width="100%" height="100%" fill={`url(#${id}c)`} />
		<rect width="100%" height="100%" fill={`url(#${id}f)`} />
	</svg>
}

const PATTERNS: { value: GridStyle; label: string }[] = [
	{ value: 'dots', label: 'Dots' }, { value: 'lines', label: 'Lines' }, { value: 'none', label: 'None' },
]
const SPACINGS = [{ value: 10, label: '10' }, { value: 20, label: '20' }, { value: 40, label: '40' }]
const LABEL_MODES: { value: NameLabelMode; label: string }[] = [
	{ value: 'hover', label: 'Hover' }, { value: 'always', label: 'Always' }, { value: 'off', label: 'Off' },
]
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const SHIFT = IS_MAC ? '⇧' : 'Shift'

/** Explo_04 .seg inside the menu: each option is a menu item so arrows and Enter work. */
function Seg<T extends string | number | boolean>({ title, options, current, onPick }: {
	title: string; options: readonly { value: T; label: ReactNode; name?: string }[]; current: T; onPick: (value: T) => void
}) {
	return <div className="x4-seg" role="group" aria-label={title}>
		{options.map(option => (
			<Dropdown.Item key={String(option.value)} className={current === option.value ? 'is-on' : undefined}
				aria-label={`${title}: ${option.name ?? String(option.label)}`} aria-checked={current === option.value} role="menuitemradio"
				onSelect={event => { event.preventDefault(); if (current !== option.value) onPick(option.value) }}>
				{option.label}
			</Dropdown.Item>
		))}
	</div>
}

/** Explo_04 .switch as a menu item. */
function Switch({ title, keys, on, onToggle }: { title: string; keys?: string[]; on: boolean; onToggle: (on: boolean) => void }) {
	return <Dropdown.CheckboxItem className="x4-cp-row x4-cp-switch" checked={on} onSelect={event => event.preventDefault()} onCheckedChange={value => onToggle(value === true)}>
		<span className="x4-cp-label">{title}{keys && <Keys keys={keys} />}</span>
		<span className={`x4-switch ${on ? 'is-on' : ''}`} aria-hidden="true" />
	</Dropdown.CheckboxItem>
}

export function CanvasMenu({ settings, dark, onChange, onDark, minimap, onMinimap }: {
	settings: BoardMeta['settings']
	dark: boolean
	onChange: (patch: Partial<BoardSettings>) => void
	onDark: (dark: boolean) => void
	/** Minimap visibility, when the board shows one. */
	minimap?: boolean
	onMinimap?: (visible: boolean) => void
}) {
	const background = getBoardBackground(settings, dark)
	const backgrounds = dark ? DARK_BACKGROUNDS : LIGHT_BACKGROUNDS
	const naming = getBoardNamingConfig(settings)
	const mediaLabels = getBoardMediaLabels(settings)
	const pattern = getGridStyle(settings)
	return <Dropdown.Root modal={false}>
		<Dropdown.Trigger asChild>
			<Button variant="ghost" size="icon" type="button" className="x4-canvas-trigger" aria-label="Canvas settings" title="Canvas settings"><SlidersHorizontal size={16} /></Button>
		</Dropdown.Trigger>
		<Dropdown.Portal>
			{/* Align to the toolbar edge beyond the three trailing 32px actions and their gaps. */}
			<Dropdown.Content className="board-control-menu x4-canvas-panel" align="end" alignOffset={-107} sideOffset={12} collisionPadding={14}>
				<div className="x4-cp-row">
					<span className="x4-cp-label">Mode</span>
					<Seg title="Mode" current={dark} onPick={onDark} options={[
						{ value: false, label: <><Sun size={14} />Light</>, name: 'Light' },
						{ value: true, label: <><Moon size={14} />Dark</>, name: 'Dark' },
					]} />
				</div>
				<div className="x4-cp-bgs" role="group" aria-label="Background">
					{backgrounds.map(option => (
						<Dropdown.Item key={option.value} className={`x4-cp-bg ${background === option.value ? 'is-on' : ''}`} aria-label={`Background: ${option.label}`}
							role="menuitemradio" aria-checked={background === option.value}
							onSelect={event => { event.preventDefault(); onChange(dark ? { darkBackground: option.value } : { background: option.value }) }}>
							<i style={{ backgroundColor: option.value }} data-pattern={pattern} />{option.label}
						</Dropdown.Item>
					))}
				</div>
				<div className="x4-cp-row">
					<span className="x4-cp-label">Pattern</span>
					<Seg title="Pattern" options={PATTERNS} current={pattern} onPick={gridStyle => onChange({ gridStyle })} />
				</div>
				<div className="x4-cp-row">
					<span className="x4-cp-label">Spacing</span>
					<Seg title="Spacing" options={SPACINGS} current={settings?.gridSize ?? 20} onPick={gridSize => onChange({ gridSize })} />
				</div>
				<Switch title="Snap to grid" on={settings?.gridEnabled ?? false} onToggle={gridEnabled => onChange({ gridEnabled })} />
				<div className="x4-cp-row">
					<span className="x4-cp-label">Names<Keys keys={[SHIFT, 'N']} /></span>
					<Seg title="Names" options={LABEL_MODES} current={naming.labels} onPick={nameLabels => {
						saveNamingDefaults({ ...naming, labels: nameLabels })
						onChange({ nameLabels })
					}} />
				</div>
				<Switch title="GIF & video labels" keys={[SHIFT, 'L']} on={mediaLabels}
					onToggle={visible => { saveDefaultMediaLabels(visible); mediaLabelsAtom.set(visible); onChange({ mediaLabels: visible }) }} />
				{onMinimap && <Switch title="Minimap" keys={['M']} on={Boolean(minimap)} onToggle={onMinimap} />}
			</Dropdown.Content>
		</Dropdown.Portal>
	</Dropdown.Root>
}
