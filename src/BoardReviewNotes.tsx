import type { ReactNode } from 'react'
import type { Editor } from 'tldraw'
import { BoardVideoReviewWorkspace } from './BoardVideoReviewWorkspace'

export function BoardReviewNotes({ editor, fallback }: { editor: Editor; fallback: ReactNode }) {
	return <>{fallback}<BoardVideoReviewWorkspace editor={editor} /></>
}
