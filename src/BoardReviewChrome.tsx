import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Editor } from 'tldraw'

// A transition between review stages must leave focus in the new dialog.
export function useReviewFocus(editor: Editor) {
	const opener = useRef<HTMLElement | null>(null)
	return {
		onOpenAutoFocus() {
			const active = document.activeElement
			opener.current = active instanceof HTMLButtonElement && !active.closest('[role="dialog"]') ? active : null
		},
		onCloseAutoFocus(event: Event) {
			event.preventDefault()
			if (document.querySelector('[role="dialog"][data-state="open"]')) return
			if (opener.current?.isConnected && !opener.current.matches(':disabled')) opener.current.focus({ preventScroll: true })
			else editor.focus()
		},
	}
}

/**
 * Shared chrome for the dark review stages (Cull, Compare, Video review, Compare takes):
 * Explo_04 capsules, the keyboard legend and the review icon set (explorations/shared/media.js).
 * Styles live in src/explo04/review.css under `.x4r`.
 */

const PATHS = {
	pick: <><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></>,
	reject: <><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" /></>,
	check: <path d="M20 6 9 17l-5-5" />,
	x: <path d="M18 6 6 18M6 6l12 12" />,
	'chevron-left': <path d="m15 18-6-6 6-6" />,
	'chevron-right': <path d="m9 18 6-6-6-6" />,
	'chevron-down': <path d="m6 9 6 6 6-6" />,
	'in-pt': <><path d="M9 4H6v16h3" /><path d="M14 8l4 4-4 4" /></>,
	'out-pt': <><path d="M15 4h3v16h-3" /><path d="M10 8l-4 4 4 4" /></>,
	'step-back': <><path d="M6 5v14" /><path d="m18 6-8 6 8 6z" /></>,
	'step-forward': <><path d="M18 5v14" /><path d="m6 6 8 6-8 6z" /></>,
	play: <path d="M7 4.5v15l12-7.5z" />,
	pause: <path d="M8 5v14M16 5v14" />,
	repeat: <><path d="M17 2l3 3-3 3" /><path d="M4 11V9a4 4 0 0 1 4-4h12" /><path d="M7 22l-3-3 3-3" /><path d="M20 13v2a4 4 0 0 1-4 4H4" /></>,
	pen: <><path d="M14.5 4.5 8.5 10.5c-1.1 1.1-2 2.9-2.8 5.2-.3.9-.5 1.5-.7 2.3.8-.2 1.4-.4 2.3-.7 2.3-.8 4.1-1.7 5.2-2.8l6-6" /><path d="M7.5 13.5 10.5 16.5" /></>,
	camera: <><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" /><circle cx="12" cy="13" r="3" /></>,
	volume: <><path d="M11 5 6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /></>,
	mute: <><path d="M11 5 6 9H2v6h4l5 4z" /><path d="m22 9-6 6M16 9l6 6" /></>,
	maximize: <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />,
	film: <><rect x="2" y="3" width="20" height="18" rx="2" /><path d="M7 3v18M17 3v18M2 8h5M2 16h5M17 8h5M17 16h5" /></>,
	download: <path d="M12 3v12M7 10l5 5 5-5M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />,
	plus: <path d="M12 5v14M5 12h14" />,
	minus: <path d="M5 12h14" />,
	link: <><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></>,
	columns: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M12 3v18" /></>,
	wipe: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M12 2v20" /><path d="M3 15l6-5 3 3" opacity=".6" /></>,
	onion: <><rect x="3" y="3" width="13" height="13" rx="2" /><rect x="8" y="8" width="13" height="13" rx="2" /></>,
	diff: <><circle cx="6" cy="6" r="3" /><circle cx="18" cy="18" r="3" /><path d="M6 9v12M18 3v12M13 6h3a2 2 0 0 1 2 2M11 18H8a2 2 0 0 1-2-2" /></>,
	shuffle: <><path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.8-1.1 2-1.7 3.3-1.7H22" /><path d="m18 2 4 4-4 4" /><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8" /><path d="m18 14 4 4-4 4" /></>,
	contrast: <><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" /></>,
	undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></>,
	trash: <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />,
	frame: <path d="M22 6H2M22 18H2M6 2v20M18 2v20" />,
	copy: <><rect x="8" y="8" width="14" height="14" rx="2" /><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2" /></>,
	pile: <><rect x="7" y="8" width="13" height="12" rx="1.5" /><path d="M4 16V6a2 2 0 0 1 2-2h10" /></>,
	moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
	sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></>,
} as const

export type ReviewIconName = keyof typeof PATHS

export function ReviewIcon({ name, size = 16, className }: { name: ReviewIconName; size?: number; className?: string }) {
	const filled = name === 'play'
	return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'}
		stroke="currentColor" strokeWidth={filled ? 1.2 : 1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		{PATHS[name]}
	</svg>
}

const DIM_STORAGE_KEY = 'board.review.dimOverride'

/** Follows the board's Light/Dark theme by default, with a per-session Dim Stage override toggle. */
export function useReviewStageTheme() {
	const [boardDark, setBoardDark] = useState(() => document.documentElement.classList.contains('is-dark-board'))
	const [override, setOverride] = useState<'dark' | 'light' | null>(() => {
		try {
			const saved = sessionStorage.getItem(DIM_STORAGE_KEY)
			return saved === 'dark' || saved === 'light' ? saved : null
		} catch { return null }
	})
	useEffect(() => {
		const el = document.documentElement
		const sync = () => setBoardDark(el.classList.contains('is-dark-board'))
		sync()
		const observer = new MutationObserver(sync)
		observer.observe(el, { attributes: true, attributeFilter: ['class'] })
		return () => observer.disconnect()
	}, [])
	const isDark = override ? override === 'dark' : boardDark
	const toggle = () => {
		const next: 'dark' | 'light' = isDark ? 'light' : 'dark'
		const nextOverride = (next === 'dark') === boardDark ? null : next
		setOverride(nextOverride)
		try {
			if (nextOverride) sessionStorage.setItem(DIM_STORAGE_KEY, nextOverride)
			else sessionStorage.removeItem(DIM_STORAGE_KEY)
		} catch { /* ignore */ }
	}
	return { theme: isDark ? 'dark' as const : 'light' as const, isDark, toggle }
}

export function ReviewDimToggle({ isDark, onToggle }: { isDark: boolean; onToggle: () => void }) {
	return <button
		type="button"
		className="x4r-ib"
		aria-label={isDark ? 'Switch to light stage' : 'Dim stage to darkroom'}
		title={isDark ? 'Light stage' : 'Dim stage'}
		onClick={onToggle}
	>
		<ReviewIcon name={isDark ? 'sun' : 'moon'} size={16} />
	</button>
}

/** Keyboard legend capsule, bottom centre (Explo `.cap.keybar .keys`). */
export function ReviewKeys({ keys, className }: { keys: [ReactNode, string][]; className?: string }) {
	return <div className={'x4r-cap x4r-keybar' + (className ? ` ${className}` : '')} aria-hidden="true">
		<div className="x4r-keys">{keys.map(([k, label], i) => <span key={i}>{k}{label && ' '}{label}</span>)}</div>
	</div>
}

/** Explo `.switch`: a 30×18 track with a sliding knob. */
export function ReviewSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
	return <button type="button" role="switch" aria-checked={checked} className="x4r-switch-label" onClick={() => onChange(!checked)}>
		{label}<span className="x4r-switch" data-on={checked} aria-hidden="true" />
	</button>
}

function niceStep(span: number, target = 6) {
	const raw = span / target
	return [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800].find(step => step >= raw) ?? 3600
}

/**
 * Timeline ruler (Explo `.tl .ruler`): second ticks, frame ticks when they fit, labels every few seconds.
 * `from` can be negative (Compare takes when B starts before A); ticks stay on whole seconds.
 */
export function ReviewRuler({ from, to, fps }: { from: number; to: number; fps: number }) {
	const span = Math.max(0.001, to - from)
	const step = niceStep(span)
	const labels: number[] = []
	for (let t = Math.ceil(from / step - 1e-9) * step; t <= to + 1e-6 && labels.length < 40; t += step) labels.push(t)
	const major = span <= 40 ? 1 : step
	const minor = span <= 16 ? 1 / (Math.round(fps) || 30) : span <= 60 ? 0.25 : major / 5
	// Unitless shares of the ruler width; review.css turns them into cqw so ticks land on whole seconds.
	const lead = (value: number) => 100 * (((Math.ceil(from / value - 1e-9) * value) - from) / span)
	return <div className="x4r-ruler" aria-hidden="true" style={{
		'--x4r-major': 100 * major / span, '--x4r-minor': 100 * minor / span,
		'--x4r-major-at': lead(major), '--x4r-minor-at': lead(minor),
	} as CSSProperties}>
		{labels.map(t => <span key={t} className="x4r-ruler-lbl" style={{ left: `${100 * (t - from) / span}%` }}>{Number.isInteger(t) ? `${t}s` : `${t.toFixed(1)}s`}</span>)}
		<i className="x4r-ruler-minor" /><i className="x4r-ruler-major" />
	</div>
}

/** Explo `.seg` inside a review capsule. */
export function ReviewSeg<T extends string>({ label, value, options, onChange }: {
	label: string
	value: T
	options: readonly (T | { value: T; label: ReactNode; disabled?: boolean; title?: string })[]
	onChange: (next: T) => void
}) {
	return <div className="x4r-seg" role="group" aria-label={label}>
		{options.map(option => {
			const o = typeof option === 'string' ? { value: option, label: option, disabled: false, title: undefined } : option
			return <button key={o.value} type="button" aria-pressed={o.value === value} disabled={o.disabled} title={o.title}
				onClick={() => onChange(o.value)}>{o.label}</button>
		})}
	</div>
}
