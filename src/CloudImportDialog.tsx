// Phase 3 Rich Links/YouTube + Phase 4 More Embeds + Phase 5 Cloud URL Imports (Dropbox, Google Drive, direct media URLs).
import { useState } from 'react'
import { AssetRecordType, createShapeId, type Editor } from 'tldraw'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { fetchLinkMetadata, parseLinkEmbed } from './BoardLinkCardShape'
import { Link2 } from 'lucide-react'

function rewriteCloudUrl(raw: string): string {
	const url = raw.trim()
	try {
		const parsed = new URL(url)
		// Dropbox shared link -> direct download
		if (parsed.hostname.endsWith('dropbox.com')) {
			parsed.searchParams.delete('dl')
			parsed.searchParams.set('raw', '1')
			return parsed.toString()
		}
		// Google Drive file share -> direct download
		if (parsed.hostname === 'drive.google.com') {
			const match = parsed.pathname.match(/\/file\/d\/([^/]+)/)
			if (match) return `https://drive.google.com/uc?export=download&id=${match[1]}`
		}
	} catch {
		// keep as-is
	}
	return url
}

function looksLikeDirectMedia(url: string): boolean {
	return /\.(jpe?g|png|webp|gif|avif|svg|mp4|m4v|webm|mov)(\?.*)?$/i.test(url) ||
		/dropbox\.com|drive\.google\.com\/uc/i.test(url)
}

export function CloudImportDialog({
	editor,
	open,
	onOpenChange,
}: {
	editor: Editor
	open: boolean
	onOpenChange: (open: boolean) => void
}) {
	const [input, setInput] = useState('')
	const [busy, setBusy] = useState(false)
	const [status, setStatus] = useState('')

	const handleImport = async () => {
		const lines = input
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean)
		if (!lines.length || busy) return
		setBusy(true)
		setStatus(`Processing ${lines.length} URL${lines.length === 1 ? '' : 's'}…`)
		const center = editor.getViewportPageBounds().center
		let added = 0
		let failed = 0

		editor.markHistoryStoppingPoint('Import links & cloud media')

		for (let i = 0; i < lines.length; i++) {
			const raw = lines[i]
			const col = i % 3
			const row = Math.floor(i / 3)
			const x = center.x - 240 + col * 420
			const y = center.y - 160 + row * 340

			const embed = parseLinkEmbed(raw)
			if (embed.provider !== 'link') {
				const shapeId = createShapeId()
				editor.createShapes([
					{
						id: shapeId,
						type: 'board-link',
						x,
						y,
						props: {
							w: embed.defaultW,
							h: embed.defaultH,
							url: embed.url,
							title: embed.title,
							description: '',
							siteName: embed.siteName,
							thumbnailUrl: embed.thumbnailUrl,
							provider: embed.provider,
							embedUrl: embed.embedUrl,
						},
					} as never,
				])
				added++
				// Asynchronously enrich title/thumbnail via oEmbed without blocking placement.
				void fetchLinkMetadata(embed.url, embed.provider).then((meta) => {
					if (!editor.getShape(shapeId)) return
					if (meta.title || meta.description || meta.thumbnailUrl || meta.siteName) {
						const current = editor.getShape(shapeId) as { props: { w: number; h: number } } | undefined
						// A plain link card that gains a preview image grows to show it above the text.
						const growForImage = embed.provider === 'link' && Boolean(meta.thumbnailUrl) && current !== undefined && current.props.h < 200
						editor.updateShape({
							id: shapeId,
							type: 'board-link',
							props: {
								...(meta.title ? { title: meta.title } : {}),
								...(meta.description ? { description: meta.description } : {}),
								...(meta.thumbnailUrl ? { thumbnailUrl: meta.thumbnailUrl } : {}),
								...(meta.siteName ? { siteName: meta.siteName } : {}),
								...(growForImage && current ? { h: Math.round(current.props.w * 0.52) + 132 } : {}),
							},
						} as never)
					}
				})
				continue
			}

			// Try direct cloud/image download if it looks like media or Dropbox/Drive link.
			const fetchUrl = rewriteCloudUrl(raw)
			if (looksLikeDirectMedia(fetchUrl)) {
				try {
					const res = await fetch(fetchUrl)
					if (res.ok) {
						const blob = await res.blob()
						if (blob.type.startsWith('image/')) {
							const dataUrl = await new Promise<string>((resolve) => {
								const reader = new FileReader()
								reader.onload = () => resolve(String(reader.result ?? ''))
								reader.readAsDataURL(blob)
							})
							const bmp = await createImageBitmap(blob)
							const w = bmp.width
							const h = bmp.height
							bmp.close()
							const assetId = AssetRecordType.createId()
							const name = raw.split('/').pop()?.split('?')[0] || 'cloud-image'
							editor.createAssets([
								{
									id: assetId,
									type: 'image',
									typeName: 'asset',
									props: { name, src: dataUrl, w, h, mimeType: blob.type, isAnimated: blob.type === 'image/gif' },
									meta: {},
								},
							])
							const scale = Math.min(1, 380 / Math.max(w, h, 1))
							editor.createShapes([
								{
									id: createShapeId(),
									type: 'image',
									x,
									y,
									props: { assetId, w: Math.round(w * scale), h: Math.round(h * scale), altText: name, playing: false },
									meta: { boardFileName: name, boardImportedAt: new Date().toISOString() },
								},
							])
							added++
							continue
						}
					}
				} catch {
					// Fall back to rich link card if CORS blocks direct fetch
				}
			}

			// Fallback: create a rich link card
			try {
				editor.createShapes([
					{
						id: createShapeId(),
						type: 'board-link',
						x,
						y,
						props: {
							w: embed.defaultW,
							h: embed.defaultH,
							url: embed.url,
							title: embed.title,
							description: '',
							siteName: embed.siteName,
							thumbnailUrl: embed.thumbnailUrl,
							provider: 'link',
							embedUrl: '',
						},
					} as never,
				])
				added++
			} catch {
				failed++
			}
		}

		setBusy(false)
		setStatus(`Added ${added} item${added === 1 ? '' : 's'}${failed ? ` (${failed} failed)` : ''}.`)
		if (added > 0 && failed === 0) {
			setInput('')
			onOpenChange(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="x4-dialog">
				<div className="x4-dlg-hd"><DialogTitle>Add links</DialogTitle></div>
				<DialogDescription className="x4-dlg-sub">
					One URL per line. Videos, Figma, Loom and Spotify become playable cards; Dropbox, Drive and direct image links come in as images; anything else as a link card.
				</DialogDescription>
				<label className="x4-dlg-body x4-dlg-label">
					<span>Links</span>
					<textarea
						className="x4-input is-area"
						rows={5}
						value={input}
						onChange={(e) => setInput(e.target.value)}
						onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); void handleImport() } }}
						placeholder={'https://www.youtube.com/watch?v=…\nhttps://www.figma.com/design/…\nhttps://www.dropbox.com/s/…'}
						spellCheck={false}
						autoFocus
					/>
				</label>
				<div className="x4-dlg-ft">
					<small className="x4-dlg-note" role="status">{status || <><Link2 size={13} aria-hidden />Placed in the middle of your view</>}</small>
					<button className="x4-btn is-sm" type="button" onClick={() => onOpenChange(false)}>Cancel</button>
					<button className="x4-btn is-sm is-primary" type="button" disabled={busy || !input.trim()} onClick={() => void handleImport()}>
						{busy ? 'Adding…' : 'Add to board'}
					</button>
				</div>
			</DialogContent>
		</Dialog>
	)
}
