import { useRef } from 'react'
import { useValue, type Editor } from 'tldraw'
import { FolderOpen, Trash2 } from 'lucide-react'
import { findUnfinishedImports } from './folderImport'

// Shown when a board has placeholders left by an import that never finished (closed or reloaded
// mid-import, cancelled, or a file that failed). The files themselves are gone after a reload, so
// the person chooses them again — or drops the same folder — and they fill the placeholders in place.
export function UnfinishedImportBar({ editor, onFinish }: { editor: Editor; onFinish: (files: File[]) => void }) {
	const inputRef = useRef<HTMLInputElement>(null)
	const unfinished = useValue('unfinished imports', () => findUnfinishedImports(editor), [editor])
	if (!unfinished.length) return null
	const count = unfinished.length

	const remove = () => {
		editor.markHistoryStoppingPoint('Remove unfinished imports')
		editor.deleteShapes(unfinished)
	}

	return (
		<div className="board-folder-progress board-unfinished-import" role="status">
			<div className="board-folder-progress-top">
				<strong>{count === 1 ? '1 file didn’t finish importing' : `${count} files didn’t finish importing`}</strong>
			</div>
			<p>Choose the same files, or drop the folder again, to fill them in.</p>
			<div className="board-unfinished-import-actions">
				<button type="button" className="primary" onClick={() => inputRef.current?.click()}>
					<FolderOpen size={14} /> Choose files…
				</button>
				<button type="button" onClick={remove}>
					<Trash2 size={14} /> Remove placeholders
				</button>
			</div>
			<input
				ref={inputRef}
				type="file"
				multiple
				accept="image/*,video/*"
				hidden
				onChange={(event) => {
					const files = Array.from(event.target.files ?? [])
					event.target.value = ''
					if (files.length) onFinish(files)
				}}
			/>
		</div>
	)
}
