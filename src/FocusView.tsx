// Fullscreen Focus View lightbox: open any media item fullscreen and arrow through the board.
import { useEffect, useMemo, useState } from 'react'
import { type Editor, type TLImageShape, type TLShape, type TLShapeId, type TLVideoShape } from 'tldraw'
import { Camera, ChevronLeft, ChevronRight, Download, Maximize2, Minimize2, Tag, X } from 'lucide-react'
import { downloadShapeOriginal, grabVideoStillToCanvas } from './boardPowerTools'
import { EMBED_SANDBOX, safeEmbedUrl, safeLinkUrl, type BoardLinkShape } from './BoardLinkCardShape'
import { getSavedVideoTime, persistVideoTime } from './boardMediaState'

type FocusItem = TLImageShape | TLVideoShape | BoardLinkShape

function isFocusEligible(shape: TLShape): shape is FocusItem {
	return shape.type === 'image' || shape.type === 'video' || shape.type === 'board-link'
}

export function FocusView({
	editor,
	initialShapeId,
	onClose,
}: {
	editor: Editor
	initialShapeId: TLShapeId
	onClose: () => void
}) {
	const items = useMemo(() => {
		const list = editor.getCurrentPageShapes().filter(isFocusEligible)
		// Sort in natural spatial reading order (row bands top-to-bottom, then left-to-right).
		return list.sort((a, b) => {
			const ab = editor.getShapePageBounds(a)
			const bb = editor.getShapePageBounds(b)
			if (!ab || !bb) return 0
			const rowDiff = Math.round(ab.y / 120) - Math.round(bb.y / 120)
			return rowDiff !== 0 ? rowDiff : ab.x - bb.x
		})
	}, [editor])

	const [index, setIndex] = useState(() => {
		const idx = items.findIndex((s) => s.id === initialShapeId)
		return idx >= 0 ? idx : 0
	})
	const [resolvedUrl, setResolvedUrl] = useState<string | null>(null)
	const [zoomed, setZoomed] = useState(false)
	const [statusMsg, setStatusMsg] = useState('')

	const current = items[index]

	useEffect(() => {
		if (!current) return
		let active = true
		setResolvedUrl(null)
		setZoomed(false)
		if (current.type === 'image' || current.type === 'video') {
			const assetId = current.props.assetId
			if (assetId) {
				void editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: true }).then((url) => {
					if (active) setResolvedUrl(url)
				})
			}
		}
		return () => { active = false }
	}, [editor, current])

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault()
				onClose()
			} else if (e.key === 'ArrowRight') {
				e.preventDefault()
				setIndex((i) => (items.length ? (i + 1) % items.length : 0))
			} else if (e.key === 'ArrowLeft') {
				e.preventDefault()
				setIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0))
			}
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [items.length, onClose])

	if (!current) return null

	const meta = (current.meta ?? {}) as Record<string, unknown>
	const tags = Array.isArray(meta.boardTags) ? (meta.boardTags as string[]) : []
	const asset = current.type !== 'board-link' && current.props.assetId ? editor.getAsset(current.props.assetId) : undefined
	const assetName = asset && 'name' in asset.props && typeof asset.props.name === 'string' ? asset.props.name : ''
	const label =
		(typeof meta.boardName === 'string' && meta.boardName.trim()) ||
		(current.type === 'board-link'
			? current.props.title || current.props.url
			: (meta.boardFileName as string) ||
				(current.type === 'image' ? current.props.altText : '') ||
				assetName ||
				current.type)

	const handleGrabStill = async () => {
		const videoEl = document.querySelector<HTMLVideoElement>('.board-focus-stage video')
		if (!videoEl || current.type !== 'video') return
		const ok = await grabVideoStillToCanvas(editor, current, videoEl)
		setStatusMsg(ok ? 'Still frame added to canvas' : 'Could not capture frame')
		setTimeout(() => setStatusMsg(''), 2200)
	}

	const handleDownload = async () => {
		const ok = await downloadShapeOriginal(editor, current)
		if (!ok) {
			setStatusMsg('Original file unavailable')
			setTimeout(() => setStatusMsg(''), 2200)
		}
	}

	return (
		<div className="board-focus-overlay" role="dialog" aria-modal="true" aria-label="Focus view">
			<header className="board-focus-header">
				<div className="board-focus-title">
					<span className="board-focus-counter">{index + 1} / {items.length}</span>
					<strong>{label}</strong>
					{tags.length > 0 && (
						<span className="board-focus-tags">
							<Tag size={13} /> {tags.join(', ')}
						</span>
					)}
				</div>
				<div className="board-focus-actions">
					{statusMsg && <span className="board-focus-status">{statusMsg}</span>}
					{current.type === 'video' && (
						<button type="button" onClick={() => void handleGrabStill()} title="Grab a still frame onto canvas">
							<Camera size={16} /> Grab still
						</button>
					)}
					{current.type === 'image' && (
						<button type="button" onClick={() => setZoomed((z) => !z)} title={zoomed ? 'Fit to screen' : 'Zoom 100%'}>
							{zoomed ? <Minimize2 size={16} /> : <Maximize2 size={16} />} {zoomed ? 'Fit' : '100%'}
						</button>
					)}
					{(current.type === 'image' || current.type === 'video') && (
						<button type="button" onClick={() => void handleDownload()} title="Download original file">
							<Download size={16} /> Original
						</button>
					)}
					<button type="button" className="board-focus-close" onClick={onClose} aria-label="Close focus view" title="Close (Esc)">
						<X size={18} />
					</button>
				</div>
			</header>

			<div className="board-focus-stage" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
				{items.length > 1 && (
					<button
						type="button"
						className="board-focus-nav prev"
						aria-label="Previous item"
						onClick={() => setIndex((i) => (i - 1 + items.length) % items.length)}
					>
						<ChevronLeft size={28} />
					</button>
				)}

				<div className={`board-focus-content ${zoomed ? 'is-zoomed' : ''}`}>
					{current.type === 'image' && resolvedUrl && (
						<img src={resolvedUrl} alt={label} onClick={() => setZoomed((z) => !z)} />
					)}
					{current.type === 'video' && resolvedUrl && (
						<video
							src={resolvedUrl}
							controls
							autoPlay={false}
							loop
							onLoadedMetadata={(e) => {
								const saved = getSavedVideoTime(current)
								if (saved > 0.001) {
									const dur = Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0 ? e.currentTarget.duration : saved
									e.currentTarget.currentTime = Math.min(saved, Math.max(0, dur - 0.002))
								}
							}}
							onPause={(e) => {
								const t = e.currentTarget.currentTime
								persistVideoTime(editor, current.id, t)
								const token = current.id.split(':')[1]
								const canvasVideo = editor.getContainer().querySelector<HTMLVideoElement>(`.tl-video-shape-${CSS.escape(token)}`)
								if (canvasVideo && canvasVideo.readyState >= 1) canvasVideo.currentTime = t
							}}
							onSeeked={(e) => {
								if (!e.currentTarget.paused) return
								const t = e.currentTarget.currentTime
								persistVideoTime(editor, current.id, t)
								const token = current.id.split(':')[1]
								const canvasVideo = editor.getContainer().querySelector<HTMLVideoElement>(`.tl-video-shape-${CSS.escape(token)}`)
								if (canvasVideo && canvasVideo.readyState >= 1) canvasVideo.currentTime = t
							}}
						/>
					)}
					{current.type === 'board-link' && (
						safeEmbedUrl(current.props.embedUrl) ? (
							<iframe
								src={safeEmbedUrl(current.props.embedUrl)}
								title={current.props.title}
								className="board-focus-iframe"
								sandbox={EMBED_SANDBOX}
								allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
								allowFullScreen
							/>
						) : (
							<div className="board-focus-link-card">
								<h3>{current.props.title}</h3>
								<p>{current.props.description || current.props.siteName}</p>
								{safeLinkUrl(current.props.url) && (
									<a href={safeLinkUrl(current.props.url)} target="_blank" rel="noreferrer">{current.props.url}</a>
								)}
							</div>
						)
					)}
				</div>

				{items.length > 1 && (
					<button
						type="button"
						className="board-focus-nav next"
						aria-label="Next item"
						onClick={() => setIndex((i) => (i + 1) % items.length)}
					>
						<ChevronRight size={28} />
					</button>
				)}
			</div>
		</div>
	)
}
