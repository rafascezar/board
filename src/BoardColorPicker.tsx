// Miro-inspired Thickness + Default Colors + Custom Color Wheel/Eyedropper popover
// anchored directly to the active Pen / Highlighter preset spot.
import { useEffect, useRef, useState } from 'react'
import { Check, Pipette, Plus } from 'lucide-react'
import {
	PEN_DEFAULT_COLORS,
	clampThickness,
	hexToHsv,
	hsvToHex,
	isLightHex,
	normalizeHex,
	type PenPreset,
} from './boardPen'

const CUSTOM_COLORS_KEY = 'board.pen.recent-colors.v1'

function loadCustomColors(): string[] {
	try {
		const raw = localStorage.getItem(CUSTOM_COLORS_KEY)
		if (!raw) return []
		const parsed = JSON.parse(raw)
		if (Array.isArray(parsed)) {
			return parsed.filter((c): c is string => typeof c === 'string' && Boolean(normalizeHex(c))).slice(0, 10)
		}
	} catch { /* ignore */ }
	return []
}

function saveCustomColor(hex: string): string[] {
	const clean = normalizeHex(hex)
	if (!clean) return loadCustomColors()
	const next = [clean, ...loadCustomColors().filter((c) => c !== clean)].slice(0, 10)
	try { localStorage.setItem(CUSTOM_COLORS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
	return next
}

export function PenPresetPopover({
	preset,
	onChange,
	onClose,
	placement = 'above',
}: {
	preset: PenPreset
	onChange: (patch: Partial<PenPreset>) => void
	onClose: () => void
	placement?: 'above' | 'below'
}) {
	const [showCustomPicker, setShowCustomPicker] = useState(false)
	const [hsv, setHsv] = useState(() => hexToHsv(preset.color))
	const [hexInput, setHexInput] = useState(preset.color.toUpperCase())
	const [customColors, setCustomColors] = useState<string[]>(loadCustomColors)
	const popRef = useRef<HTMLDivElement>(null)
	const svRef = useRef<HTMLDivElement>(null)
	const hueRef = useRef<HTMLDivElement>(null)
	const eyeDropper = typeof window !== 'undefined'
		? (window as Window & { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper
		: undefined

	useEffect(() => {
		setHsv(hexToHsv(preset.color))
		setHexInput(preset.color.toUpperCase())
	}, [preset.color])

	useEffect(() => {
		const onDown = (event: PointerEvent) => {
			const target = event.target as HTMLElement | null
			if (!target) return
			if (popRef.current?.contains(target)) return
			if (target.closest('.x4m-preset-spot')) return
			onClose()
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.stopPropagation()
				onClose()
			}
		}
		window.addEventListener('pointerdown', onDown, true)
		window.addEventListener('keydown', onKey, true)
		return () => {
			window.removeEventListener('pointerdown', onDown, true)
			window.removeEventListener('keydown', onKey, true)
		}
	}, [onClose])

	const applyHsv = (nextH: number, nextS: number, nextV: number, persist = false) => {
		setHsv({ h: nextH, s: nextS, v: nextV })
		const nextHex = hsvToHex(nextH, nextS, nextV)
		setHexInput(nextHex.toUpperCase())
		onChange({ color: nextHex })
		if (persist) setCustomColors(saveCustomColor(nextHex))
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

	const activeHex = normalizeHex(preset.color) ?? '#111111'
	const pureHueHex = hsvToHex(hsv.h, 1, 1)

	return (
		<div
			ref={popRef}
			className={`x4m-preset-pop is-${placement}`}
			role="dialog"
			aria-label="Pen thickness and colour"
			onPointerDown={(e) => e.stopPropagation()}
		>
			<div className="x4m-preset-sec">
				<div className="x4m-preset-head">
					<span>Thickness</span>
					<strong className="x4m-thickness-val">{preset.thickness}</strong>
				</div>
				<input
					type="range"
					className="x4m-thickness-slider"
					aria-label="Stroke thickness"
					min={1}
					max={16}
					step={1}
					value={preset.thickness}
					onChange={(e) => onChange({ thickness: clampThickness(e.target.valueAsNumber) })}
				/>
			</div>

			<div className="x4m-preset-sec">
				<div className="x4m-preset-head">
					<span>Default colors</span>
				</div>
				<div className="x4m-swatch-grid" role="group" aria-label="Default colours">
					{PEN_DEFAULT_COLORS.map(({ hex, label }) => {
						const selected = hex.toLowerCase() === activeHex
						const light = isLightHex(hex)
						return (
							<button
								key={hex}
								type="button"
								className={`x4m-swatch ${selected ? 'is-selected' : ''} ${light ? 'is-light' : ''}`}
								aria-label={`Colour: ${label}`}
								aria-pressed={selected}
								title={label}
								style={{ backgroundColor: hex }}
								onClick={() => onChange({ color: hex })}
							>
								{selected && <Check size={14} strokeWidth={2.4} />}
							</button>
						)
					})}
				</div>
			</div>

			<div className="x4m-preset-sec">
				<div className="x4m-preset-head">
					<span>Custom colors</span>
					<button
						type="button"
						className={`x4m-custom-toggle ${showCustomPicker ? 'is-on' : ''}`}
						aria-label="Pick custom colour"
						aria-expanded={showCustomPicker}
						onClick={() => setShowCustomPicker((v) => !v)}
					>
						<Plus size={12} /> Pick
					</button>
				</div>

				{customColors.length > 0 && (
					<div className="x4m-custom-row" role="group" aria-label="Saved custom colours">
						{customColors.map((c) => {
							const selected = c.toLowerCase() === activeHex
							const light = isLightHex(c)
							return (
								<button
									key={c}
									type="button"
									className={`x4m-swatch is-sm ${selected ? 'is-selected' : ''} ${light ? 'is-light' : ''}`}
									aria-label={`Custom colour ${c}`}
									title={c.toUpperCase()}
									style={{ backgroundColor: c }}
									onClick={() => onChange({ color: c })}
								>
									{selected && <Check size={12} strokeWidth={2.4} />}
								</button>
							)
						})}
					</div>
				)}

				{showCustomPicker && (
					<div className="x4m-custom-picker">
						<div ref={svRef} className="x4m-sv-pad" style={{ backgroundColor: pureHueHex }} onPointerDown={startSvDrag}>
							<i className="x4m-sv-knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: activeHex }} />
						</div>
						<div ref={hueRef} className="x4m-hue-bar" onPointerDown={startHueDrag}>
							<i className="x4m-hue-knob" style={{ left: `${(hsv.h / 360) * 100}%`, backgroundColor: pureHueHex }} />
						</div>
						<div className="x4m-hex-row">
							<span className="x4m-hex-preview" style={{ backgroundColor: activeHex }} />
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
										onChange({ color: valid })
										setCustomColors(saveCustomColor(valid))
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
												onChange({ color: valid })
												setCustomColors(saveCustomColor(valid))
											}
										}, () => {})
									}}
								>
									<Pipette size={14} />
								</button>
							)}
						</div>
					</div>
				)}
			</div>
		</div>
	)
}
