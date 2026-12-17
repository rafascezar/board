import { useEffect, useState } from 'react'
import type { Editor } from 'tldraw'
import { Plus, RotateCcw } from 'lucide-react'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import {
	AUTO_VERSION_INTERVAL_MS,
	MAX_VERSIONS,
	compareVersion,
	listVersions,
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

export function VersionHistoryDialog({ editor, boardId, open, onOpenChange }: { editor: Editor | null; boardId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
	const [versions, setVersions] = useState<BoardVersionSummary[] | null>(null)
	const [busy, setBusy] = useState<string | null>(null)
	const [message, setMessage] = useState('')
	const [name, setName] = useState('')
	const [selected, setSelected] = useState<string | null>(null)
	const current = versions?.find(version => version.id === selected)

	const refresh = () => listVersions(boardId).then(setVersions).catch(() => setVersions([]))
	useEffect(() => {
		if (!open) return
		setMessage('')
		setSelected(null)
		setName('')
		void refresh()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, boardId])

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
			<DialogContent className="whiteboard-dialog board-versions-dialog">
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
								onClick={() => { setSelected(version.id); setMessage('') }}>
								<strong>{version.name || formatWhen(version.createdAt)}</strong>
								<span>{version.name ? `${formatWhen(version.createdAt)} · ` : ''}{REASON_LABEL[version.reason]} · {version.shapeCount} {version.shapeCount === 1 ? 'item' : 'items'}{index === 0 ? ' · Latest' : ''}</span>
							</button>
						</li>
					))}
				</ol>
				{current && <footer className="board-history-actions">
					<Button variant="outline" type="button" disabled={!editor || busy !== null} onClick={() => void compare()}>Compare with now</Button>
					<Button type="button" disabled={!editor || busy !== null} onClick={() => void restore(current)}><RotateCcw size={14} />{busy === current.id ? 'Restoring…' : 'Restore this version'}</Button>
				</footer>}
			</DialogContent>
		</Dialog>
	)
}
