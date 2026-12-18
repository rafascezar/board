// Explo_04 icon set for the Make surfaces (drawing, arrows, arrange, tidy, image, rename, crop).
// Paths are the Studio reference icons (explorations/shared/media.js): 24px grid, 1.75 stroke.
import type { CSSProperties } from 'react'

const PATHS = {
	pen: '<path d="M14.5 4.5 8.5 10.5c-1.1 1.1-2 2.9-2.8 5.2-.3.9-.5 1.5-.7 2.3.8-.2 1.4-.4 2.3-.7 2.3-.8 4.1-1.7 5.2-2.8l6-6"/><path d="M7.5 13.5 10.5 16.5"/>',
	marker: '<path d="m15 5 4 4"/><path d="M13.5 6.5 6 14l-1 5 5-1 7.5-7.5"/><path d="M4 21h7"/>',
	highlighter: '<path d="M15 5 20 10 14 16 9 11z"/><path d="M9 11 7.75 14.75 10.25 17.25 14 16"/><path d="M7.75 14.75 4 18.5h5l1.25-1.25z" fill="currentColor"/>',
	arrow: '<path d="M5 19 19 5"/><path d="M10 5h9v9"/>',
	eraser: '<path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4l9.6-9.6a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L13 21"/><path d="M22 21H7M5 11l9 9"/>',
	line: '<path d="M5 19 19 5"/>',
	elbow: '<path d="M4 5h7v14h7"/><path d="m15 16 3 3-3 3"/>',
	curve: '<path d="M4 19C4 10 12 5 19 5"/><path d="m16 2 3 3-3 3"/>',
	type: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
	trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
	grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
	sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
	'match-size': '<rect x="3" y="6" width="7" height="12" rx="1"/><rect x="14" y="6" width="7" height="12" rx="1"/>',
	sort: '<path d="M3 6h10M3 12h7M3 18h4M17 4v16M14 17l3 3 3-3"/>',
	'stack-h': '<rect x="2" y="7" width="6" height="10" rx="1"/><rect x="9" y="7" width="6" height="10" rx="1"/><rect x="16" y="7" width="6" height="10" rx="1"/>',
	group: '<rect x="3" y="3" width="18" height="18" rx="3"/><rect x="7" y="7" width="5" height="5" rx="1"/><rect x="12" y="12" width="5" height="5" rx="1"/>',
	pile: '<rect x="7" y="8" width="13" height="12" rx="1.5"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
	frame: '<path d="M22 6H2M22 18H2M6 2v20M18 2v20"/>',
	'to-front': '<path d="M12 14V4M8 8l4-4 4 4"/><path d="M4 18h16M4 21h16"/>',
	'to-back': '<path d="M12 4v10M8 10l4 4 4-4"/><path d="M4 18h16M4 21h16"/>',
	'align-left': '<path d="M4 3v18"/><rect x="8" y="6" width="12" height="4" rx="1"/><rect x="8" y="14" width="7" height="4" rx="1"/>',
	'align-center': '<path d="M12 3v18"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>',
	'align-right': '<path d="M20 3v18"/><rect x="4" y="6" width="12" height="4" rx="1"/><rect x="9" y="14" width="7" height="4" rx="1"/>',
	'align-top': '<path d="M3 4h18"/><rect x="6" y="8" width="4" height="12" rx="1"/><rect x="14" y="8" width="4" height="7" rx="1"/>',
	'align-middle': '<path d="M3 12h18"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>',
	'align-bottom': '<path d="M3 20h18"/><rect x="6" y="4" width="4" height="12" rx="1"/><rect x="14" y="9" width="4" height="7" rx="1"/>',
	'dist-h': '<path d="M4 3v18M20 3v18"/><rect x="9" y="7" width="6" height="10" rx="1"/>',
	'dist-v': '<path d="M3 4h18M3 20h18"/><rect x="7" y="9" width="10" height="6" rx="1"/>',
	flip: '<path d="M12 3v18"/><path d="M8 7 3 17h5z"/><path d="M16 7l5 10h-5z"/>',
	rotate: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
	contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
	droplet: '<path d="M12 2.7 6.3 8.4a8 8 0 1 0 11.4 0z"/>',
	crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2"/>',
	'eye-dropper': '<path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3z"/>',
	maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
	refresh: '<path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
	external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
	copy: '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
	check: '<path d="M20 6 9 17l-5-5"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	minus: '<path d="M5 12h14"/>',
	'chevron-down': '<path d="m6 9 6 6 6-6"/>',
	'chevron-right': '<path d="m9 6 6 6-6 6"/>',
	'text-cursor': '<path d="M17 22h-1a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4h1M7 22h1a4 4 0 0 0 4-4v-1M7 2h1a4 4 0 0 1 4 4v1"/>',
	hand: '<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-3a2 2 0 0 0-4 0"/>',
} as const

export type MakeIconName = keyof typeof PATHS

export function MakeIcon({ name, size = 16, className, style }: { name: MakeIconName; size?: number; className?: string; style?: CSSProperties }) {
	return <svg className={className} style={style} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
		strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: PATHS[name] }} />
}
