import { useState } from 'react'
import { Check, MessageSquarePlus, Pencil, X } from 'lucide-react'
import { useValue, type Editor, type TLVideoShape } from 'tldraw'
import { reviewingVideoAtom } from './boardMediaState'
import { formatTimecode, getReview, getReviewPlayer, toggleNoteDone } from './boardVideoReview'

export function BoardReviewNotes({ editor, fallback }: { editor: Editor; fallback: React.ReactNode }) {
	const target = useValue(reviewingVideoAtom)
	const shape = useValue('review notes video', () => target?.editor === editor ? editor.getShape(target.id) : undefined, [editor, target])
	if (shape?.type !== 'video') return fallback
	return <ReviewNotes key={shape.id} editor={editor} shape={shape} />
}

function ReviewNotes({ editor, shape }: { editor: Editor; shape: TLVideoShape }) {
	const [onlyOpen, setOnlyOpen] = useState(false)
	const player = getReviewPlayer(shape.id)
	const review = getReview(shape)
	const readOnly = useValue('review notes read only', () => editor.getIsReadonly() || editor.isShapeOrAncestorLocked(shape), [editor, shape])
	const notes = onlyOpen ? review.notes.filter(note => !note.done) : review.notes
	return <aside className="board-side-panel board-review-notes" aria-label="Video notes">
		<header className="board-side-panel-header">
			<strong>Notes <small>{review.notes.length}</small></strong>
			<button type="button" className="board-side-close" aria-label="Close video review" onClick={() => reviewingVideoAtom.set(null)}><X size={16} /></button>
		</header>
		<div className="board-side-body">
			<div className="board-layer-filters" role="group" aria-label="Note filter">
				<button type="button" className={!onlyOpen ? 'is-active' : ''} aria-pressed={!onlyOpen} onClick={() => setOnlyOpen(false)}>All</button>
				<button type="button" className={onlyOpen ? 'is-active' : ''} aria-pressed={onlyOpen} onClick={() => setOnlyOpen(true)}>Open {review.notes.filter(note => !note.done).length}</button>
			</div>
			<ul className="board-review-note-list">
				{notes.map(note => <li key={note.id} data-resolved={!!note.done}>
					<button type="button" className="board-review-note-jump" onClick={() => getReviewPlayer(shape.id)?.seek(note.t)}>
						<time>{formatTimecode(note.t, player?.fps() ?? 30)}</time>
						<span>{note.strokes?.length ? <Pencil size={12} aria-label="Drawing" /> : null}{note.text || 'Drawing'}</span>
					</button>
					{!readOnly && <button type="button" className="board-side-close" aria-label={note.done ? 'Reopen frame note' : 'Resolve frame note'}
						onClick={() => toggleNoteDone(editor, shape, note.id)}><Check size={15} /></button>}
				</li>)}
				{!notes.length && <li className="board-side-empty">{onlyOpen ? 'No open notes.' : 'No notes on this clip.'}</li>}
			</ul>
		</div>
		{!readOnly && <button type="button" className="board-review-add-note"
			onClick={() => getReviewPlayer(shape.id)?.compose()}><MessageSquarePlus size={15} /> Add frame note <kbd>M</kbd></button>}
	</aside>
}
