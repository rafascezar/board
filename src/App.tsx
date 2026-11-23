import { Excalidraw } from '@excalidraw/excalidraw'
import type { AppState, BinaryFiles } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { useMemo, useRef, useState } from 'react'
import { createBoardDocument, loadBoardDocument, saveBoardDocument } from './boardDocument'

const SAVE_DELAY_MS = 350

type MiroItem = { type?: string }
type MiroPage = { data?: MiroItem[]; cursor?: string }

function getMiroBoardId(value: string) {
	const match = value.match(/\/board\/([^/?#]+)/)
	if (match) return decodeURIComponent(match[1])
	return value.trim()
}

function App() {
	const initialDocument = useMemo(() => loadBoardDocument(), [])
	const saveTimer = useRef<number | undefined>(undefined)
	const [showMiroImport, setShowMiroImport] = useState(false)
	const [miroToken, setMiroToken] = useState('')
	const [miroBoard, setMiroBoard] = useState('https://miro.com/app/board/uXjVEMnc8nQ=/')
	const [miroStatus, setMiroStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
	const [miroMessage, setMiroMessage] = useState('')
	const handleChange = (
		elements: readonly ExcalidrawElement[],
		appState: AppState,
		files: BinaryFiles,
	) => {
		window.clearTimeout(saveTimer.current)
		saveTimer.current = window.setTimeout(() => {
			saveBoardDocument(createBoardDocument(elements, appState, files))
		}, SAVE_DELAY_MS)
	}

	const analyzeMiroBoard = async () => {
		const boardId = getMiroBoardId(miroBoard)
		if (!boardId || !miroToken.trim()) {
			setMiroStatus('error')
			setMiroMessage('Enter the Miro board URL and a read-only access token.')
			return
		}

		setMiroStatus('loading')
		setMiroMessage('')

		try {
			const items: MiroItem[] = []
			let cursor = ''
			let pageCount = 0

			do {
				const query = new URLSearchParams({ limit: '50' })
				if (cursor) query.set('cursor', cursor)
				const response = await fetch(
					`https://api.miro.com/v2/boards/${encodeURIComponent(boardId)}/items?${query}`,
					{
						headers: {
							Accept: 'application/json',
							Authorization: `Bearer ${miroToken.trim()}`,
						},
					},
				)

				if (!response.ok) {
					throw new Error(
						response.status === 401 || response.status === 403
							? 'Miro rejected the token or it cannot read this board.'
							: `Miro API returned HTTP ${response.status}.`,
					)
				}

				const page = (await response.json()) as MiroPage
				items.push(...(page.data ?? []))
				cursor = page.cursor ?? ''
				pageCount += 1
			} while (cursor && pageCount < 100)

			const counts = items.reduce<Record<string, number>>((result, item) => {
				const type = item.type ?? 'unknown'
				result[type] = (result[type] ?? 0) + 1
				return result
			}, {})
			const breakdown = Object.entries(counts)
				.sort(([, a], [, b]) => b - a)
				.map(([type, count]) => `${type}: ${count}`)
				.join(' · ')

			setMiroStatus('done')
			setMiroMessage(`Found ${items.length} items. ${breakdown || 'No supported items returned.'}`)
		} catch (error) {
			setMiroStatus('error')
			setMiroMessage(error instanceof Error ? error.message : 'Unable to analyze the Miro board.')
		}
	}

	return (
		<main className="board-shell">
			<Excalidraw
				initialData={{
					elements: initialDocument.engine.elements,
					appState: {
						...initialDocument.engine.appState,
						currentItemRoughness: 0,
						currentItemFillStyle: 'solid',
						currentItemStrokeColor: '#1f2937',
						currentItemFontFamily: 2,
						viewBackgroundColor: '#f8fafc',
					},
					files: initialDocument.engine.files,
				}}
				langCode="pt-BR"
				name="Board"
				onChange={handleChange}
				renderTopRightUI={() => (
					<div className="top-actions">
						<button className="miro-button" type="button" onClick={() => setShowMiroImport(true)}>
							Analyze Miro board
						</button>
						<div className="save-status" role="status">
							<span className="save-dot saved" />
							Saved locally
						</div>
					</div>
				)}
				UIOptions={{
					canvasActions: {
						loadScene: false,
						saveToActiveFile: false,
						toggleTheme: false,
					},
				}}
			/>
			{showMiroImport && (
				<div className="modal-backdrop" role="presentation">
					<section className="miro-modal" role="dialog" aria-modal="true" aria-labelledby="miro-title">
						<div className="modal-heading">
							<div>
								<p className="eyebrow">Read-only test</p>
								<h1 id="miro-title">Analyze a Miro board</h1>
							</div>
							<button className="close-button" type="button" onClick={() => setShowMiroImport(false)} aria-label="Close">
								×
							</button>
						</div>
						<p className="modal-copy">
							The token stays in this browser tab only. Board does not save it or send it anywhere except Miro's API.
						</p>
						<label>
							Miro board URL
							<input value={miroBoard} onChange={(event) => setMiroBoard(event.target.value)} spellCheck={false} />
						</label>
						<label>
							Read-only access token
							<input
								type="password"
								value={miroToken}
								onChange={(event) => setMiroToken(event.target.value)}
								autoComplete="off"
								placeholder="Paste the token here, never in chat"
							/>
						</label>
						<button className="primary-button" type="button" onClick={analyzeMiroBoard} disabled={miroStatus === 'loading'}>
							{miroStatus === 'loading' ? 'Analyzing…' : 'Analyze board'}
						</button>
						{miroMessage && <p className={`analysis-result ${miroStatus}`}>{miroMessage}</p>}
					</section>
				</div>
			)}
		</main>
	)
}

export default App
