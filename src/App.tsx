import { useRef, useState } from 'react'
import { Tldraw, type Editor, type TLComponents } from 'tldraw'
import { importMiroItems, type MiroItem } from './miroImport'
import { BOARD_NAME } from './version'
import { createBoardMeta, loadBoards, saveBoards, type BoardMeta } from './boards'
import { BoardInspector } from './BoardInspector'
import { BoardMediaOverlay } from './BoardMediaOverlay'

const LICENSE_STORAGE_KEY = 'board.tldraw.license.v1'
const ACTIVE_BOARD_STORAGE_KEY = 'board.active-board.v1'
const MAX_MEDIA_SIZE = 100 * 1024 * 1024
const BOARD_COMPONENTS: TLComponents = { StylePanel: null, InFrontOfTheCanvas: BoardMediaOverlay }
type MiroPage = { data?: MiroItem[]; cursor?: string }

function getMiroBoardId(value: string) {
	const match = value.match(/\/board\/([^/?#]+)/)
	return match ? decodeURIComponent(match[1]) : value.trim()
}

function App() {
	const editorRef = useRef<Editor | null>(null)
	const editorListenerRef = useRef<null | (() => void)>(null)
	const [, setUiRevision] = useState(0)
	const [licenseKey, setLicenseKey] = useState(() => localStorage.getItem(LICENSE_STORAGE_KEY) ?? '')
	const [licenseDraft, setLicenseDraft] = useState('')
	const [showMiroImport, setShowMiroImport] = useState(false)
	const [miroToken, setMiroToken] = useState('')
	const [miroBoard, setMiroBoard] = useState('https://miro.com/app/board/uXjVEMnc8nQ=/')
	const [miroItems, setMiroItems] = useState<MiroItem[]>([])
	const [miroStatus, setMiroStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
	const [miroMessage, setMiroMessage] = useState('')
	const [boards, setBoards] = useState<BoardMeta[]>(loadBoards)
	const [activeBoardId, setActiveBoardId] = useState<string | null>(() => {
		const savedId = localStorage.getItem(ACTIVE_BOARD_STORAGE_KEY)
		return savedId && boards.some((board) => board.id === savedId) ? savedId : null
	})
	const activeBoard = boards.find((board) => board.id === activeBoardId)

	const commitBoards = (next: BoardMeta[]) => {
		setBoards(next)
		saveBoards(next)
	}

	const openBoard = (id: string) => {
		const now = new Date().toISOString()
		commitBoards(boards.map((board) => board.id === id ? { ...board, updatedAt: now } : board))
		localStorage.setItem(ACTIVE_BOARD_STORAGE_KEY, id)
		setActiveBoardId(id)
		editorRef.current = null
	}

	const goHome = () => {
		editorListenerRef.current?.()
		editorListenerRef.current = null
		setActiveBoardId(null)
		localStorage.removeItem(ACTIVE_BOARD_STORAGE_KEY)
		editorRef.current = null
		setShowMiroImport(false)
		setMiroItems([])
		setMiroToken('')
		setMiroMessage('')
	}

	const updateBoardSettings = (settings: NonNullable<BoardMeta['settings']>) => {
		if (!activeBoard) return
		const next = boards.map((board) => board.id === activeBoard.id ? { ...board, settings, updatedAt: new Date().toISOString() } : board)
		commitBoards(next)
		editorRef.current?.updateDocumentSettings({ gridSize: settings.gridSize })
		editorRef.current?.updateInstanceState({ isGridMode: settings.gridEnabled })
	}

	const mountEditor = (editor: Editor) => {
		editorListenerRef.current?.()
		editorRef.current = editor
		const settings = activeBoard?.settings ?? { background: '#f8fafc', gridEnabled: true, gridSize: 20 }
		editor.updateDocumentSettings({ name: activeBoard?.name ?? BOARD_NAME, gridSize: settings.gridSize })
		editor.updateInstanceState({ isGridMode: settings.gridEnabled })
		const media = editor.getCurrentPageShapes().filter((shape) => shape.type === 'image' || shape.type === 'video')
		editor.updateShapes(media.map((shape) => ({ id: shape.id, type: shape.type, props: shape.type === 'video' ? { playing: false, autoplay: false } : { playing: false } })) as never)
		editorListenerRef.current = editor.store.listen(() => setUiRevision((value) => value + 1))
	}

	const newBoard = () => {
		const name = window.prompt('Name your new board')?.trim()
		if (!name) return
		const board = createBoardMeta(name)
		commitBoards([board, ...boards])
		localStorage.setItem(ACTIVE_BOARD_STORAGE_KEY, board.id)
		setActiveBoardId(board.id)
	}

	const renameBoard = (board: BoardMeta) => {
		const name = window.prompt('Rename board', board.name)?.trim()
		if (!name || name === board.name) return
		commitBoards(boards.map((item) => item.id === board.id ? { ...item, name, updatedAt: new Date().toISOString() } : item))
	}

	const deleteBoard = (board: BoardMeta) => {
		if (!window.confirm(`Remove “${board.name}” from Home? Its local data will remain recoverable in this browser.`)) return
		commitBoards(boards.filter((item) => item.id !== board.id))
	}

	const saveLicense = () => {
		const value = licenseDraft.trim()
		if (!value) return
		localStorage.setItem(LICENSE_STORAGE_KEY, value)
		setLicenseKey(value)
		setLicenseDraft('')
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
		setMiroItems([])
		try {
			const items: MiroItem[] = []
			let cursor = ''
			let pageCount = 0
			do {
				const query = new URLSearchParams({ limit: '50' })
				if (cursor) query.set('cursor', cursor)
				const response = await fetch(`https://api.miro.com/v2/boards/${encodeURIComponent(boardId)}/items?${query}`, { headers: { Accept: 'application/json', Authorization: `Bearer ${miroToken.trim()}` } })
				if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'Miro rejected the token or it cannot read this board.' : `Miro API returned HTTP ${response.status}.`)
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
			const breakdown = Object.entries(counts).sort(([, a], [, b]) => b - a).map(([type, count]) => `${type}: ${count}`).join(' · ')
			setMiroItems(items)
			setMiroStatus('done')
			setMiroMessage(`Found ${items.length} items. ${breakdown}`)
		} catch (error) {
			setMiroStatus('error')
			setMiroMessage(error instanceof Error ? error.message : 'Unable to analyze the Miro board.')
		}
	}

	const importBoard = async () => {
		const editor = editorRef.current
		if (!editor || !miroItems.length) return
		setMiroStatus('loading')
		setMiroMessage('Converting Miro items…')
		try {
			const result = await importMiroItems(editor, miroItems, miroToken.trim(), getMiroBoardId(miroBoard))
			if (activeBoard) commitBoards(boards.map((board) => board.id === activeBoard.id ? { ...board, updatedAt: new Date().toISOString() } : board))
			setMiroStatus('done')
			setMiroMessage(`Imported ${result.imported} items, including ${result.imagesImported} original images${result.imagePlaceholders ? `; ${result.imagePlaceholders} images became placeholders` : ''}${result.coordinateFallbacks ? `; ${result.coordinateFallbacks} unresolved parent coordinates` : ''}${result.imageFailures.length ? `. First image error: ${result.imageFailures[0]}` : ''}.`)
		} catch (error) {
			setMiroStatus('error')
			setMiroMessage(error instanceof Error ? error.message : 'Unable to import the Miro board.')
		}
	}

	if (!licenseKey) return (
		<main className="license-screen"><section className="license-card">
			<p className="eyebrow">{BOARD_NAME} setup</p><h1>Activate {BOARD_NAME}</h1>
			<p>Paste your tldraw hobby or evaluation key. It stays only in this browser and is never uploaded to Board's source code.</p>
			<label>tldraw license key<textarea value={licenseDraft} onChange={(event) => setLicenseDraft(event.target.value)} autoComplete="off" spellCheck={false} placeholder="Paste the key here, never in chat" /></label>
			<button className="primary-button" type="button" onClick={saveLicense} disabled={!licenseDraft.trim()}>Open Board</button>
		</section></main>
	)

	if (!activeBoard) return (
		<main className="home-screen">
			<header className="home-header"><div><p className="eyebrow">Private workspace</p><h1>{BOARD_NAME}</h1><p>Your boards stay in this browser.</p></div><button className="primary-button home-new-button" type="button" onClick={newBoard}>New board</button></header>
			<section className="board-grid" aria-label="Your boards">
				{boards.map((board) => <article className="board-card" key={board.id}>
					<button className="board-card-open" type="button" onClick={() => openBoard(board.id)}><span className="board-preview">{board.name.slice(0, 1).toUpperCase()}</span><strong>{board.name}</strong><small>Updated {new Date(board.updatedAt).toLocaleString()}</small></button>
					<div className="board-card-actions"><button type="button" onClick={() => renameBoard(board)}>Rename</button><button type="button" onClick={() => deleteBoard(board)}>Remove</button></div>
				</article>)}
				{boards.length === 0 && <div className="empty-home"><h2>No boards yet</h2><p>Create one to start drawing.</p></div>}
			</section>
		</main>
	)

	return (
		<main className="board-shell board-view">
			<header className="board-header"><button className="home-button" type="button" onClick={goHome}>Home</button><div className="current-board"><strong>{activeBoard.name}</strong><span>{BOARD_NAME}</span></div><div className="board-header-actions"><button className="miro-button" type="button" onClick={() => setShowMiroImport(true)}>Import from Miro</button><div className="save-status"><span className="save-dot saved" />Saved locally</div></div></header>
			<div className="canvas-workspace" style={{ '--board-background': activeBoard.settings?.background ?? '#f8fafc' } as React.CSSProperties}><div className="canvas-area"><Tldraw key={activeBoard.persistenceKey} persistenceKey={activeBoard.persistenceKey} licenseKey={licenseKey} maxAssetSize={MAX_MEDIA_SIZE} components={BOARD_COMPONENTS} onMount={mountEditor} /></div><BoardInspector editor={editorRef.current} board={activeBoard} onSettings={updateBoardSettings} /></div>
			{showMiroImport && <div className="modal-backdrop" role="presentation"><section className="miro-modal" role="dialog" aria-modal="true" aria-labelledby="miro-title">
				<div className="modal-heading"><div><p className="eyebrow">Miro transfer</p><h1 id="miro-title">Import a Miro board</h1></div><button className="close-button" type="button" onClick={() => setShowMiroImport(false)} aria-label="Close">×</button></div>
				<p className="modal-copy">The token stays in this browser tab only. Board sends it only to Miro's API.</p>
				<label>Miro board URL<input value={miroBoard} onChange={(event) => setMiroBoard(event.target.value)} spellCheck={false} /></label>
				<label>Read-only access token<input type="password" value={miroToken} onChange={(event) => setMiroToken(event.target.value)} autoComplete="off" placeholder="Paste the token here, never in chat" /></label>
				<button className="primary-button" type="button" onClick={analyzeMiroBoard} disabled={miroStatus === 'loading'}>{miroStatus === 'loading' ? 'Working…' : 'Analyze board'}</button>
				{miroItems.length > 0 && miroStatus !== 'loading' && <button className="primary-button import-button" type="button" onClick={importBoard}>Import {miroItems.length} items into Board</button>}
				{miroMessage && <p className={`analysis-result ${miroStatus}`}>{miroMessage}</p>}
			</section></div>}
		</main>
	)
}

export default App
