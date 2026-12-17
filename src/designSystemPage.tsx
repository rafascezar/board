import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/dm-sans/standard.css'
import './index.css'
import './whiteboard.css'
import './designSystem.css'
import './designSystemPage.css'
import { Hand, MousePointer2, Pencil, Square, StickyNote, Type, ImagePlus, Moon, Plus, Upload, Trash2, Layers, Search } from 'lucide-react'
import { Button } from './components/ui/button'
import { Badge } from './components/ui/badge'
import { BOARD_NAME } from './version'

// Dev-only reference page: /design-system.html. Everything here uses Board's real tokens and components.

const LIGHT_TOKENS = [
	['Canvas', '--ds-canvas'], ['Canvas grid', '--ds-canvas-grid'], ['Surface', '--ds-surface'], ['Surface subtle', '--ds-surface-subtle'],
	['Surface muted', '--ds-surface-muted'], ['Ink', '--ds-ink'], ['Ink secondary', '--ds-ink-secondary'], ['Ink muted', '--ds-ink-muted'],
]
const DARK_TOKENS = [
	['Dark canvas', '--ds-dark-canvas'], ['Dark grid', '--ds-dark-canvas-grid'], ['Dark surface', '--ds-dark-surface'], ['Dark HUD', '--ds-dark-hud'], ['Dark ink', '--ds-dark-ink'],
]
const ACCENT_TOKENS = [['Spatial', '--ds-spatial'], ['Spatial badge', '--ds-spatial-badge'], ['Success', '--ds-success'], ['Danger', '--ds-danger']]
const RADII = [['Control', '--ds-radius-control'], ['Card', '--ds-radius-card'], ['Panel', '--ds-radius-panel'], ['Pill', '--ds-radius-pill']]
const SHADOWS = [['Glass', '--ds-shadow-glass'], ['Popover', '--ds-shadow-popover'], ['Modal', '--ds-shadow-modal']]
const TYPE = [
	['Display · 40 / 600', { fontSize: 40, fontWeight: 600, letterSpacing: '-0.03em' }, 'Your boards'],
	['Title · 24 / 600', { fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em' }, 'Form OS'],
	['Body · 15 / 400', { fontSize: 15 }, 'Collect references, sketches and links on one calm canvas.'],
	['UI · 13 / 500', { fontSize: 13, fontWeight: 500 }, 'Edited just now'],
	['Label · 12 / 600 caps', { fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' as const }, 'Recent'],
] as const
const TOOLS = [[MousePointer2, 'Select'], [Hand, 'Hand'], [Pencil, 'Draw'], [Square, 'Shape'], [Type, 'Text'], [StickyNote, 'Note'], [ImagePlus, 'Media']] as const

function Swatches({ tokens }: { tokens: string[][] }) {
	return <div className="ds-grid">
		{tokens.map(([name, token]) => (
			<div className="ds-swatch" key={token}>
				<div className="ds-swatch-chip" style={{ background: `var(${token})` }} />
				<div className="ds-swatch-meta"><strong>{name}</strong><code>{token}</code></div>
			</div>
		))}
	</div>
}

function DesignSystemPage() {
	return <main className="ds-page">
		<header className="ds-page-header">
			<div>
				<h1>Design system</h1>
				<p>Quiet Swiss gallery: opaque surfaces, ink on paper, one functional accent. Tokens live in designSystem.css.</p>
			</div>
			<Badge>{BOARD_NAME}</Badge>
		</header>

		<section className="ds-section">
			<h2>Color · Light</h2>
			<p>The default board and home surfaces.</p>
			<Swatches tokens={LIGHT_TOKENS} />
		</section>

		<section className="ds-section">
			<h2>Color · Dark & accents</h2>
			<p>Dark boards and the media HUD, plus functional accents.</p>
			<Swatches tokens={[...DARK_TOKENS, ...ACCENT_TOKENS]} />
		</section>

		<section className="ds-section">
			<h2>Light vs Dark</h2>
			<p>The same card on each canvas.</p>
			<div className="ds-modes">
				{(['light', 'dark'] as const).map((mode) => (
					<div className={`ds-mode is-${mode}`} key={mode}>
						<h3>{mode === 'light' ? 'Light board' : 'Dark board'}</h3>
						<div className="ds-mode-card"><strong>Form OS</strong><span>Edited just now</span></div>
						<div className="ds-mode-row">
							{(mode === 'light' ? ['--ds-canvas', '--ds-surface', '--ds-surface-muted', '--ds-ink'] : ['--ds-dark-canvas', '--ds-dark-surface', '--ds-dark-hud', '--ds-dark-ink']).map((token) =>
								<span className="ds-dot" key={token} style={{ background: `var(${token})` }} title={token} />)}
						</div>
					</div>
				))}
			</div>
		</section>

		<section className="ds-section">
			<h2>Typography</h2>
			<p>DM Sans Variable, falling back to Helvetica Neue.</p>
			<div className="ds-type">
				{TYPE.map(([label, style, sample]) => (
					<div className="ds-type-row" key={label}><code>{label}</code><span style={style}>{sample}</span></div>
				))}
			</div>
		</section>

		<section className="ds-section">
			<h2>Buttons</h2>
			<p>Variants and sizes from the shared Button component.</p>
			<div className="ds-stack">
				<div className="ds-row"><span className="ds-label">Default</span><Button><Plus size={16} />New board</Button><Button size="sm">Small</Button><Button disabled>Disabled</Button></div>
				<div className="ds-row"><span className="ds-label">Outline</span><Button variant="outline"><Upload size={16} />Restore backup</Button><Button variant="outline" size="sm">Small</Button></div>
				<div className="ds-row"><span className="ds-label">Ghost</span><Button variant="ghost">Cancel</Button><Button variant="ghost" size="icon" aria-label="Dark board"><Moon size={16} /></Button><Button variant="ghost" size="icon" aria-label="Layers"><Layers size={16} /></Button><Button variant="ghost" size="icon" aria-label="Search"><Search size={16} /></Button></div>
				<div className="ds-row"><span className="ds-label">Destructive</span><Button variant="destructive"><Trash2 size={16} />Delete board</Button></div>
				<div className="ds-row"><span className="ds-label">Badge</span><Badge>Synced</Badge><Badge>12 items</Badge></div>
			</div>
		</section>

		<section className="ds-section">
			<h2>Tool rail</h2>
			<p>The canvas drawing toolbar.</p>
			<div className="board-tool-rail ds-rail-demo" role="toolbar" aria-label="Drawing tools">
				{TOOLS.map(([Icon, label], index) => (
					<button type="button" key={label} className="board-tool" aria-label={label} aria-pressed={index === 0} title={label}>
						<Icon size={17} strokeWidth={1.7} /><span>{label}</span>
					</button>
				))}
			</div>
		</section>

		<section className="ds-section">
			<h2>Menu</h2>
			<p>Popover menus such as Arrange and Canvas.</p>
			<div className="board-control-menu ds-menu-demo" role="menu">
				<div role="menuitem">Tidy into grid <kbd>Y</kbd></div>
				<div role="menuitem">Grid settings…</div>
				<div role="separator" />
				<div role="menuitem">Bring to front <kbd>]</kbd></div>
				<div role="menuitem">Send to back <kbd>[</kbd></div>
			</div>
		</section>

		<section className="ds-section">
			<h2>Radius & elevation</h2>
			<p>Corner radii and the three shadow levels.</p>
			<div className="ds-shapes">
				{RADII.map(([name, token]) => <div className="ds-shape" key={token} style={{ borderRadius: `var(${token})` }}>{name}<br />{token}</div>)}
				{SHADOWS.map(([name, token]) => <div className="ds-shape" key={token} style={{ borderRadius: 'var(--ds-radius-card)', boxShadow: `var(${token})`, border: 0 }}>{name}<br />{token}</div>)}
			</div>
		</section>
	</main>
}

document.title = `${BOARD_NAME} · Design system`
ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(<React.StrictMode><DesignSystemPage /></React.StrictMode>)
