// Board's canvas background: a FigJam-style dot grid (or lines, or nothing) drawn behind shapes,
// and the Canvas menu that picks the background colour, pattern, spacing and grid snapping.
// The pattern is separate from tldraw's grid mode, which only controls snapping here.
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { Grid3x3, Moon, Sun } from 'lucide-react'
import { useId, useLayoutEffect, useRef } from 'react'
import { atom, react, useEditor, useValue } from 'tldraw'
import type { BoardMeta } from './boards'
import { Button } from './components/ui/button'
import {
	getBoardNamingConfig,
	saveNamingDefaults,
	type NameLabelMode,
	type NameSuffixFormat,
	type NameSuffixSeparator,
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
const SPACINGS = [{ value: 10, label: 'Small' }, { value: 20, label: 'Medium' }, { value: 40, label: 'Large' }]
const LABEL_MODES: { value: NameLabelMode; label: string }[] = [
	{ value: 'hover', label: 'Hover' }, { value: 'always', label: 'Always' }, { value: 'off', label: 'Off' },
]
const SUFFIX_SEPARATORS: { value: NameSuffixSeparator; label: string }[] = [
	{ value: '_', label: '_' }, { value: '-', label: '-' }, { value: ' ', label: 'Space' },
]
const SUFFIX_FORMATS: { value: NameSuffixFormat; label: string }[] = [
	{ value: '01', label: '01' }, { value: '001', label: '001' }, { value: '1', label: '1' }, { value: 'A', label: 'A' },
]

function Row<T extends string | number | boolean>({ title, options, current, onPick }: {
	title: string; options: readonly { value: T; label: string }[]; current: T; onPick: (value: T) => void
}) {
	return <div className="board-style-row" role="group" aria-label={title}>
		<span className="board-style-row-title">{title}</span>
		<div className="board-style-options">
			{options.map(option => (
				<Dropdown.Item key={String(option.value)} className="board-style-option" aria-label={`${title}: ${option.label}`}
					data-active={current === option.value} onSelect={event => { event.preventDefault(); onPick(option.value) }}>
					{option.label}
				</Dropdown.Item>
			))}
		</div>
	</div>
}

export function CanvasMenu({ settings, dark, onChange, onDark }: {
	settings: BoardMeta['settings']
	dark: boolean
	onChange: (patch: Partial<BoardSettings>) => void
	onDark: (dark: boolean) => void
}) {
	const background = getBoardBackground(settings, dark)
	const backgrounds = dark ? DARK_BACKGROUNDS : LIGHT_BACKGROUNDS
	const naming = getBoardNamingConfig(settings)
	const mediaLabels = getBoardMediaLabels(settings)
	const updateNaming = (patch: Partial<BoardSettings>) => {
		saveNamingDefaults({
			labels: patch.nameLabels ?? naming.labels,
			separator: patch.nameSuffixSeparator ?? naming.separator,
			format: patch.nameSuffixFormat ?? naming.format,
			start: patch.nameSuffixStart ?? naming.start,
		})
		onChange(patch)
	}
	return <Dropdown.Root modal={false}>
		<Dropdown.Trigger asChild>
			<Button variant="ghost" size="icon" type="button" aria-label="Canvas settings" title="Canvas: background and grid"><Grid3x3 size={16} /></Button>
		</Dropdown.Trigger>
		<Dropdown.Portal>
			<Dropdown.Content className="board-control-menu board-style-menu board-canvas-menu" align="end" sideOffset={10} collisionPadding={10}>
				<div className="board-style-row" role="group" aria-label="Mode">
					<span className="board-style-row-title">Mode</span>
					<div className="board-style-options">
						{([false, true] as const).map(value => (
							<Dropdown.Item key={String(value)} className="board-style-option board-canvas-mode" aria-label={`Mode: ${value ? 'Dark' : 'Light'}`}
								data-active={dark === value} onSelect={event => { event.preventDefault(); if (dark !== value) onDark(value) }}>
								{value ? <Moon size={13} /> : <Sun size={13} />}{value ? 'Dark' : 'Light'}
							</Dropdown.Item>
						))}
					</div>
				</div>
				<div className="board-style-row" role="group" aria-label="Background">
					<span className="board-style-row-title">Background</span>
					<div className="board-style-swatches">
						{backgrounds.map(option => (
							<Dropdown.Item key={option.value} className="board-style-swatch" aria-label={`Background: ${option.label}`} title={option.label}
								data-active={background === option.value}
								onSelect={event => { event.preventDefault(); onChange(dark ? { darkBackground: option.value } : { background: option.value }) }}>
								<span style={{ background: option.value }} />
							</Dropdown.Item>
						))}
					</div>
				</div>
				<Row title="Pattern" options={PATTERNS} current={getGridStyle(settings)} onPick={gridStyle => onChange({ gridStyle })} />
				<Row title="Spacing" options={SPACINGS} current={settings?.gridSize ?? 20} onPick={gridSize => onChange({ gridSize })} />
				<Row title="Snap" options={[{ value: true, label: 'To grid' }, { value: false, label: 'Off' }]} current={settings?.gridEnabled ?? false}
					onPick={gridEnabled => onChange({ gridEnabled })} />
				<Dropdown.Separator className="board-menu-sep" />
				<Row title="Names" options={LABEL_MODES} current={naming.labels}
					onPick={nameLabels => updateNaming({ nameLabels })} />
				<Row title="Labels" options={[{ value: true, label: 'On' }, { value: false, label: 'Off' }]} current={mediaLabels}
					onPick={visible => { saveDefaultMediaLabels(visible); mediaLabelsAtom.set(visible); onChange({ mediaLabels: visible }) }} />
				<Row title="Suffix" options={SUFFIX_SEPARATORS} current={naming.separator}
					onPick={nameSuffixSeparator => updateNaming({ nameSuffixSeparator })} />
				<Row title="Counter" options={SUFFIX_FORMATS} current={naming.format}
					onPick={nameSuffixFormat => updateNaming({ nameSuffixFormat })} />
			</Dropdown.Content>
		</Dropdown.Portal>
	</Dropdown.Root>
}
