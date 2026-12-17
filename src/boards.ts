const REGISTRY_KEY = 'board.registry.v1'
const LEGACY_FIRST_BOARD_KEY = 'board.document.tldraw.v1'

export function boardStorageKey(key: string) {
	const study = import.meta.env.DEV && document.documentElement.dataset.boardStudyStorage
	return study ? `${key}.study.${study}` : key
}

export type BoardMeta = {
	id: string
	name: string
	persistenceKey: string
	createdAt: string
	updatedAt: string
	cloudDirty?: string | null
	cloudConflict?: boolean | 1
	cloudId?: string
	cloud?: { id: string; rev: string }
	settings?: {
		background: string
		gridEnabled: boolean
		gridSize: number
		darkMode?: boolean
		/** Background pattern; missing means dots. Snapping is `gridEnabled`. */
		gridStyle?: 'dots' | 'lines' | 'none'
		/** Background colour used in dark mode; `background` is the light-mode colour. */
		darkBackground?: string
		/** On-canvas visibility for explicitly named items; defaults to 'hover' (selected or hovered). */
		nameLabels?: 'hover' | 'always' | 'off'
		/** Batch-naming suffix separator; defaults to '_'. */
		nameSuffixSeparator?: '_' | '-' | ' '
		/** Batch-naming counter style; defaults to '01'. */
		nameSuffixFormat?: '01' | '001' | '1' | 'A'
		/** Batch-naming starting counter; defaults to 1. */
		nameSuffixStart?: number
		/** Visibility for top-right VIDEO / GIF media type badges; defaults to true. */
		mediaLabels?: boolean
	}
}

export function loadBoards(): BoardMeta[] {
	const stored = localStorage.getItem(boardStorageKey(REGISTRY_KEY))
	if (stored) {
		try {
			const boards = JSON.parse(stored) as BoardMeta[]
			if (Array.isArray(boards)) return boards
		} catch { /* Bootstrap a safe registry below. */ }
	}
	const now = new Date().toISOString()
	const boards = [{ id: 'primary', name: 'Form OS', persistenceKey: boardStorageKey(LEGACY_FIRST_BOARD_KEY), createdAt: now, updatedAt: now, settings: { background: '#f8fafc', gridEnabled: false, gridSize: 20 } }]
	saveBoards(boards)
	return boards
}

export function saveBoards(boards: BoardMeta[]) {
	localStorage.setItem(boardStorageKey(REGISTRY_KEY), JSON.stringify(boards))
}

export function createBoardMeta(name: string): BoardMeta {
	const id = crypto.randomUUID()
	const now = new Date().toISOString()
	return { id, name, persistenceKey: `board.document.tldraw.${id}.v1`, createdAt: now, updatedAt: now, settings: { background: '#f8fafc', gridEnabled: false, gridSize: 20 } }
}
