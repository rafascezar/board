// Version history (Explo_04): a drawer over the live board lists saved versions by day; picking one shows it
// full-bleed in place of the board (read only), with a banner to compare, restore or go back.
import { Fragment, useEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties } from 'react'
import { Tldraw, useValue, type Editor, type TLAssetId, type TLAssetStore, type TLStoreSnapshot } from 'tldraw'
import { HardDrive, History, Plus, X } from 'lucide-react'
import {
	AUTO_VERSION_INTERVAL_MS,
	MAX_VERSIONS,
	compareVersion,
	exportVersionForCloud,
	importCloudVersionLocally,
	listVersions,
	readVersionPreview,
	restoreVersion,
	saveVersion,
	type BoardVersionSummary,
	type CloudVersionPayload,
	type VersionReason,
} from './boardVersions'
import { getLazyAssetMap } from './lazyMedia'
import { listCloudNamedVersions, pullCloudNamedVersion, pushCloudNamedVersion } from './workspaceSync'

/** Saves a version every 10 minutes while the board is being edited, and when the tab is hidden. */
export function useAutoVersions(editor: Editor | null, boardId: string | undefined) {
	useEffect(() => {
		if (!editor || !boardId) return
		let dirty = false
		let lastSaved = Date.now()
		let saving = false
		const save = () => {
			if (!dirty || saving) return
			saving = true
			dirty = false
			void saveVersion(editor, boardId, 'auto')
				.then(() => { lastSaved = Date.now() })
				.catch((error: unknown) => { dirty = true; console.warn('Could not save a board version:', error) })
				.finally(() => { saving = false })
		}
		const stopListening = editor.store.listen(() => { dirty = true }, { source: 'user', scope: 'document' })
		const timer = window.setInterval(() => { if (Date.now() - lastSaved >= AUTO_VERSION_INTERVAL_MS) save() }, 30_000)
		const onHide = () => { if (document.visibilityState === 'hidden') save() }
		document.addEventListener('visibilitychange', onHide)
		return () => {
			stopListening()
			window.clearInterval(timer)
			document.removeEventListener('visibilitychange', onHide)
		}
	}, [editor, boardId])
}

const REASON_LABEL: Record<VersionReason, string> = {
	opened: 'Opened',
	auto: 'Autosave',
	manual: 'Saved by you',
	'before-restore': 'Before a restore',
}

const clock = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
function dayLabel(time: number) {
	const date = new Date(time)
	const today = new Date()
	const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
	if (date.toDateString() === today.toDateString()) return 'Today'
	if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
	return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}
const formatWhen = (time: number) => `${dayLabel(time)}, ${clock(time)}`
const items = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'item' : 'items'}`

function rowText(version: BoardVersionSummary) {
	if (version.name) return { title: version.name, detail: `${version.reason === 'manual' ? 'Saved by you' : REASON_LABEL[version.reason]} · ${items(version.shapeCount)}` }
	if (version.summary) return { title: version.summary, detail: version.detail ?? items(version.shapeCount) }
	return { title: REASON_LABEL[version.reason], detail: items(version.shapeCount) }
}

export function VersionHistoryPanel(props: {
	editor: Editor | null; boardId: string; open: boolean; onOpenChange: (open: boolean) => void
	shapeUtils: ComponentProps<typeof Tldraw>['shapeUtils']; licenseKey?: string; background: string
	cloudBoardId?: string; persistenceKey?: string; onRestored?: () => void
}) {
	return props.open ? <HistoryOverlay key={props.boardId} {...props} /> : null
}

function HistoryOverlay({ editor, boardId, onOpenChange, shapeUtils, licenseKey, background, cloudBoardId, persistenceKey, onRestored }: {
	editor: Editor | null; boardId: string; onOpenChange: (open: boolean) => void
	shapeUtils: ComponentProps<typeof Tldraw>['shapeUtils']; licenseKey?: string; background: string
	cloudBoardId?: string; persistenceKey?: string; onRestored?: () => void
}) {
	const [versions, setVersions] = useState<BoardVersionSummary[] | null>(null)
	const [busy, setBusy] = useState<string | null>(null)
	const [message, setMessage] = useState('')
	const [naming, setNaming] = useState(false)
	const [name, setName] = useState('')
	// null = the live board ("now").
	const [selected, setSelected] = useState<string | null>(null)
	const [preview, setPreview] = useState<{ id: string; snapshot: TLStoreSnapshot } | null>(null)
	const [previewError, setPreviewError] = useState('')
	const [compare, setCompare] = useState<{ id: string; added: number; changed: number; removed: number } | null>(null)
	const listRef = useRef<HTMLOListElement>(null)
	const current = versions?.find(version => version.id === selected)
	const activePreview = preview?.id === selected ? preview : null
	const compareOn = compare?.id === selected

	const refresh = () => listVersions(boardId).then(setVersions).catch(() => setVersions([]))
	useEffect(() => {
		let active = true
		void refresh()
		if (cloudBoardId) {
			void (async () => {
				try {
					const [local, remote] = await Promise.all([
						listVersions(boardId),
						listCloudNamedVersions(cloudBoardId),
					])
					const localIds = new Set(local.map((v) => v.id))
					let importedAny = false
					for (const summary of remote) {
						if (!active || localIds.has(summary.id)) continue
						const payload = await pullCloudNamedVersion(cloudBoardId, summary.id)
						const added = await importCloudVersionLocally(boardId, payload as CloudVersionPayload)
						if (added) importedAny = true
					}
					if (active && importedAny) await refresh()
				} catch {
					// Cloud named versions sync best-effort; local history always works offline.
				}
			})()
		}
		return () => { active = false }
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [boardId, cloudBoardId])
	useEffect(() => {
		if (!selected) return
		let active = true
		setPreviewError('')
		void readVersionPreview(boardId, selected).then(snapshot => {
			if (active) setPreview({ id: selected, snapshot })
		}, error => {
			if (active) setPreviewError(error instanceof Error ? error.message : 'Could not read this version.')
		})
		return () => { active = false }
	}, [boardId, selected])

	// Esc steps back (version → now → closed); ↑/↓ walk the list.
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]')) return
			if (event.key === 'Escape') {
				event.preventDefault()
				event.stopPropagation()
				if (selected) setSelected(null)
				else onOpenChange(false)
			} else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && versions?.length && !busy) {
				event.preventDefault()
				event.stopPropagation()
				const ids = [null, ...versions.map(version => version.id)]
				const index = Math.max(0, Math.min(ids.length - 1, ids.indexOf(selected) + (event.key === 'ArrowDown' ? 1 : -1)))
				setSelected(ids[index])
				setMessage('')
			}
		}
		window.addEventListener('keydown', onKey, true)
		return () => window.removeEventListener('keydown', onKey, true)
	}, [selected, versions, busy, onOpenChange])
	useEffect(() => {
		listRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
	}, [selected])

	const saveNamed = async () => {
		if (!editor || !name.trim()) return
		setBusy('save')
		try {
			const saved = await saveVersion(editor, boardId, 'manual', true, name)
			setName('')
			setNaming(false)
			setMessage('Version named.')
			await refresh()
			if (saved && cloudBoardId && persistenceKey) {
				const payload = await exportVersionForCloud(boardId, saved.id, getLazyAssetMap(persistenceKey))
				if (payload) {
					void pushCloudNamedVersion(cloudBoardId, saved.id, payload)
						.then(() => setMessage('Named version saved & synced to cloud.'))
						.catch(() => undefined)
				}
			}
		} catch (error) {
			setMessage(error instanceof Error ? error.message : 'Could not save a version.')
		} finally {
			setBusy(null)
		}
	}

	const toggleCompare = async () => {
		if (!editor || !current) return
		if (compareOn) { setCompare(null); return }
		setBusy('compare')
		try {
			const change = await compareVersion(editor, boardId, current.id)
			setCompare({ id: current.id, ...change })
		} catch (error) {
			setMessage(error instanceof Error ? error.message : 'Could not compare versions.')
		} finally {
			setBusy(null)
		}
	}

	const restore = async (version: BoardVersionSummary) => {
		if (!editor) return
		setBusy(version.id)
		try {
			await restoreVersion(editor, boardId, version.id)
			onRestored?.()
			setSelected(null)
			setCompare(null)
			setMessage(`Restored ${formatWhen(version.createdAt)}. The board as it was is saved as “Before a restore”.`)
			await refresh()
		} catch (error) {
			setMessage(error instanceof Error ? error.message : 'Could not restore that version.')
		} finally {
			setBusy(null)
		}
	}

	const select = (id: string | null) => { setSelected(id); setMessage('') }
	const latest = versions?.[0]
	let lastDay = ''

	return <div className="x4-history" style={{ '--board-background': background } as CSSProperties}>
		{selected && <section className="x4-history-stage" aria-label="Saved version (read only)">
			{editor && activePreview
				? <HistoryCanvas key={activePreview.id} editor={editor} snapshot={activePreview.snapshot} shapeUtils={shapeUtils} licenseKey={licenseKey} compare={compareOn} />
				: <span className="x4-history-loading" role="status">{previewError || 'Opening saved version…'}</span>}
		</section>}

		{current && <div className="x4-history-banner" role="toolbar" aria-label="Viewing a saved version">
			<span className="x4-history-banner-label"><History size={15} aria-hidden />Viewing <small>{current.name ? `${current.name} · ` : ''}{formatWhen(current.createdAt)}</small>
				{compareOn && compare && <small className="x4-history-diff">· {compare.added} added, {compare.changed} changed, {compare.removed} removed since</small>}</span>
			<span className="x4-vsep" />
			<button type="button" className="x4-tb" aria-pressed={compareOn} disabled={!editor || busy !== null} onClick={() => void toggleCompare()}>Compare with now</button>
			<button type="button" className="x4-btn is-primary is-sm" disabled={!editor || busy !== null} onClick={() => void restore(current)}>{busy === current.id ? 'Restoring…' : 'Restore this version'}</button>
			<button type="button" className="x4-tb" onClick={() => onOpenChange(false)}>Done</button>
		</div>}

		<aside className="x4-history-panel" aria-label="History">
			<div className="x4-history-top">
				<b>History</b>
				<button type="button" className="x4-btn is-xs" aria-expanded={naming} disabled={!editor || busy !== null} onClick={() => setNaming(open => !open)}><Plus size={14} />Name version</button>
				<button type="button" className="x4-ib is-28" aria-label="Close history" title="Close" onClick={() => onOpenChange(false)}><X size={16} /></button>
			</div>
			{naming && <form className="x4-history-name" onSubmit={event => { event.preventDefault(); void saveNamed() }}>
				<input className="x4-field" aria-label="Version name" placeholder="Name this moment, e.g. Before client review" value={name} maxLength={80} autoFocus
					onChange={event => setName(event.target.value)}
					onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setNaming(false); setName('') } }} />
				<button type="submit" className="x4-btn is-primary is-xs" disabled={!name.trim() || busy !== null}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
			</form>}
			<ol className="x4-history-list" ref={listRef} aria-label="Saved versions">
				{versions === null && <li className="x4-history-empty">Loading…</li>}
				{versions !== null && <>
					<li className="x4-history-day">Today</li>
					<li><button type="button" className="x4-version is-now" aria-current={selected === null} onClick={() => select(null)}>
						<span className="x4-version-time">now</span>
						<span className="x4-version-copy"><b>Current</b><small>{latest ? rowText(latest).title : 'No saved versions yet'}</small></span>
						<VersionThumb editor={editor} assetId={latest?.thumbAssetId} />
					</button></li>
				</>}
				{versions?.map((version) => {
					const day = dayLabel(version.createdAt)
					const header = day !== lastDay && !(day === 'Today' && lastDay === '') ? day : null
					lastDay = day
					const text = rowText(version)
					return <Fragment key={version.id}>
						{header && <li className="x4-history-day">{header}</li>}
						<li><button type="button" className={`x4-version${version.name ? ' is-named' : ''}`} aria-current={selected === version.id} disabled={busy !== null && busy !== 'compare'}
							title={formatWhen(version.createdAt)} onClick={() => select(version.id)}>
							<span className="x4-version-time">{clock(version.createdAt)}</span>
							<span className="x4-version-copy"><b>{text.title}</b><small>{text.detail}</small></span>
							<VersionThumb editor={editor} assetId={version.thumbAssetId} />
						</button></li>
					</Fragment>
				})}
			</ol>
			<div className="x4-history-foot" role="status">
				<HardDrive size={14} aria-hidden />{message || `Saved on this device · the latest ${MAX_VERSIONS} versions are kept`}
			</div>
		</aside>
	</div>
}

/** 40×30 picture of a version: an image that changed in it, or the board's largest image. */
function VersionThumb({ editor, assetId }: { editor: Editor | null; assetId?: string }) {
	const [url, setUrl] = useState<string | null>(null)
	useEffect(() => {
		setUrl(null)
		if (!editor || !assetId || !editor.getAsset(assetId as TLAssetId)) return
		let active = true
		void Promise.resolve(editor.resolveAssetUrl(assetId as TLAssetId, { screenScale: 0.1 }))
			.then(resolved => { if (active && resolved) setUrl(resolved) })
			.catch(() => undefined)
		return () => { active = false }
	}, [editor, assetId])
	return <span className="x4-version-thumb" aria-hidden="true">{url && <img src={url} alt="" draggable={false} />}</span>
}

function HistoryCanvas({ editor, snapshot, shapeUtils, licenseKey, compare }: {
	editor: Editor; snapshot: TLStoreSnapshot; shapeUtils: ComponentProps<typeof Tldraw>['shapeUtils']; licenseKey?: string; compare: boolean
}) {
	const [previewEditor, setPreviewEditor] = useState<Editor | null>(null)
	const assets = useMemo<TLAssetStore>(() => ({
		async upload() { throw new Error('History is read only') },
		resolve: (asset, context) => editor.store.props.assets.resolve(asset, context),
	}), [editor])
	const additions = useValue('history comparison layout', () => {
		if (!previewEditor || !compare) return []
		previewEditor.getCamera()
		const pageId = previewEditor.getCurrentPageId()
		if (pageId !== editor.getCurrentPageId()) return []
		return editor.getCurrentPageShapes().filter(shape => !(shape.id in snapshot.store) && shape.type !== 'group').slice(0, 200).flatMap(shape => {
			const bounds = editor.getShapePageBounds(shape)
			if (!bounds) return []
			const p = previewEditor.pageToViewport(bounds)
			const zoom = previewEditor.getZoomLevel()
			return [{ id: shape.id, x: p.x, y: p.y, w: bounds.w * zoom, h: bounds.h * zoom }]
		})
	}, [editor, snapshot, compare, previewEditor])
	return <div className="board-history-preview x4-history-preview">
		<Tldraw snapshot={snapshot} assets={assets} shapeUtils={shapeUtils} licenseKey={licenseKey} hideUi autoFocus={false}
			onMount={instance => {
				instance.updateInstanceState({ isReadonly: true })
				const page = editor.getCurrentPageId()
				if (instance.getPage(page)) instance.setCurrentPage(page)
				// Same view as the live board, so the version reads as the board itself, earlier.
				const bounds = instance.getCurrentPageBounds()
				const view = editor.getViewportPageBounds()
				if (bounds && view.collides(bounds)) instance.setCamera(editor.getCamera())
				else instance.zoomToFit()
				setPreviewEditor(instance)
			}} />
		{additions.length > 0 && <div className="board-history-ghosts x4-history-ghosts" aria-hidden="true">{additions.map(item =>
			<div key={item.id} style={{ left: item.x, top: item.y, width: item.w, height: item.h }}><span>Added later</span></div>)}</div>}
	</div>
}
