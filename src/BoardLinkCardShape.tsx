// Rich link cards, full-HD YouTube cards (play on click), and rich embeds (Vimeo, Figma, Loom, Spotify, SoundCloud).
import { useState } from 'react'
import {
	BaseBoxShapeUtil,
	HTMLContainer,
	RecordProps,
	T,
	type TLBaseShape,
} from 'tldraw'
import { ExternalLink, Globe, Play, X } from 'lucide-react'
import { invokeDesktop } from './desktopMedia'

export type LinkEmbedProvider = 'youtube' | 'vimeo' | 'figma' | 'loom' | 'spotify' | 'soundcloud' | 'link'

export type BoardLinkShapeProps = {
	w: number
	h: number
	url: string
	title: string
	description: string
	siteName: string
	thumbnailUrl: string
	provider: LinkEmbedProvider
	embedUrl: string
}

declare module 'tldraw' {
	export interface TLGlobalShapePropsMap {
		'board-link': BoardLinkShapeProps
	}
}

export type BoardLinkShape = TLBaseShape<'board-link', BoardLinkShapeProps>

export function parseLinkEmbed(rawUrl: string): {
	url: string
	provider: LinkEmbedProvider
	embedUrl: string
	thumbnailUrl: string
	title: string
	siteName: string
	defaultW: number
	defaultH: number
} {
	const trimmed = rawUrl.trim()
	const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
	let parsed: URL
	try {
		parsed = new URL(normalized)
	} catch {
		return {
			url: normalized,
			provider: 'link',
			embedUrl: '',
			thumbnailUrl: '',
			title: trimmed,
			siteName: 'Link',
			defaultW: 360,
			defaultH: 132,
		}
	}

	const host = parsed.hostname.replace(/^www\./, '').toLowerCase()

	// YouTube (watch, shorts, embed, youtu.be)
	let ytId = ''
	if (host === 'youtu.be') {
		ytId = parsed.pathname.slice(1).split('/')[0] ?? ''
	} else if (host === 'youtube.com' || host === 'm.youtube.com') {
		if (parsed.pathname === '/watch') ytId = parsed.searchParams.get('v') ?? ''
		else if (parsed.pathname.startsWith('/shorts/')) ytId = parsed.pathname.split('/')[2] ?? ''
		else if (parsed.pathname.startsWith('/embed/')) ytId = parsed.pathname.split('/')[2] ?? ''
	}
	if (ytId && /^[a-zA-Z0-9_-]{6,20}$/.test(ytId)) {
		return {
			url: normalized,
			provider: 'youtube',
			embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0`,
			thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`,
			title: `YouTube Video (${ytId})`,
			siteName: 'YouTube',
			defaultW: 480,
			defaultH: 316,
		}
	}

	// Vimeo
	if (host === 'vimeo.com') {
		const match = parsed.pathname.match(/\/(\d+)/)
		if (match) {
			return {
				url: normalized,
				provider: 'vimeo',
				embedUrl: `https://player.vimeo.com/video/${match[1]}?autoplay=1`,
				thumbnailUrl: '',
				title: `Vimeo Video #${match[1]}`,
				siteName: 'Vimeo',
				defaultW: 480,
				defaultH: 316,
			}
		}
	}

	// Figma
	if (host === 'figma.com' && /^\/(file|design|proto|board)\//.test(parsed.pathname)) {
		return {
			url: normalized,
			provider: 'figma',
			embedUrl: `https://www.figma.com/embed?embed_host=board&url=${encodeURIComponent(normalized)}`,
			thumbnailUrl: '',
			title: decodeURIComponent(parsed.pathname.split('/')[3] || 'Figma File').replace(/[-_]+/g, ' '),
			siteName: 'Figma',
			defaultW: 520,
			defaultH: 360,
		}
	}

	// Loom
	if (host === 'loom.com' && parsed.pathname.startsWith('/share/')) {
		const id = parsed.pathname.split('/')[2] ?? ''
		if (id) {
			return {
				url: normalized,
				provider: 'loom',
				embedUrl: `https://www.loom.com/embed/${id}?autoplay=1`,
				thumbnailUrl: '',
				title: 'Loom Recording',
				siteName: 'Loom',
				defaultW: 480,
				defaultH: 316,
			}
		}
	}

	// Spotify
	if (host === 'open.spotify.com') {
		const parts = parsed.pathname.split('/').filter(Boolean)
		if (parts.length >= 2 && ['track', 'album', 'playlist', 'episode'].includes(parts[0])) {
			return {
				url: normalized,
				provider: 'spotify',
				embedUrl: `https://open.spotify.com/embed/${parts[0]}/${parts[1]}`,
				thumbnailUrl: '',
				title: `Spotify ${parts[0]}`,
				siteName: 'Spotify',
				defaultW: 380,
				defaultH: parts[0] === 'track' ? 180 : 352,
			}
		}
	}

	// SoundCloud
	if (host === 'soundcloud.com' && parsed.pathname.split('/').filter(Boolean).length >= 2) {
		return {
			url: normalized,
			provider: 'soundcloud',
			embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(normalized)}&auto_play=true&visual=true`,
			thumbnailUrl: '',
			title: decodeURIComponent(parsed.pathname.split('/').filter(Boolean).slice(-1)[0] ?? 'SoundCloud Track').replace(/[-_]+/g, ' '),
			siteName: 'SoundCloud',
			defaultW: 420,
			defaultH: 260,
		}
	}

	// Generic rich link card. Until metadata arrives, name it after the page, or the site
	// when the last path part is a locale, an index page or an id ("en-US", "index.html", "12345").
	const lastSegment = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).slice(-1)[0] ?? '')
		.replace(/\.(html?|php|aspx)$/i, '')
	const meaningless = !lastSegment || /^[a-z]{2}([-_][a-z]{2,4})?$/i.test(lastSegment) || /^(index|home|default)$/i.test(lastSegment) || /^[\d-]+$/.test(lastSegment)
	const pathTitle = (meaningless ? host.replace(/^www\./, '') : lastSegment).replace(/[-_]+/g, ' ')
	return {
		url: normalized,
		provider: 'link',
		embedUrl: '',
		thumbnailUrl: '',
		title: pathTitle.charAt(0).toUpperCase() + pathTitle.slice(1),
		siteName: host,
		defaultW: 360,
		defaultH: 132,
	}
}

const EMBED_HOSTS = new Set([
	'www.youtube-nocookie.com',
	'player.vimeo.com',
	'www.figma.com',
	'www.loom.com',
	'open.spotify.com',
	'w.soundcloud.com',
])

/**
 * Shape props can come from backups, cloud pulls or pasted tldraw content, so never
 * trust them: only https embeds on the known player hosts may load in an iframe.
 */
export function safeEmbedUrl(value: string): string {
	try {
		const parsed = new URL(value)
		return parsed.protocol === 'https:' && EMBED_HOSTS.has(parsed.hostname) ? parsed.href : ''
	} catch {
		return ''
	}
}

/** Only http(s) links may be opened; anything else (javascript:, data:, file:) is dropped. */
export function safeLinkUrl(value: string): string {
	try {
		const parsed = new URL(value)
		return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : ''
	} catch {
		return ''
	}
}

/** Third-party players run isolated from the app; they keep scripts, playback and popups. */
export const EMBED_SANDBOX = 'allow-scripts allow-same-origin allow-presentation allow-popups'

/** Attempt lightweight oEmbed enrichment for YouTube/Vimeo (no API keys required). */
export async function fetchLinkMetadata(url: string, provider: LinkEmbedProvider): Promise<{
	title?: string
	description?: string
	thumbnailUrl?: string
	siteName?: string
}> {
	try {
		if (provider === 'link') {
			// Desktop app only: the Rust shell reads the page's Open Graph tags (browsers are blocked by CORS).
			const meta = await invokeDesktop<{ title?: string; description?: string; image?: string; siteName?: string }>('fetch_link_metadata', { url })
			if (meta) return { title: meta.title, description: meta.description, thumbnailUrl: meta.image, siteName: meta.siteName }
		}
		if (provider === 'youtube') {
			const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`)
			if (res.ok) {
				const data = (await res.json()) as { title?: string; author_name?: string; thumbnail_url?: string }
				return {
					title: data.title,
					description: data.author_name ? `by ${data.author_name}` : undefined,
				}
			}
		} else if (provider === 'vimeo') {
			const res = await fetch(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`)
			if (res.ok) {
				const data = (await res.json()) as { title?: string; author_name?: string; thumbnail_url?: string }
				return {
					title: data.title,
					description: data.author_name ? `by ${data.author_name}` : undefined,
					thumbnailUrl: data.thumbnail_url,
				}
			}
		}
	} catch {
		// Offline or CORS blocked — keep graceful fallback
	}
	return {}
}

export class BoardLinkCardShapeUtil extends BaseBoxShapeUtil<BoardLinkShape> {
	static override type = 'board-link' as const

	static override props: RecordProps<BoardLinkShape> = {
		w: T.number,
		h: T.number,
		url: T.string,
		title: T.string,
		description: T.string,
		siteName: T.string,
		thumbnailUrl: T.string,
		provider: T.literalEnum('youtube', 'vimeo', 'figma', 'loom', 'spotify', 'soundcloud', 'link'),
		embedUrl: T.string,
	}

	override getDefaultProps(): BoardLinkShape['props'] {
		return {
			w: 360,
			h: 132,
			url: '',
			title: 'Link',
			description: '',
			siteName: '',
			thumbnailUrl: '',
			provider: 'link',
			embedUrl: '',
		}
	}

	override component(shape: BoardLinkShape) {
		return <BoardLinkCardView shape={shape} />
	}

	override getIndicatorPath(shape: BoardLinkShape) {
		const path = new Path2D()
		path.roundRect(0, 0, shape.props.w, shape.props.h, 12)
		return path
	}
}

function BoardLinkCardView({ shape }: { shape: BoardLinkShape }) {
	const [activeEmbed, setActiveEmbed] = useState(false)
	const [thumbFallback, setThumbFallback] = useState(false)
	const { title, description, siteName, thumbnailUrl, provider, w, h } = shape.props
	const url = safeLinkUrl(shape.props.url)
	const embedUrl = safeEmbedUrl(shape.props.embedUrl)
	const isEmbeddable = Boolean(embedUrl)

	const resolvedThumb =
		thumbFallback && provider === 'youtube' && thumbnailUrl.includes('maxresdefault.jpg')
			? thumbnailUrl.replace('maxresdefault.jpg', 'hqdefault.jpg')
			: thumbnailUrl

	const faviconUrl = (() => {
		try {
			const host = new URL(url).hostname
			return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`
		} catch {
			return ''
		}
	})()

	if (activeEmbed && embedUrl) {
		return (
			<HTMLContainer id={shape.id} style={{ width: w, height: h, pointerEvents: 'all' }}>
				<div className="board-link-card is-playing">
					<div className="board-link-embed-bar">
						<span className="board-link-badge">{siteName || provider}</span>
						<span className="board-link-embed-title">{title}</span>
						<button
							type="button"
							className="board-link-close-embed"
							aria-label="Stop embed"
							title="Stop embed"
							onPointerDown={(e) => e.stopPropagation()}
							onClick={(e) => { e.stopPropagation(); setActiveEmbed(false) }}
						>
							<X size={14} />
						</button>
					</div>
					<iframe
						src={embedUrl}
						title={title}
						className="board-link-iframe"
						sandbox={EMBED_SANDBOX}
						allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
						allowFullScreen
					/>
				</div>
			</HTMLContainer>
		)
	}

	return (
		<HTMLContainer id={shape.id} style={{ width: w, height: h, pointerEvents: 'all' }}>
			<div className={`board-link-card provider-${provider}`}>
				{!isEmbeddable && thumbnailUrl && h >= 200 && (
					<div className="board-link-media">
						<img src={thumbnailUrl} alt={title} draggable={false} referrerPolicy="no-referrer" />
					</div>
				)}
				{isEmbeddable && (
					<div className="board-link-media">
						{resolvedThumb ? (
							<img
								src={resolvedThumb}
								alt={title}
								draggable={false}
								onError={() => { if (!thumbFallback) setThumbFallback(true) }}
								// YouTube answers a missing maxresdefault with a 120×90 grey stand-in, not an error.
								onLoad={(e) => { if (!thumbFallback && e.currentTarget.naturalWidth <= 120) setThumbFallback(true) }}
							/>
						) : (
							<div className="board-link-media-placeholder">
								<span>{siteName || provider.toUpperCase()}</span>
							</div>
						)}
						{provider === 'youtube' && <span className="board-link-hd-pill">HD</span>}
						<button
							type="button"
							className="board-link-play-btn"
							aria-label={`Play ${siteName || provider}`}
							title={`Play ${siteName || provider}`}
							onPointerDown={(e) => e.stopPropagation()}
							onClick={(e) => { e.stopPropagation(); setActiveEmbed(true) }}
						>
							<Play size={22} fill="currentColor" />
						</button>
					</div>
				)}
				<div className="board-link-body">
					<div className="board-link-meta">
						{faviconUrl ? (
							<img className="board-link-favicon" src={faviconUrl} alt="" width={16} height={16} />
						) : (
							<Globe size={14} />
						)}
						<span className="board-link-site">{siteName || provider}</span>
						{url && (
							<a
								className="board-link-open"
								href={url}
								target="_blank"
								rel="noreferrer"
								title="Open in browser"
								aria-label="Open in browser"
								onPointerDown={(e) => e.stopPropagation()}
							>
								<ExternalLink size={13} />
							</a>
						)}
					</div>
					<strong className="board-link-title">{title || url}</strong>
					{description && <p className="board-link-desc">{description}</p>}
					{!isEmbeddable && <span className="board-link-url">{url}</span>}
				</div>
			</div>
		</HTMLContainer>
	)
}
