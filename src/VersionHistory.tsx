import { useEffect, useState } from 'react'
import type { Editor } from 'tldraw'
import { History, RotateCcw } from 'lucide-react'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import {
	AUTO_VERSION_INTERVAL_MS,
	MAX_VERSIONS,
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

	const refresh = () => listVersions(boardId).then(setVersions).catch(() => setVersions([]))
	useEffect(() => {
		if (!open) return
		setMessage('')
		void refresh()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, boardId])

	const saveNow = async () => {
		if (!editor) return
		setBusy('save')
		try {
			await saveVersion(editor, boardId, 'manual', true)
			setMessage('Version saved.')
			await refresh()
		} catch (error) {
			setMessage(error instanceof Error ? error.message : 'Could not save a version.')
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
			<DialogContent className="miro-modal whiteboard-dialog board-versions-dialog">
				<div className="modal-icon"><History size={20} /></div>
				<DialogTitle>Version history</DialogTitle>
				<DialogDescription>
					Board saves a version when you open it and every 10 minutes while you edit, keeping the last {MAX_VERSIONS}. Restoring saves the current board first, so you can always go back.
				</DialogDescription>
				<Button className="dialog-action" type="button" disabled={!editor || busy !== null} onClick={saveNow}>
					{busy === 'save' ? 'Saving…' : 'Save version now'}
				</Button>
				{message && <p role="status">{message}</p>}
				<ol className="board-versions-list" aria-label="Saved versions">
					{versions === null && <li className="board-versions-empty">Loading…</li>}
					{versions?.length === 0 && <li className="board-versions-empty">No versions yet.</li>}
					{versions?.map((version, index) => (
						<li key={version.id}>
							<div>
								<strong>{formatWhen(version.createdAt)}</strong>
								<span>
									{REASON_LABEL[version.reason]} · {version.shapeCount} {version.shapeCount === 1 ? 'item' : 'items'}
									{version.pageCount > 1 ? ` · ${version.pageCount} pages` : ''}
									{index === 0 ? ' · Latest' : ''}
								</span>
							</div>
							<Button variant="ghost" size="sm" type="button" disabled={!editor || busy !== null} onClick={() => void restore(version)} aria-label={`Restore version from ${formatWhen(version.createdAt)}`}>
								<RotateCcw size={14} />{busy === version.id ? 'Restoring…' : 'Restore'}
							</Button>
						</li>
					))}
				</ol>
			</DialogContent>
		</Dialog>
	)
}
