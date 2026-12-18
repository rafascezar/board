// Figma-style HSB Color Wheel + Hex + Eyedropper + Curated Palette switcher for BoardPenBar.
import { useEffect, useRef, useState } from 'react'
import { Check, Palette, Pipette } from 'lucide-react'
import {
	PEN_PALETTES,
	hexToHsv,
	hsvToHex,
	normalizeHex,
	type PenPaletteId,
} from './boardPen'

const RECENT_COLORS_KEY = 'board.pen.recent-colors.v1'

function loadRecentColors(): string[] {
	try {
		const raw = localStorage.getItem(RECENT_COLORS_KEY)
		if (!raw) return []
		const parsed = JSON.parse(raw)
		if (Array.isArray(parsed)) {
			return parsed.filter((c): c is string => typeof c === 'string' && Boolean(normalizeHex(c))).slice(0, 6)
		}
	} catch { /* ignore */ }
	return []
}

function saveRecentColor(hex: string): string[] {
	const clean = normalizeHex(hex)
	if (!clean) return loadRecentColors()
	const next = [clean, ...loadRecentColors().filter((c) => c !== clean)].slice(0, 6)
	try { localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
	return next
}

export function PenColorWheelButton({
	hex,
	isCustomActive,
	onChangeHex,
	placement = 'above',
}: {
	hex: string
	isCustomActive: boolean
	onChangeHex: (hex: string) => void
	placement?: 'above' | 'below'
}) {
	const [open, setOpen] = useState(false)
	const [hsv, setHsv] = useState(() => hexToHsv(hex))
	const [hexInput, setHexInput] = useState(hex.toUpperCase())
	const [recent, setRecent] = useState<string[]>(loadRecentColors)
	const wrapRef = useRef<HTMLDivElement>(null)
	const svRef = useRef<HTMLDivElement>(null)
	const hueRef = useRef<HTMLDivElement>(null)
	const eyeDropper = typeof window !== 'undefined'
		? (window as Window & { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper
		: undefined

	useEffect(() => {
		setHsv(hexToHsv(hex))
		setHexInput(hex.toUpperCase())
	}, [hex])

	useEffect(() => {
		if (!open) return
		const onDown = (event: PointerEvent) => {
			if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false)
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.stopPropagation()
				setOpen(false)
			}
		}
		window.addEventListener('pointerdown', onDown, true)
		window.addEventListener('keydown', onKey, true)
		return () => {
			window.removeEventListener('pointerdown', onDown, true)
			window.removeEventListener('keydown', onKey, true)
		}
	}, [open])

	const applyHsv = (nextH: number, nextS: number, nextV: number, persist = false) => {
		setHsv({ h: nextH, s: nextS, v: nextV })
		const nextHex = hsvToHex(nextH, nextS, nextV)
		setHexInput(nextHex.toUpperCase())
		onChangeHex(nextHex)
		if (persist) setRecent(saveRecentColor(nextHex))
	}

	const startSvDrag = (event: React.PointerEvent<HTMLDivElement>) => {
		event.preventDefault()
		event.stopPropagation()
		const box = svRef.current
		if (!box) return
		const update = (clientX: number, clientY: number, persist = false) => {
			const r = box.getBoundingClientRect()
			const s = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)))
			const v = Math.max(0, Math.min(1, 1 - (clientY - r.top) / Math.max(1, r.height)))
			applyHsv(hsv.h, s, v, persist)
		}
		update(event.clientX, event.clientY)
		const onMove = (e: PointerEvent) => update(e.clientX, e.clientY)
		const onUp = (e: PointerEvent) => {
			update(e.clientX, e.clientY, true)
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
	}

	const startHueDrag = (event: React.PointerEvent<HTMLDivElement>) => {
		event.preventDefault()
		event.stopPropagation()
		const bar = hueRef.current
		if (!bar) return
		const update = (clientX: number, persist = false) => {
			const r = bar.getBoundingClientRect()
			const h = Math.max(0, Math.min(359.9, ((clientX - r.left) / Math.max(1, r.width)) * 360))
			applyHsv(h, hsv.s, hsv.v, persist)
		}
		update(event.clientX)
		const onMove = (e: PointerEvent) => update(e.clientX)
		const onUp = (e: PointerEvent) => {
			update(e.clientX, true)
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
	}

	const pureHueHex = hsvToHex(hsv.h, 1, 1)

	return (
		<div ref={wrapRef} className="x4m-pop-anchor">
			<button
				type="button"
				className={`x4m-dot x4m-wheel ${isCustomActive ? 'is-custom-on' : ''}`}
				aria-label="Custom colour picker"
				aria-expanded={open}
				title="Custom colour"
				style={isCustomActive ? ({ '--ring-color': hex } as React.CSSProperties) : undefined}
				onClick={() => setOpen((v) => !v)}
			/>
			{open && (
				<div className={`x4m-color-pop is-${placement}`} role="dialog" aria-label="Custom colour picker" onPointerDown={(e) => e.stopPropagation()}>
					<div
						ref={svRef}
						className="x4m-sv-pad"
						style={{ backgroundColor: pureHueHex }}
						onPointerDown={startSvDrag}
					>
						<i
							className="x4m-sv-knob"
							style={{
								left: `${hsv.s * 100}%`,
								top: `${(1 - hsv.v) * 100}%`,
								backgroundColor: hex,
							}}
						/>
					</div>
					<div ref={hueRef} className="x4m-hue-bar" onPointerDown={startHueDrag}>
						<i className="x4m-hue-knob" style={{ left: `${(hsv.h / 360) * 100}%`, backgroundColor: pureHueHex }} />
					</div>
					<div className="x4m-hex-row">
						<span className="x4m-hex-preview" style={{ backgroundColor: hex }} />
						<input
							type="text"
							value={hexInput}
							aria-label="Hex colour"
							spellCheck={false}
							maxLength={7}
							onChange={(e) => {
								const raw = e.target.value
								setHexInput(raw)
								const valid = normalizeHex(raw)
								if (valid) {
									setHsv(hexToHsv(valid))
									onChangeHex(valid)
									setRecent(saveRecentColor(valid))
								}
							}}
						/>
						{eyeDropper && (
							<button
								type="button"
								className="x4m-ib is-sm"
								aria-label="Pick colour from screen"
								title="Eyedropper"
								onClick={() => {
									void new eyeDropper().open().then(({ sRGBHex }) => {
										const valid = normalizeHex(sRGBHex)
										if (valid) {
											setHsv(hexToHsv(valid))
											setHexInput(valid.toUpperCase())
											onChangeHex(valid)
											setRecent(saveRecentColor(valid))
										}
									}, () => {})
								}}
							>
								<Pipette size={14} />
							</button>
						)}
					</div>
					{recent.length > 0 && (
						<div className="x4m-recent-row" role="group" aria-label="Recent custom colours">
							{recent.map((c) => (
								<button
									key={c}
									type="button"
									className="x4m-recent-dot"
									aria-label={`Recent colour ${c}`}
									title={c.toUpperCase()}
									style={{ backgroundColor: c }}
									onClick={() => {
										setHsv(hexToHsv(c))
										setHexInput(c.toUpperCase())
										onChangeHex(c)
									}}
								/>
							))}
						</div>
					)}
				</div>
			)}
		</div>
	)
}

export function PenPaletteButton({
	paletteId,
	onSelectPalette,
	placement = 'above',
}: {
	paletteId: PenPaletteId
	onSelectPalette: (id: PenPaletteId) => void
	placement?: 'above' | 'below'
}) {
	const [open, setOpen] = useState(false)
	const wrapRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		if (!open) return
		const onDown = (event: PointerEvent) => {
			if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false)
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.stopPropagation()
				setOpen(false)
			}
		}
		window.addEventListener('pointerdown', onDown, true)
		window.addEventListener('keydown', onKey, true)
		return () => {
			window.removeEventListener('pointerdown', onDown, true)
			window.removeEventListener('keydown', onKey, true)
		}
	}, [open])

	return (
		<div ref={wrapRef} className="x4m-pop-anchor">
			<button
				type="button"
				className={`x4m-ib x4m-palette-btn ${open ? 'is-on' : ''}`}
				aria-label="Colour palettes"
				aria-expanded={open}
				title="Colour palettes"
				onClick={() => setOpen((v) => !v)}
			>
				<Palette size={16} />
			</button>
			{open && (
				<div className={`x4m-palette-pop is-${placement}`} role="menu" aria-label="Colour palettes" onPointerDown={(e) => e.stopPropagation()}>
					{PEN_PALETTES.map((pal) => (
						<button
							key={pal.id}
							type="button"
							role="menuitemradio"
							aria-checked={paletteId === pal.id}
							className="x4m-palette-row"
							onClick={() => {
								onSelectPalette(pal.id)
								setOpen(false)
							}}
						>
							<span className="x4m-palette-name">{pal.name}</span>
							<span className="x4m-palette-dots">
								{pal.swatches.slice(0, 6).map((sw) => (
									<i key={sw.id} style={{ backgroundColor: sw.hex }} />
								))}
							</span>
							{paletteId === pal.id && <Check size={13} className="x4m-palette-check" />}
						</button>
					))}
				</div>
			)}
		</div>
	)
}
