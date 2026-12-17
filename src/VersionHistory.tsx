import { useEffect, useMemo, useState, type ComponentProps } from 'react'
import { Tldraw, useValue, type Editor, type TLAssetStore, type TLStoreSnapshot } from 'tldraw'
import { Plus, RotateCcw } from 'lucide-react'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import {
	AUTO_VERSION_INTERVAL_MS,
	MAX_VERSIONS,
	compareVersion,
	listVersions,
	readVersionPreview,
	restoreVersion,
	saveVersion,
	type BoardVersionSummary,
	type VersionReason,
} from './boardVersions'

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

function formatWhen(time: number) {
	const date = new Date(time)
	const today = new Date()
	const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
	const clock = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
	if (date.toDateString() === today.toDateString()) return `Today, ${clock}`
	if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${clock}`
	return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' })}, ${clock}`
}

export function VersionHistoryDialog({ editor, boardId, open, onOpenChange, shapeUtils, licenseKey }: {
	editor: Editor | null; boardId: string; open: boolean; onOpenChange: (open: boolean) => void
	shapeUtils: ComponentProps<typeof Tldraw>['shapeUtils']; licenseKey?: string
}) {
	const [versions, setVersions] = useState<BoardVersionSummary[] | null>(null)
	const [busy, setBusy] = useState<string | null>(null)
	const [message, setMessage] = useState('')
	const [name, setName] = useState('')
	const [selected, setSelected] = useState<string | null>(null)
	const [preview, setPreview] = useState<{ id: string; snapshot: TLStoreSnapshot } | null>(null)
	const [previewError, setPreviewError] = useState('')
	const [compareOn, setCompareOn] = useState(false)
	const current = versions?.find(version => version.id === selected)
	const activePreview = preview?.id === selected ? preview : null

	const refresh = () => listVersions(boardId).then(setVersions).catch(() => setVersions([]))
	useEffect(() => {
		if (!open) return
		setMessage('')
		setSelected(null)
		setName('')
		void refresh()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, boardId])
	useEffect(() => {
		if (!open || !selected) return
		let active = true
		setPreviewError('')
		void readVersionPreview(boardId, selected).then(snapshot => {
			if (active) setPreview({ id: selected, snapshot })
		}, error => {
			if (active) setPreviewError(error instanceof Error ? error.message : 'Could not read this version.')
		})
		return () => { active = false }
	}, [open, boardId, selected])

	const saveNow = async () => {
		if (!editor) return
		setBusy('save')
		try {
			const saved = await saveVersion(editor, boardId, 'manual', true, name)
			setName('')
			setSelected(saved?.id ?? null)
			setMessage('Version saved.')
			await refresh()
		} catch (error) {
			setMessage(error instanceof Error ? error.message : 'Could not save a version.')
		} finally {
			setBusy(null)
		}
	}

	const compare = async () => {
		if (!editor || !current) return
		setBusy('compare')
		try {
			const change = await compareVersion(editor, boardId, current.id)
			setCompareOn(value => !value)
			setMessage(`${change.added} added · ${change.changed} changed · ${change.removed} removed since this version`)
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
			setMessage(`Restored the version from ${formatWhen(version.createdAt)}. The board as it was is saved at the top of this list.`)
			await refresh()
		} catch (error) {
			setMessage(error instanceof Error ? error.message : 'Could not restore that version.')
		} finally {
			setBusy(null)
		}
	}

	return (
		<Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next) }}>
			<DialogContent className="whiteboard-dialog board-versions-dialog board-history-workspace">
				<section className="board-history-stage" aria-label="Historical canvas">
					{current && editor && activePreview ? <HistoryCanvas key={activePreview.id} editor={editor} snapshot={activePreview.snapshot}
						shapeUtils={shapeUtils} licenseKey={licenseKey} compare={compareOn} />
						: <span role="status">{previewError || (current ? 'Opening saved canvas…' : 'Select a version to preview')}</span>}
					{current && <div className="board-history-banner">
						<span>Viewing <strong>{current.name || formatWhen(current.createdAt)}</strong></span>
						<Button variant="ghost" type="button" disabled={!editor || busy !== null} aria-pressed={compareOn} onClick={() => void compare()}>Compare with now</Button>
						<Button type="button" disabled={!editor || busy !== null} onClick={() => void restore(current)}><RotateCcw size={14} /> Restore this version</Button>
						<Button variant="ghost" type="button" disabled={busy !== null} onClick={() => onOpenChange(false)}>Done</Button>
					</div>}
				</section>
				<section className="board-history-drawer">
				<DialogTitle>History</DialogTitle>
				<DialogDescription>
					The latest {MAX_VERSIONS} versions stay on this device. Restoring saves the current board first.
				</DialogDescription>
				<form className="board-history-actions" onSubmit={event => { event.preventDefault(); void saveNow() }}>
					<input aria-label="Version name" placeholder="Name this version" value={name} maxLength={80} onChange={event => setName(event.target.value)} />
					<Button type="submit" disabled={!editor || busy !== null}><Plus size={15} />{busy === 'save' ? 'Saving…' : 'Save'}</Button>
				</form>
				{message && <p role="status">{message}</p>}
				<ol className="board-versions-list" aria-label="Saved versions">
					{versions === null && <li className="board-versions-empty">Loading…</li>}
					{versions?.length === 0 && <li className="board-versions-empty">No versions yet.</li>}
					{versions?.map((version, index) => (
						<li key={version.id}>
							<button type="button" className="board-history-row" aria-pressed={selected === version.id} disabled={busy !== null}
								onClick={() => { setSelected(version.id); setMessage(''); setCompareOn(false) }}>
								<strong>{version.name || formatWhen(version.createdAt)}</strong>
								<span>{version.name ? `${formatWhen(version.createdAt)} · ` : ''}{REASON_LABEL[version.reason]} · {version.shapeCount} {version.shapeCount === 1 ? 'item' : 'items'}{index === 0 ? ' · Latest' : ''}</span>
							</button>
						</li>
					))}
				</ol>
				</section>
			</DialogContent>
		</Dialog>
	)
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
	return <div className="board-history-preview">
		<Tldraw snapshot={snapshot} assets={assets} shapeUtils={shapeUtils} licenseKey={licenseKey} hideUi autoFocus={false}
			onMount={instance => {
				instance.updateInstanceState({ isReadonly: true })
				const page = editor.getCurrentPageId()
				if (instance.getPage(page)) instance.setCurrentPage(page)
				instance.zoomToFit()
				setPreviewEditor(instance)
			}} />
		{additions.length > 0 && <div className="board-history-ghosts" aria-hidden="true">{additions.map(item =>
			<div key={item.id} style={{ left: item.x, top: item.y, width: item.w, height: item.h }}><span>Added later</span></div>)}</div>}
	</div>
}
