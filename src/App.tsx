import { useEffect, useRef, useState } from 'react'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { boardThemes, boardOverlays } from './BoardGuides'
import './boardGroups'
import { createShapeId, getUserPreferences, Tldraw, useTldrawCurrentUser, type Editor, type TLAssetId, type TLComponents, type TLShapeId, type TLUserPreferences } from 'tldraw'
import { importMiroItems, type MiroImportProgress, type MiroItem } from './miroImport'
import { collectBoardBackup, exportBoardBackup, restoreBoardBackup, restoreBoardParts } from './boardBackup'
import { BoardCardMenu, HomeTools, HOME_TOOLS_MIN_BOARDS, formatEdited, loadHomeSort, sortBoards, useMinuteClock, type HomeSort } from './BoardHome'
import { CloudRevisionConflict, getCloudLicense, saveCloudLicense, listCloudBoards, pullCloudBoard, pushCloudBoard, type CloudBoard } from './workspaceSync'
import { BOARD_NAME } from './version'
import { boardStorageKey, createBoardMeta, loadBoards, saveBoards, type BoardMeta } from './boards'
import { BoardBackground } from './gpuImageLayer'
import { boardGrid, CanvasMenu, getBoardBackground, getGridStyle, type BoardSettings } from './BoardCanvasGrid'
import { BoardImageShapeUtil, BoardVideoShapeUtil } from './BoardImageShape'
import { BoardFrameShapeUtil, registerFrameAutoGrow } from './BoardFrameShape'
import { BoardContextMenu } from './BoardContextMenu'
import { getGifController } from './gifDecoder'
import { BoardLinkCardShapeUtil, parseLinkEmbed, fetchLinkMetadata } from './BoardLinkCardShape'
import { BoardMediaOverlay, registerFocusViewHandler, stepVideoShape } from './BoardMediaOverlay'
import { BoardGutterSpacing } from './BoardGutterSpacing'
import { BoardNameLabels } from './BoardNameOverlay'
import { BoardVideoCropOverlay } from './BoardVideoCropOverlay'
import { boardNamingAtom, getBoardNamingConfig, saveNamingDefaults, type NamingConfig } from './boardNaming'
import { getBoardMediaLabels, mediaLabelsAtom, saveDefaultMediaLabels } from './boardMediaState'
import { BoardPileBadges } from './boardPiles'
import { BoardFlagMarks } from './boardFlags'
import { handleVideoReviewKey } from './boardVideoReview'
import { BoardCanvasControls, BoardPages } from './BoardCanvasControls'
import { BoardMinimap } from './BoardMinimap'
import { BoardSidePanel, type SidePanelTab } from './BoardPowerPanels'
import { BoardReviewNotes } from './BoardReviewNotes'
import { FocusView } from './FocusView'
import { CloudImportDialog } from './CloudImportDialog'
import {
	dataTransferHasFolderOrBulkMedia,
	extractMediaFromDataTransfer,
	findUnfinishedImports,
	hydratePlaceholders,
	importMediaFilesWithPlaceholders,
	matchFilesToPlaceholders,
	type FolderImportProgress,
} from './folderImport'
import { UnfinishedImportBar } from './UnfinishedImportBar'
import { getVersionAssetIds, saveVersion } from './boardVersions'
import { VersionHistoryDialog, useAutoVersions } from './VersionHistory'
import { createThumbnailScheduler, loadBoardThumbnails } from './boardThumbnails'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { BoardConfirmDialog, BoardPromptDialog } from './components/BoardActionDialog'
import { ArrowLeft, Check, Cloud, CloudDownload, Download, Ellipsis, FolderOpen, History, Layers, Moon, Pencil, Plus, Search, Sparkles, Sun, Trash2, Upload, X } from 'lucide-react'

const LICENSE_STORAGE_KEY = 'board.tldraw.license.v1'
// Local development runs without the Site backend; tldraw needs no key on localhost.
const LOCAL_DEV_LICENSE = 'local-dev'
// The Tauri desktop shell also runs without the Site backend for now,
// but production desktop builds still require a runtime tldraw license key.
const IS_DESKTOP = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
const LOCAL_ONLY = import.meta.env.DEV || IS_DESKTOP
const DESKTOP_PRODUCTION = IS_DESKTOP && !import.meta.env.DEV
const ACTIVE_BOARD_STORAGE_KEY = boardStorageKey('board.active-board.v1')
// View overrides for side-by-side previews (e.g. several browser frames on one origin):
// ?home shows the boards list, ?board=<id> opens that board, ?dark=1|0 forces Light/Dark for this view only.
// ?home=empty previews the list with no boards. ?open=<state> opens one piece of board UI once the editor is
// ready: search | layers | minimap | focus | arrange | canvas | link | miro | versions | backup | importing | frame.
// ?open=frame zooms to the page's first frame; on a board without one it adds a sample frame once
// (copies of six image shapes pointing at the same assets, so no media is duplicated).
// None of them write to storage, so other tabs keep their own open board and theme.
const VIEW_PARAMS = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams()
const VIEW_BOARD: string | null | undefined = VIEW_PARAMS.has('home') ? null : VIEW_PARAMS.get('board') ?? undefined
const VIEW_DARK = VIEW_PARAMS.has('dark') ? VIEW_PARAMS.get('dark') !== '0' : undefined
const VIEW_EMPTY_HOME = VIEW_PARAMS.get('home') === 'empty'
const VIEW_OPEN = VIEW_PARAMS.get('open') ?? (import.meta.env.DEV && document.documentElement.dataset.boardStudy ? 'study' : null)
// Radix dropdown triggers open on pointerdown, not click.
function pressTrigger(selector: string) {
	const trigger = document.querySelector<HTMLElement>(selector)
	trigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }))
}
function showSampleFrame(editor: Editor) {
	let frame = editor.getCurrentPageShapes().find((shape) => shape.type === 'frame')
	if (!frame) {
		const images = editor.getCurrentPageShapes().filter((shape) => shape.type === 'image').slice(0, 6)
		if (!images.length) return
		const CELL_W = 360, CELL_H = 270, GAP = 24, PAD = 40, COLS = 3
		const rows = Math.ceil(images.length / COLS)
		const content = editor.getCurrentPageBounds()
		const frameId = createShapeId()
		editor.createShape({
			id: frameId, type: 'frame',
			x: (content?.maxX ?? 0) + 400, y: content?.minY ?? 0,
			props: { name: 'Moodboard', w: PAD * 2 + COLS * CELL_W + (COLS - 1) * GAP, h: PAD * 2 + rows * CELL_H + (rows - 1) * GAP },
			meta: { boardFrameTitle: 'heading' },
		})
		editor.createShapes(images.map((image, i) => {
			const { w, h } = image.props as { w: number; h: number }
			const scale = Math.min(CELL_W / Math.max(w, 1), CELL_H / Math.max(h, 1))
			const cw = Math.round(w * scale), ch = Math.round(h * scale)
			return {
				id: createShapeId(), type: image.type, parentId: frameId,
				x: PAD + (i % COLS) * (CELL_W + GAP) + (CELL_W - cw) / 2,
				y: PAD + Math.floor(i / COLS) * (CELL_H + GAP) + (CELL_H - ch) / 2,
				props: { ...image.props, w: cw, h: ch },
				meta: image.meta,
			}
		}))
		frame = editor.getShape(frameId)
	}
	editor.selectNone()
	const bounds = frame && editor.getShapePageBounds(frame)
	if (bounds) editor.zoomToBounds(bounds, { inset: 120, animation: { duration: 0 } })
}
function clearViewParams() {
	if (!window.location.search) return
	window.history.replaceState(null, '', window.location.pathname + window.location.hash)
}
const MAX_MEDIA_SIZE = 100 * 1024 * 1024
const BOARD_ZOOM_STEPS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8]
const BOARD_ZOOM_SPEED = 1.6
const BOARD_SHAPE_UTILS = [BoardImageShapeUtil, BoardVideoShapeUtil, BoardLinkCardShapeUtil, BoardFrameShapeUtil]
const BOARD_OPTIONS = { maxShapesPerPage: 50_000 }
// Passed at mount (not only in onMount) so tldraw sizes its pattern tiles once for Board's zoom range.
const BOARD_CAMERA_OPTIONS = { zoomSteps: BOARD_ZOOM_STEPS, zoomSpeed: BOARD_ZOOM_SPEED }

// tldraw never deletes an asset when its last shape goes (undo needs it), so every deleted photo stayed in
// the saved board and in backups. Undo history doesn't survive a reload, so on open nothing can bring
// those assets back — except a saved version, so assets a version still uses are kept.
function pruneUnusedAssets(editor: Editor, keep: Set<string>) {
	const used = new Set<unknown>(keep)
	const assets: TLAssetId[] = []
	for (const record of editor.store.allRecords()) {
		if (record.typeName === 'shape') used.add((record.props as { assetId?: unknown }).assetId)
		else if (record.typeName === 'asset') assets.push(record.id)
	}
	const unused = assets.filter((id) => !used.has(id))
	if (unused.length) editor.deleteAssets(unused)
}
function BoardCanvasOverlays() {
	return (
		<>
			<BoardMediaOverlay />
			<BoardNameLabels />
			<BoardVideoCropOverlay />
			<BoardGutterSpacing />
			<BoardPileBadges />
			<BoardFlagMarks />
		</>
	)
}
const BOARD_COMPONENTS: TLComponents = {
	Background: BoardBackground,
	// Board draws its own grid pattern (BoardCanvasGrid.tsx); tldraw's grid mode only snaps.
	Grid: null,
	StylePanel: null, MenuPanel: null, PageMenu: null, QuickActions: null,
	ActionsMenu: null, NavigationPanel: null, Toolbar: null,
	// Board's own floating selection bar covers crop, download and focus for media.
	ImageToolbar: null, VideoToolbar: null,
	InFrontOfTheCanvas: BoardCanvasOverlays,
	ContextMenu: BoardContextMenu,
}
type MiroPage = { data?: MiroItem[]; cursor?: string; total?: number; size?: number }
type MiroProgress = { label: string; detail: string; completed: number; total: number | null; startedAt: number }

function formatDuration(seconds: number) {
	if (seconds < 60) return `${Math.max(1, Math.round(seconds))} sec`
	const minutes = Math.floor(seconds / 60)
	const remainder = Math.round(seconds % 60)
	return remainder ? `${minutes} min ${remainder} sec` : `${minutes} min`
}

function getMiroBoardId(value: string) {
	const match = value.match(/\/board\/([^/?#]+)/)
	return match ? decodeURIComponent(match[1]) : value.trim()
}

function App() {
	const editorRef = useRef<Editor | null>(null)
	const thumbnailsRef = useRef<ReturnType<typeof createThumbnailScheduler> | null>(null)
	const [thumbnails, setThumbnails] = useState<Record<string, { url: string; background: string }>>({})
	const [thumbnailRevision, setThumbnailRevision] = useState(0)
	const [editor, setEditor] = useState<Editor | null>(null)
	const [showCloud, setShowCloud] = useState(false)
	const [cloudReady, setCloudReady] = useState(false)
	const [licenseLoading, setLicenseLoading] = useState(true)
	const [licenseError, setLicenseError] = useState('')
	const [cloudBoards, setCloudBoards] = useState<CloudBoard[]>([])
	const [cloudStatus, setCloudStatus] = useState('')
	const [cloudBusy, setCloudBusy] = useState(false)
	const [cloudProgress, setCloudProgress] = useState('')
	const cloudBusyRef = useRef(false)
	const syncWorkspaceRef = useRef<() => Promise<void>>(async () => {})
	const syncTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
	const [licenseKey, setLicenseKey] = useState(() => localStorage.getItem(LICENSE_STORAGE_KEY) ?? (import.meta.env.DEV ? LOCAL_DEV_LICENSE : ''))
	const [licenseDraft, setLicenseDraft] = useState('')
	const [editingLicense, setEditingLicense] = useState(false)
	const backupInputRef = useRef<HTMLInputElement>(null)
	const [showBackup, setShowBackup] = useState(false)
	const [showVersions, setShowVersions] = useState(false)
	const [backupBusy, setBackupBusy] = useState(false)
	const [backupMessage, setBackupMessage] = useState('')
	const [homeQuery, setHomeQuery] = useState('')
	const [homeSort, setHomeSort] = useState<HomeSort>(loadHomeSort)
	const homeNow = useMinuteClock()
	const [boardDialog, setBoardDialog] = useState<
		| { kind: 'new' }
		| { kind: 'rename'; board: BoardMeta }
		| { kind: 'delete'; board: BoardMeta }
		| null
	>(null)
	const [showMiroImport, setShowMiroImport] = useState(false)
	const [miroToken, setMiroToken] = useState('')
	const [miroBoard, setMiroBoard] = useState('https://miro.com/app/board/uXjVEMnc8nQ=/')
	const [miroItems, setMiroItems] = useState<MiroItem[]>([])
	const [miroStatus, setMiroStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
	const [miroMessage, setMiroMessage] = useState('')
	const [miroProgress, setMiroProgress] = useState<MiroProgress | null>(null)
	const [boards, setBoards] = useState<BoardMeta[]>(() => VIEW_EMPTY_HOME ? [] : loadBoards())
	const [activeBoardId, setActiveBoardId] = useState<string | null>(() => {
		const savedId = VIEW_BOARD !== undefined ? VIEW_BOARD : localStorage.getItem(ACTIVE_BOARD_STORAGE_KEY)
		return savedId && boards.some((board) => board.id === savedId) ? savedId : null
	})
	const [darkOverride, setDarkOverride] = useState<boolean | undefined>(VIEW_DARK)
	// tldraw shares user preferences (incl. colour scheme) across tabs, so a ?dark view keeps its own in memory.
	const [viewPreferences, setViewPreferences] = useState<TLUserPreferences>(() => ({ ...getUserPreferences(), colorScheme: VIEW_DARK ? 'dark' : 'light' }))
	const viewUser = useTldrawCurrentUser({ userPreferences: viewPreferences, setUserPreferences: setViewPreferences })
	const activeBoard = boards.find((board) => board.id === activeBoardId)

	// Phases 2-5 workspace state
	const [folderProgress, setFolderProgress] = useState<FolderImportProgress | null>(null)
	const folderAbortRef = useRef<AbortController | null>(null)
	const [focusShapeId, setFocusShapeId] = useState<TLShapeId | null>(null)
	const [showMinimap, setShowMinimap] = useState(false)
	const [sidePanelTab, setSidePanelTab] = useState<SidePanelTab | null>(null)
	const [isFileOverCanvas, setIsFileOverCanvas] = useState(false)
	const fileDragDepth = useRef(0)
	const [showCloudImport, setShowCloudImport] = useState(false)
	const darkBoard = darkOverride ?? Boolean(activeBoard?.settings?.darkMode)

	useEffect(() => {
		const isDark = Boolean(activeBoard && darkBoard)
		document.documentElement.classList.toggle('is-dark-board', isDark)
		return () => document.documentElement.classList.remove('is-dark-board')
	}, [activeBoard, darkBoard])

	const commitBoards = (next: BoardMeta[]) => {
		saveBoards(next)
		setBoards(next)
	}

	useEffect(() => {
		if (LOCAL_ONLY) {
			setLicenseLoading(false)
			return
		}
		let active = true
		void (async () => {
			try {
				const saved = await getCloudLicense()
				const local = localStorage.getItem(LICENSE_STORAGE_KEY)
				const key = saved ?? (local ? await saveCloudLicense(local) : '')
				if (!active) return
				if (key) {
					localStorage.setItem(LICENSE_STORAGE_KEY, key)
					setLicenseKey(key)
				}
				setCloudReady(true)
			} catch (error) {
				if (active) {
					const message = error instanceof Error ? error.message : 'Could not load the Board account.'
					setLicenseError(message)
					setCloudStatus(message)
				}
			} finally {
				if (active) setLicenseLoading(false)
			}
		})()
		return () => { active = false }
	}, [])

	const runCloud = async (work: () => Promise<void>) => {
		if (cloudBusyRef.current) return
		cloudBusyRef.current = true
		setCloudBusy(true)
		try {
			await work()
		} catch (error) {
			setCloudStatus(error instanceof Error ? error.message : 'Cloud sync failed.')
		} finally {
			cloudBusyRef.current = false
			setCloudBusy(false)
			setCloudProgress('')
		}
	}

	syncWorkspaceRef.current = async () => {
		if (!cloudReady) return
		await runCloud(async () => {
			let remote = [...cloudBoards]
			const failures: string[] = []
			try {
				remote = await listCloudBoards()
			} catch (error) {
				failures.push(error instanceof Error ? error.message : 'Could not list Cloud boards.')
			}
			for (const board of loadBoards()) {
				if (board.cloudConflict === 1 || (board.cloud && board.cloudDirty === null && !board.cloudConflict)) continue
				const mounted = localStorage.getItem(ACTIVE_BOARD_STORAGE_KEY) === board.id ? editorRef.current : null
				// The default placeholder on a new browser should not create a duplicate remote board.
				if (board.id === 'primary' && !board.cloud && !mounted &&
					indexedDB.databases && !(await indexedDB.databases()).some(({ name }) => name === 'TLDRAW_DOCUMENT_v2' + board.persistenceKey)) continue
				try {
					const source = board.id === 'primary' && !board.cloud && !board.cloudId
						? { ...board, cloudId: crypto.randomUUID() } : board
					if (source !== board) saveBoards(loadBoards().map(item => item.id === board.id ? { ...item, cloudId: source.cloudId } : item))
					setCloudProgress(`Preparing ${board.name}…`)
					const link = await pushCloudBoard(mounted, source, (completed, total) => {
						setCloudProgress(completed < total ? `${board.name} · Media ${completed}/${total}` : `Saving ${board.name}…`)
					})
					const index = remote.findIndex((item) => item.id === link.id)
					const summary = { id: link.id, rev: link.rev, name: link.name }
					if (index < 0) remote.push(summary)
					else remote[index] = summary
					commitBoards(loadBoards().map((item) => item.id === board.id ? {
						...item, cloud: { id: link.id, rev: link.localRev ?? link.rev }, cloudConflict: false, cloudDirty: item.cloudDirty === board.cloudDirty ? null : item.cloudDirty,
					} : item))
				} catch (error) {
					if (error instanceof CloudRevisionConflict || (error instanceof Error && error.message === 'Invalid workspace revision.')) {
						commitBoards(loadBoards().map((item) => item.id === board.id ? { ...item, cloudConflict: 1 } : item))
						continue
					}
					failures.push(board.name + ': ' + (error instanceof Error ? error.message : 'Sync failed.'))
				}
			}
			setCloudBoards(remote)
			setCloudStatus(failures[0] ?? (loadBoards().some((item) => item.cloudConflict || !!item.cloudDirty) ? 'Changes pending' : 'Synced'))
		})
	}

	const scheduleSync = () => {
		clearTimeout(syncTimer.current)
		syncTimer.current = setTimeout(() => {
			if (cloudBusyRef.current) scheduleSync()
			else void syncWorkspaceRef.current()
		}, 2500)
	}

	useEffect(() => {
		if (!cloudReady || !licenseKey) return
		const refresh = () => { void syncWorkspaceRef.current() }
		refresh()
		window.addEventListener('focus', refresh)
		window.addEventListener('online', refresh)
		const poll = setInterval(() => { if (!document.hidden) refresh() }, 30_000)
		return () => {
			window.removeEventListener('focus', refresh)
			window.removeEventListener('online', refresh)
			clearInterval(poll)
			clearTimeout(syncTimer.current)
		}
	}, [cloudReady, licenseKey])

	useEffect(() => {
		if (!editor || !activeBoardId) return
		return editor.store.listen(({ changes }) => {
			const playbackOnly = !Object.keys(changes.added).length && !Object.keys(changes.removed).length &&
				Object.values(changes.updated).every(([before, after]) => {
					if (before.typeName !== 'shape' || after.typeName !== 'shape' ||
						(before.type !== 'image' && before.type !== 'video') || before.type !== after.type) return false
					const normalize = (shape: typeof before) => {
						const props: Record<string, unknown> = { ...shape.props }
						delete props.playing
						delete props.autoplay
						delete props.time
						return { ...shape, props }
					}
					return JSON.stringify(normalize(before)) === JSON.stringify(normalize(after))
				})
			if (playbackOnly) return
			const next = loadBoards().map((item) => item.id === activeBoardId
				? { ...item, cloudDirty: crypto.randomUUID() } : item)
			saveBoards(next)
			if (cloudReady) {
				setCloudStatus('Changes pending')
				scheduleSync()
			}
		}, { scope: 'document', source: 'user' })
	}, [editor, activeBoardId, cloudReady])

	const openRemote = (remote: CloudBoard, existing?: BoardMeta) => {
		if (!cloudReady) return
		void runCloud(async () => {
			const local = await pullCloudBoard(remote)
			const current = existing ? loadBoards().find((item) => item.id === existing.id) : undefined
			const replace = current?.cloudDirty === null
			commitBoards([local, ...loadBoards().filter((item) => !replace || item.id !== existing?.id)])
			openBoard(local.id)
		})
	}

	const conflicts = boards.filter((board) => board.cloudConflict)
	const useLatestCloudVersions = () => {
		void runCloud(async () => {
			const remote = await listCloudBoards()
			setCloudBoards(remote)
			const failures: string[] = []
			for (const board of loadBoards().filter(item => item.cloudConflict)) {
				if (localStorage.getItem(ACTIVE_BOARD_STORAGE_KEY) === board.id) continue
				const latest = remote.find(item => item.id === (board.cloud?.id ?? board.cloudId ?? board.id))
				if (!latest) {
					failures.push(`Couldn't find the cloud version of ${board.name}.`)
					continue
				}
				try {
					setCloudProgress(`Loading the latest cloud version of ${board.name}…`)
					const existing = loadBoards().find(item => item.cloud?.id === latest.id &&
						item.cloud.rev === latest.rev && item.cloudDirty === null && !item.cloudConflict)
					const replacement = existing ?? await pullCloudBoard(latest)
					const registry = loadBoards()
					const current = registry.find(item => item.id === board.id)
					if (!current?.cloudConflict || current.cloudDirty !== board.cloudDirty ||
						localStorage.getItem(ACTIVE_BOARD_STORAGE_KEY) === board.id) continue
					// Never discard local work: keep the conflicted board in Home as a separate
					// "(local copy)" with its own new cloud id, so the next sync saves it as a new
					// cloud board instead of conflicting again, and add the cloud version beside it.
					const { cloud: _staleLink, ...detached } = current
					const localCopy: BoardMeta = {
						...detached, name: `${current.name} (local copy)`, cloudId: crypto.randomUUID(),
						cloudConflict: false, cloudDirty: crypto.randomUUID(), updatedAt: new Date().toISOString(),
					}
					commitBoards(registry.flatMap(item => item.id !== board.id ? [item]
						: existing ? [localCopy] : [localCopy, replacement]))
				} catch (error) {
					failures.push(`${board.name}: ${error instanceof Error ? error.message : 'Could not load the cloud version.'}`)
				}
			}
			setCloudStatus(failures[0] ?? 'Changes pending')
			scheduleSync()
		})
	}
	const conflictNotices = conflicts.length > 0 && <div className="board-sync-notice" role="status">
		<span>Newer cloud versions are available for {conflicts.map(board => board.name).join(', ')}.
			Your edits on this device are kept as a separate “(local copy)” board.</span>
		<Button type="button" variant="outline" size="sm" disabled={!cloudReady || cloudBusy}
			onClick={useLatestCloudVersions}>Use latest cloud versions</Button>
	</div>

	const syncProblem = cloudStatus && cloudStatus !== 'Synced' && cloudStatus !== 'Changes pending'
	const syncNotice = syncProblem && <div className="board-sync-notice" role="status">
		<span>{cloudStatus}</span>
		<Button type="button" variant="outline" size="sm" disabled={cloudBusy}
			onClick={() => cloudReady ? void syncWorkspaceRef.current() : window.location.reload()}>
			Retry sync
		</Button>
	</div>
	const cloudLabel = cloudReady ? (cloudBusy ? 'Syncing…' : cloudStatus === 'Synced' ? 'Synced' : 'Cloud') : 'Cloud'
	const cloudDialog = <Dialog open={showCloud} onOpenChange={setShowCloud}><DialogContent className={activeBoard ? "miro-modal whiteboard-dialog" : "miro-modal"}>
		<DialogTitle>Cloud workspace sync</DialogTitle>
		<DialogDescription>Boards and media sync across devices signed into this Board account.</DialogDescription>
		<Button type="button" disabled={cloudBusy || !cloudReady} onClick={() => void syncWorkspaceRef.current()}>Sync workspace now</Button>
		<p role="status">{cloudBusy ? cloudProgress || 'Checking cloud workspace…' : cloudStatus}</p>
	</DialogContent></Dialog>

	const openBoard = (id: string) => {
		if (backupBusy) return
		setCloudStatus('')
		const now = new Date().toISOString()
		commitBoards(loadBoards().map((board) => board.id === id ? { ...board, updatedAt: now } : board))
		localStorage.setItem(ACTIVE_BOARD_STORAGE_KEY, id)
		clearViewParams()
		setDarkOverride(undefined)
		setActiveBoardId(id)
		editorRef.current = null
		setEditor(null)
	}

	const goHome = () => {
		if (cloudBusyRef.current) return
		setActiveBoardId(null)
		localStorage.removeItem(ACTIVE_BOARD_STORAGE_KEY)
		clearViewParams()
		setDarkOverride(undefined)
		editorRef.current = null
		setEditor(null)
		setShowMiroImport(false)
		setMiroItems([])
		setMiroToken('')
		setMiroMessage('')
		setMiroProgress(null)
	}

	const mountEditor = (editor: Editor) => {
		editorRef.current = editor
		registerFrameAutoGrow(editor)
		if (getUserPreferences().isSnapMode == null) editor.user.updateUserPreferences({ isSnapMode: true })
		const settings = activeBoard?.settings ?? { background: '#f8fafc', gridEnabled: false, gridSize: 20 }
		editor.updateDocumentSettings({ name: activeBoard?.name ?? BOARD_NAME, gridSize: settings.gridSize })
		editor.setCameraOptions({ zoomSteps: BOARD_ZOOM_STEPS, zoomSpeed: BOARD_ZOOM_SPEED })
		editor.updateInstanceState({ isGridMode: settings.gridEnabled })
		const media = editor.getCurrentPageShapes().filter((shape) => shape.type === 'image' || shape.type === 'video')
		editor.updateShapes(media.map((shape) => ({ id: shape.id, type: shape.type, props: shape.type === 'video' ? { playing: false, autoplay: false } : { playing: false } })) as never)
		const boardId = activeBoard?.id
		if (boardId) {
			// Clean up first (keeping what older versions need), then record the board as opened.
			void getVersionAssetIds(boardId)
				.catch(() => null)
				.then((keep) => {
					if (editorRef.current !== editor) return
					if (keep) pruneUnusedAssets(editor, keep)
					return saveVersion(editor, boardId, 'opened')
				})
				.catch((error: unknown) => console.warn('Could not save a board version:', error))
		}
		editor.user.updateUserPreferences({ colorScheme: darkBoard ? 'dark' : 'light' })
		setEditor(editor)
	}

	// Register Focus View handler + global shortcuts (Ctrl/Cmd+K search, M minimap, Space focus view).
	useEffect(() => {
		registerFocusViewHandler((id) => setFocusShapeId(id))
		return () => registerFocusViewHandler(null)
	}, [])

	useEffect(() => {
		if (!editor) return
		editor.user.updateUserPreferences({ colorScheme: darkBoard ? 'dark' : 'light' })
	}, [editor, darkBoard])

	// ?open=<state>: show one piece of board UI on load, for side-by-side previews.
	const viewOpenedRef = useRef(false)
	useEffect(() => {
		if (!editor || !VIEW_OPEN || viewOpenedRef.current) return
		viewOpenedRef.current = true
		const media = editor.getCurrentPageShapes().filter((shape) => shape.type === 'image' || shape.type === 'video')
		const later = (run: () => void) => window.setTimeout(run, 400)
		switch (VIEW_OPEN) {
			case 'study': {
				if (!import.meta.env.DEV || !document.documentElement.dataset.boardStudy) break
				setSidePanelTab('layers')
				const compose = () => {
					const shapes = editor.getCurrentPageShapesSorted()
					const frame = shapes.find((shape) => shape.type === 'frame')
					const bounds = (frame && editor.getShapePageBounds(frame)) ?? editor.getCurrentPageBounds()
					if (bounds) {
						const { w, h } = editor.getViewportScreenBounds()
						const panelWidth = w > 760 ? Math.min(350, w * 0.26) : 0
						const targetZoom = Math.min((w - panelWidth - 150) / bounds.w, (h - 160) / bounds.h)
						editor.zoomToBounds(bounds, { inset: 0, targetZoom })
						const { x, y, z } = editor.getCamera()
						editor.setCamera({ x: x - panelWidth / (2 * z), y, z })
					}
					const images = shapes.filter((shape) => shape.type === 'image' && (!frame || shape.parentId === frame.id))
					const featured = images.at(-2) ?? images.at(-1)
					if (featured) editor.select(featured.id)
				}
				const seedKey = boardStorageKey('board.study.seed')
				if (activeBoardId && localStorage.getItem(seedKey) === activeBoardId) {
					void import('./boardStudySample').then(({ seedStudyCanvas }) => {
						if (editorRef.current !== editor) return
						seedStudyCanvas(editor)
						localStorage.removeItem(seedKey)
						compose()
					})
				} else compose()
				break
			}
			case 'search': case 'layers': setSidePanelTab(VIEW_OPEN); break
			case 'minimap': setShowMinimap(true); break
			case 'focus': if (media[0]) setFocusShapeId(media[0].id); break
			case 'arrange':
				editor.select(...media.slice(0, 6).map((shape) => shape.id))
				later(() => pressTrigger('.board-selection-controls [aria-label="Arrange"]'))
				break
			case 'canvas': later(() => pressTrigger('button[aria-label="Canvas settings"]')); break
			case 'link': setShowCloudImport(true); break
			case 'miro': setShowMiroImport(true); break
			case 'versions': setShowVersions(true); break
			case 'backup': setShowBackup(true); break
			case 'importing': setFolderProgress({ label: 'Content', completed: 42, total: 71, failed: 0, phase: 'hydrating', cancelled: false }); break
			case 'frame': showSampleFrame(editor); break
		}
	}, [editor])

	const gridStyle = getGridStyle(activeBoard?.settings)
	const gridSize = activeBoard?.settings?.gridSize ?? 20
	const gridSnap = activeBoard?.settings?.gridEnabled ?? false
	const namingConfig = getBoardNamingConfig(activeBoard?.settings)
	const mediaLabels = getBoardMediaLabels(activeBoard?.settings)
	useEffect(() => {
		boardNamingAtom.set(namingConfig)
	}, [namingConfig.labels, namingConfig.separator, namingConfig.format, namingConfig.start])
	useEffect(() => {
		mediaLabelsAtom.set(mediaLabels)
	}, [mediaLabels])
	const updateMediaLabels = (next: boolean) => {
		saveDefaultMediaLabels(next)
		mediaLabelsAtom.set(next)
		updateBoardSettings({ mediaLabels: next })
	}
	const updateNamingConfig = (patch: Partial<NamingConfig>) => {
		const next: NamingConfig = { ...namingConfig, ...patch }
		saveNamingDefaults(next)
		updateBoardSettings({
			nameLabels: next.labels,
			nameSuffixSeparator: next.separator,
			nameSuffixFormat: next.format,
			nameSuffixStart: next.start,
		})
	}
	useEffect(() => {
		boardGrid.set({ style: gridStyle, size: gridSize })
		if (!editor) return
		// Canvas settings aren't edits: keep them out of undo.
		editor.run(() => {
			if (editor.getDocumentSettings().gridSize !== gridSize) editor.updateDocumentSettings({ gridSize })
			if (editor.getInstanceState().isGridMode !== gridSnap) editor.updateInstanceState({ isGridMode: gridSnap })
		}, { history: 'ignore' })
	}, [editor, gridStyle, gridSize, gridSnap])

	const updateBoardSettings = (patch: Partial<BoardSettings>) => {
		if (!activeBoard) return
		commitBoards(loadBoards().map((b) => b.id === activeBoard.id ? {
			...b,
			settings: { background: b.settings?.background ?? '#f6f6f4', gridEnabled: b.settings?.gridEnabled ?? false, gridSize: b.settings?.gridSize ?? 20, ...b.settings, ...patch },
		} : b))
	}

	useAutoVersions(editor, activeBoard?.id)

	// Home thumbnails: capture shortly after opening, after edits settle, and when leaving.
	useEffect(() => {
		if (!editor || !activeBoardId) return
		const thumbnails = createThumbnailScheduler(editor, activeBoardId, () => editor.user.getIsDarkMode(),
			() => setThumbnailRevision((n) => n + 1))
		thumbnailsRef.current = thumbnails
		thumbnails.schedule()
		const stop = editor.store.listen(() => thumbnails.schedule(), { scope: 'document', source: 'user' })
		return () => {
			stop()
			thumbnails.flush()
			thumbnails.dispose()
			if (thumbnailsRef.current === thumbnails) thumbnailsRef.current = null
		}
	}, [editor, activeBoardId])
	useEffect(() => { thumbnailsRef.current?.schedule() }, [darkBoard])

	// Load stored thumbnails whenever Home is showing.
	useEffect(() => {
		if (activeBoardId) return
		let cancelled = false
		const urls: string[] = []
		void loadBoardThumbnails(boards.map((board) => board.id)).then((found) => {
			if (cancelled) return
			const next: Record<string, { url: string; background: string }> = {}
			for (const [id, { blob, background }] of found) {
				const url = URL.createObjectURL(blob)
				urls.push(url)
				next[id] = { url, background }
			}
			setThumbnails(next)
		})
		return () => {
			cancelled = true
			for (const url of urls) URL.revokeObjectURL(url)
		}
	}, [activeBoardId, boards, thumbnailRevision])

	useEffect(() => {
		if (!editor || focusShapeId) return
		const onPaste = (event: ClipboardEvent) => {
			if (editor.getIsReadonly() || editor.getEditingShapeId() || event.defaultPrevented ||
				(event.target instanceof Element && event.target.closest('input,textarea,[contenteditable],[role="dialog"]'))) return
			const data = event.clipboardData
			if (!data || data.files.length || data.getData('text/html').includes('<tldraw')) return
			const text = data.getData('text/plain').trim()
			if (!/^https?:\/\/\S+$/i.test(text) || !URL.canParse(text)) return
			event.preventDefault()
			event.stopPropagation()
			const { defaultW: w, defaultH: h, ...link } = parseLinkEmbed(text)
			const center = editor.getViewportPageBounds().center
			const id = createShapeId()
			editor.markHistoryStoppingPoint('Paste link')
			editor.createShape({ id, type: 'board-link', x: center.x - w / 2, y: center.y - h / 2,
				props: { ...link, w, h, description: '' } }).select(id)
			void fetchLinkMetadata(link.url, link.provider).then(meta => {
				if (editorRef.current !== editor || !editor.getShape(id)) return
				const props = Object.fromEntries(Object.entries(meta).filter(([, value]) => value))
				editor.run(() => { editor.updateShape({ id, type: 'board-link', props }) }, { history: 'ignore' })
			})
		}
		const onArrow = (event: KeyboardEvent) => {
			const inField = event.target instanceof Element && event.target.closest('input,textarea,[contenteditable],[role="dialog"],[role="menu"]')
			// I / O / M / J / K / L review a lone selected video (boardVideoReview.ts).
			if (!inField && !event.repeat && handleVideoReviewKey(editor, event)) {
				event.preventDefault()
				event.stopPropagation()
				return
			}
			if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.altKey || event.shiftKey || event.ctrlKey || event.metaKey || inField) return
			const shape = editor.getOnlySelectedShape()
			const editingId = editor.getEditingShapeId()
			if (!shape || (editingId && editingId !== shape.id)) return
			const delta = event.key === 'ArrowLeft' ? -1 : 1
			const gif = getGifController(shape.id)
			if (gif) {
				event.preventDefault()
				event.stopPropagation()
				gif.step(delta)
				return
			}
			if (shape.type === 'video' && stepVideoShape(shape.id, delta)) {
				event.preventDefault()
				event.stopPropagation()
			}
		}
		window.addEventListener('paste', onPaste, true)
		window.addEventListener('keydown', onArrow, true)
		return () => {
			window.removeEventListener('paste', onPaste, true)
			window.removeEventListener('keydown', onArrow, true)
		}
	}, [editor, focusShapeId])

	useEffect(() => {
		if (!editor || !activeBoard) return
		const onKey = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault()
				setSidePanelTab((cur) => (cur === 'search' ? null : 'search'))
				return
			}
			const inField = e.target instanceof Element && e.target.closest('input, textarea, [contenteditable], [role="dialog"], [role="menu"]')
			if (inField || editor.getEditingShapeId() || focusShapeId) return
			if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'm') {
				e.preventDefault()
				setShowMinimap((m) => !m)
			} else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === ' ') {
				const selected = editor.getSelectedShapes().find((s) => s.type === 'image' || s.type === 'video' || s.type === 'board-link')
				if (selected && editor.isIn('select.idle')) {
					e.preventDefault()
					setFocusShapeId(selected.id)
				}
			}
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [editor, activeBoard, focusShapeId])

	const setDarkBoard = (darkMode: boolean) => {
		setDarkOverride(undefined)
		updateBoardSettings({ darkMode })
	}

	const runFolderImport = async (files: File[], label: string, point?: { x: number; y: number }) => {
		const ed = editorRef.current
		if (!ed || !files.length) return
		folderAbortRef.current?.abort()
		const abort = new AbortController()
		folderAbortRef.current = abort
		const onProgress = (progress: FolderImportProgress) => setFolderProgress(progress)
		// Files that belong to placeholders from an unfinished import fill them in place; the rest import as new.
		const { matched, unmatched } = matchFilesToPlaceholders(ed, findUnfinishedImports(ed), files)
		if (matched.length) {
			ed.markHistoryStoppingPoint('Finish import')
			await hydratePlaceholders(ed, matched, unmatched.length ? `${matched.length} unfinished files` : label, onProgress, abort.signal)
		}
		if (unmatched.length && !abort.signal.aborted) {
			const origin = point ?? ed.getViewportPageBounds().center
			await importMediaFilesWithPlaceholders(ed, unmatched, origin, label, onProgress, abort.signal)
		}
		setTimeout(() => {
			setFolderProgress((cur) => (cur && cur.completed >= cur.total ? null : cur))
		}, 1800)
	}

	const handleCanvasDropCapture = (event: React.DragEvent<HTMLDivElement>) => {
		fileDragDepth.current = 0
		setIsFileOverCanvas(false)
		if (!editorRef.current || editorRef.current.getIsReadonly()) return
		// While placeholders wait for their files, any file drop goes through the folder import so it can fill them.
		const resuming = event.dataTransfer.types.includes('Files') && findUnfinishedImports(editorRef.current).length > 0
		if (!resuming && !dataTransferHasFolderOrBulkMedia(event.dataTransfer)) return
		event.preventDefault()
		event.stopPropagation()
		const dropPoint = editorRef.current.screenToPage({ x: event.clientX, y: event.clientY })
		const dt = event.dataTransfer
		setFolderProgress({ label: 'Scanning folder…', completed: 0, total: 1, failed: 0, phase: 'scanning', cancelled: false })
		void extractMediaFromDataTransfer(dt).then(({ entries, folderName }) => {
			if (!entries.length) {
				setFolderProgress(null)
				return
			}
			void runFolderImport(entries.map((e) => e.file), folderName, dropPoint)
		})
	}

	const downloadBackup = async (target: BoardMeta | undefined = activeBoard) => {
		// From Home there is no live editor, so the backup is read from the board's stored copy.
		const editor = target && target.id === activeBoard?.id ? editorRef.current : null
		if (!target || (activeBoard && !editor) || backupBusy) return
		setBackupBusy(true)
		setBackupMessage('')
		try {
			const file = await exportBoardBackup(editor, target)
			const url = URL.createObjectURL(file)
			const link = document.createElement('a')
			link.href = url
			const name = target.name.replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 100)
			link.download = `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.board`
			document.body.append(link)
			link.click()
			link.remove()
			window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
			setBackupMessage('Backup ready. Keep the downloaded file somewhere you can access again.')
		} catch (error) {
			setBackupMessage(error instanceof Error ? error.message : 'Unable to export this board.')
		} finally {
			setBackupBusy(false)
		}
	}

	const restoreBackup = async (file: File) => {
		if (backupBusy) return
		setBackupBusy(true)
		setBackupMessage('')
		try {
			const board = await restoreBoardBackup(file)
			commitBoards([board, ...loadBoards()])
			if (cloudReady) scheduleSync()
			setBackupMessage(`Restored “${board.name}” as a new board.`)
		} catch (error) {
			setBackupMessage(error instanceof Error ? error.message : 'Unable to restore this backup.')
		} finally {
			setBackupBusy(false)
		}
	}

	const newBoard = () => {
		if (backupBusy || cloudBusyRef.current) return
		setCloudStatus('')
		setBoardDialog({ kind: 'new' })
	}

	const createNamedBoard = (name: string) => {
		const board = createBoardMeta(name)
		commitBoards([board, ...loadBoards()])
		if (cloudReady) scheduleSync()
		localStorage.setItem(ACTIVE_BOARD_STORAGE_KEY, board.id)
		setActiveBoardId(board.id)
	}

	const duplicateBoard = async (board: BoardMeta) => {
		if (backupBusy) return
		setBackupBusy(true)
		setBackupMessage('')
		try {
			// A duplicate is a backup restored straight away: same document and media, new id and storage.
			const { manifest, parts } = await collectBoardBackup(null, board)
			const copy = await restoreBoardParts({ ...manifest, name: `${board.name} copy` }, async (_entry, index) => parts[index])
			commitBoards([copy, ...loadBoards()])
			if (cloudReady) scheduleSync()
			setBackupMessage(`Duplicated “${board.name}”.`)
		} catch (error) {
			setBackupMessage(error instanceof Error ? error.message : 'Unable to duplicate this board.')
		} finally {
			setBackupBusy(false)
		}
	}

	const renameBoard = (board: BoardMeta) => {
		setBoardDialog({ kind: 'rename', board })
	}

	const commitRenameBoard = (board: BoardMeta, name: string) => {
		if (!name || name === board.name) return
		commitBoards(loadBoards().map((item) => item.id === board.id ? { ...item, name, cloudDirty: crypto.randomUUID(), updatedAt: new Date().toISOString() } : item))
		if (cloudReady) scheduleSync()
	}

	const deleteBoard = (board: BoardMeta) => {
		setBoardDialog({ kind: 'delete', board })
	}

	const commitDeleteBoard = (board: BoardMeta) => {
		commitBoards(loadBoards().filter((item) => item.id !== board.id))
	}

	const saveLicense = async () => {
		const value = licenseDraft.trim()
		if (!value) return
		if (LOCAL_ONLY) {
			localStorage.setItem(LICENSE_STORAGE_KEY, value)
			setLicenseKey(value)
			setLicenseDraft('')
			setLicenseError('')
			setEditingLicense(false)
			return
		}
		try {
			const saved = await saveCloudLicense(value)
			localStorage.setItem(LICENSE_STORAGE_KEY, saved)
			setLicenseKey(saved)
			setLicenseDraft('')
			setLicenseError('')
			setEditingLicense(false)
			setCloudReady(true)
		} catch (error) {
			setLicenseError(error instanceof Error ? error.message : 'Could not save the Board license.')
		}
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
		const startedAt = Date.now()
		setMiroProgress({ label: 'Reading the Miro board', detail: 'Discovering board size…', completed: 0, total: null, startedAt })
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
				const reportedTotal = typeof page.total === 'number' && page.total > 0 ? page.total : null
				setMiroProgress({ label: 'Reading the Miro board', detail: `${items.length}${reportedTotal ? ` of ${reportedTotal}` : ''} items found · page ${pageCount}`, completed: items.length, total: reportedTotal, startedAt })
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
			setMiroProgress({ label: 'Analysis complete', detail: `${items.length} items ready to import`, completed: items.length, total: items.length || 1, startedAt })
		} catch (error) {
			setMiroStatus('error')
			setMiroMessage(error instanceof Error ? error.message : 'Unable to analyze the Miro board.')
			setMiroProgress(null)
		}
	}

	const importBoard = async () => {
		const editor = editorRef.current
		if (!editor || !miroItems.length) return
		setMiroStatus('loading')
		setMiroMessage('Converting Miro items…')
		const startedAt = Date.now()
		setMiroProgress({ label: 'Preparing import', detail: `${miroItems.length} items queued`, completed: 0, total: null, startedAt })
		try {
			const updateProgress = (progress: MiroImportProgress) => setMiroProgress({
				label: progress.label,
				detail: progress.phase === 'images' ? 'Images take most of the time; downloads run four at once.' : `${progress.completed} of ${progress.total || 0}`,
				completed: progress.overallCompleted,
				total: progress.overallTotal,
				startedAt,
			})
			const result = await importMiroItems(editor, miroItems, miroToken.trim(), getMiroBoardId(miroBoard), updateProgress)
			if (activeBoard) commitBoards(loadBoards().map((board) => board.id === activeBoard.id ? { ...board, updatedAt: new Date().toISOString() } : board))
			setMiroStatus('done')
			setMiroMessage(`Imported ${result.imported} items, including ${result.imagesImported} original images${result.imagePlaceholders ? `; ${result.imagePlaceholders} images became placeholders` : ''}${result.coordinateFallbacks ? `; ${result.coordinateFallbacks} unresolved parent coordinates` : ''}${result.imageFailures.length ? `. First image error: ${result.imageFailures[0]}` : ''}.`)
		} catch (error) {
			setMiroStatus('error')
			setMiroMessage(error instanceof Error ? error.message : 'Unable to import the Miro board.')
			setMiroProgress(null)
		}
	}

	if (licenseLoading && !licenseKey) return <main className="license-screen"><p role="status">Opening {BOARD_NAME}…</p></main>
	const shownBoards = sortBoards(boards, homeSort, homeQuery)
	const homeSearching = homeQuery.trim().length > 0

	if (!licenseKey || editingLicense) return (
		<main className="license-screen"><section className="license-card">
			<div className="brand-mark"><Sparkles size={20} /></div><p className="eyebrow">{BOARD_NAME} setup</p><h1>{licenseKey ? `Update ${BOARD_NAME} license` : `Activate ${BOARD_NAME}`}</h1>
			{DESKTOP_PRODUCTION ? (
				<>
					<p>Paste your tldraw license key to activate Board on this computer. It is stored locally on this device.</p>
					{licenseError && <p role="alert">{licenseError}</p>}
					<label>tldraw license key<textarea value={licenseDraft} onChange={(event) => setLicenseDraft(event.target.value)} autoFocus autoComplete="off" spellCheck={false} placeholder="Paste the key here, never in chat" /></label>
					<Button className="license-submit" type="button" onClick={saveLicense} disabled={!licenseDraft.trim()}>Save license</Button>
					{licenseKey && <Button variant="outline" type="button" onClick={() => { setEditingLicense(false); setLicenseDraft(''); setLicenseError('') }}>Cancel</Button>}
				</>
			) : (
				<>
					<p>If this account is new, add your tldraw license once. To transfer an existing license, open Board on the computer where it is already saved.</p>
					{licenseError && <p role="alert">{licenseError}</p>}
					<details><summary>Set up a new workspace license</summary><label>tldraw license key<textarea value={licenseDraft} onChange={(event) => setLicenseDraft(event.target.value)} autoComplete="off" spellCheck={false} placeholder="Paste the key here, never in chat" /></label>
					<Button className="license-submit" type="button" onClick={saveLicense} disabled={!licenseDraft.trim()}>Save license</Button></details>
					<Button variant="outline" type="button" onClick={() => window.location.reload()}>Check account again</Button>
				</>
			)}
		</section></main>
	)

	if (!activeBoard) return (
		<main className="home-shell">
			{cloudDialog}
			<BoardPromptDialog
				open={boardDialog?.kind === 'new'}
				onOpenChange={(open) => { if (!open) setBoardDialog(null) }}
				icon={<Plus size={19} />}
				title="New board"
				description="Create a private local canvas for your images, motion references, and notes."
				label="Board name"
				placeholder="e.g. Form OS, Moodboard, Campaign…"
				submitLabel="Create board"
				onSubmit={createNamedBoard}
			/>
			<BoardPromptDialog
				open={boardDialog?.kind === 'rename'}
				onOpenChange={(open) => { if (!open) setBoardDialog(null) }}
				icon={<Pencil size={18} />}
				title="Rename board"
				label="Board name"
				placeholder="Enter board name"
				initialValue={boardDialog?.kind === 'rename' ? boardDialog.board.name : ''}
				submitLabel="Save name"
				onSubmit={(name) => {
					if (boardDialog?.kind === 'rename') commitRenameBoard(boardDialog.board, name)
				}}
			/>
			<BoardConfirmDialog
				open={boardDialog?.kind === 'delete'}
				onOpenChange={(open) => { if (!open) setBoardDialog(null) }}
				icon={<Trash2 size={18} />}
				title={boardDialog?.kind === 'delete' ? `Remove “${boardDialog.board.name}”?` : 'Remove board?'}
				description="It will be removed from Home. Its local data remains recoverable in this profile."
				confirmLabel="Remove board"
				danger
				onConfirm={() => {
					if (boardDialog?.kind === 'delete') commitDeleteBoard(boardDialog.board)
				}}
			/>
			<header className="home-header"><div className="home-brand"><span className="brand-mark" aria-hidden="true"><Layers size={17} /></span><span>{BOARD_NAME}</span></div><div className="home-backup-actions">
					{LOCAL_ONLY ? <span className="home-local-pill">Local only</span> : <Button variant="outline" type="button" onClick={() => setShowCloud(true)}>{cloudLabel}</Button>}
					{DESKTOP_PRODUCTION && <Button variant="outline" type="button" onClick={() => { setLicenseDraft(''); setLicenseError(''); setEditingLicense(true) }}>License</Button>}
					<input ref={backupInputRef} type="file" accept=".board,application/octet-stream" hidden onChange={(event) => {
						const file = event.currentTarget.files?.[0]
						event.currentTarget.value = ''
						if (file) void restoreBackup(file)
					}} />
					<Button variant="outline" type="button" disabled={backupBusy} onClick={() => backupInputRef.current?.click()}><Upload size={16} />{backupBusy ? 'Restoring…' : 'Restore backup'}</Button>
					<Button className="home-new-button" type="button" disabled={backupBusy} onClick={newBoard}><Plus size={17} />New board</Button>
				</div></header>
			<section className="home-screen">
				{backupMessage && <p role="status">{backupMessage}</p>}
				{syncNotice}
				{conflictNotices}
				{cloudProgress && <p className="board-sync-progress" role="status">{cloudProgress}</p>}
				<div className="home-section-heading"><div><h1>Boards</h1><span>{homeQuery.trim() ? `${shownBoards.length} of ${boards.length}` : boards.length} {boards.length === 1 ? 'board' : 'boards'}</span></div>
					{boards.length >= HOME_TOOLS_MIN_BOARDS && <HomeTools query={homeQuery} onQuery={setHomeQuery} sort={homeSort} onSort={setHomeSort} />}</div>
				<section className="board-grid" aria-label="Your boards">
					{shownBoards.map((board) => <article className="board-card" key={board.id}>
						<button className="board-card-open" type="button" disabled={backupBusy} onClick={() => {
							const remote = cloudBoards.find((item) => item.id === board.cloud?.id && item.rev !== board.cloud.rev)
							const current = loadBoards().find((item) => item.id === board.id)
							if (remote && current?.cloudDirty === null) openRemote(remote, current)
							else openBoard(board.id)
						}}><span className={`board-preview preview-${boards.indexOf(board) % 4}${thumbnails[board.id] ? ' has-thumbnail' : ''}`}>{thumbnails[board.id]
								? <img className="board-preview-image" src={thumbnails[board.id].url} style={{ background: thumbnails[board.id].background }} alt="" draggable={false} />
								: <><span className="preview-grid" /><strong aria-hidden="true">{board.name.slice(0, 1).toUpperCase()}</strong></>}</span><span className="board-card-copy"><strong>{board.name}</strong><small title={new Date(board.updatedAt).toLocaleString()}>{formatEdited(board.updatedAt, homeNow)}</small></span></button>
						<BoardCardMenu board={board} disabled={backupBusy} onRename={() => renameBoard(board)} onDuplicate={() => void duplicateBoard(board)}
							onBackup={() => void downloadBackup(board)} onRemove={() => deleteBoard(board)} />
					</article>)}
					{cloudBoards.filter((remote) => !homeSearching || remote.name.toLocaleLowerCase().includes(homeQuery.trim().toLocaleLowerCase())).filter((remote) => !boards.some((board) => board.cloud?.id === remote.id && (board.cloud.rev === remote.rev || board.cloudDirty === null))).map((remote) =>
						<article className="board-card" key={remote.id}>
							<button className="board-card-open" type="button" disabled={cloudBusy} onClick={() => openRemote(remote)}>
								<span className="board-preview preview-0"><span className="preview-grid" /><strong>{remote.name.slice(0, 1).toUpperCase()}</strong></span>
								<span className="board-card-copy"><strong>{remote.name}</strong><small>Cloud</small></span>
							</button>
						</article>
					)}
					{boards.length > 0 && !homeSearching && <button className="board-card board-card-new" type="button" disabled={backupBusy} onClick={newBoard}><span className="board-card-new-icon"><Plus size={20} /></span><span>New board</span></button>}
					{homeSearching && shownBoards.length === 0 && <p className="home-no-results">No boards match “{homeQuery.trim()}”.</p>}
					{boards.length === 0 && cloudBoards.length === 0 && <div className="empty-home"><span className="empty-icon"><FolderOpen size={26} /></span><h2>No boards yet</h2><p>Create a private canvas for your next idea.</p><Button type="button" disabled={backupBusy} onClick={newBoard}><Plus size={16} />Create board</Button></div>}
				</section>
			</section>
		</main>
	)

	return (
		<main className={`board-shell board-view ${darkBoard ? 'is-dark-board' : ''}`}>
			{cloudDialog}
			<header className="board-header">
				<div className="board-header-left">
					<div className="whiteboard-title">
						<Button className="home-button" variant="ghost" size="icon" type="button" onClick={goHome} aria-label="All boards" title="All boards"><ArrowLeft size={19} /></Button>
						<span className="board-header-thumbnail" aria-hidden="true">{thumbnails[activeBoard.id]
							? <img src={thumbnails[activeBoard.id].url} alt="" />
							: <Layers size={14} />}</span>
						<div className="current-board"><strong>{activeBoard.name}</strong></div>
					</div>
					{editor && <BoardPages editor={editor} />}
				</div>
				<div className="board-header-actions">
						{!LOCAL_ONLY && <Button className="whiteboard-sync" variant="ghost" size="sm" type="button" onClick={() => setShowCloud(true)} aria-label="Cloud sync" title={cloudLabel} data-synced={cloudLabel === 'Synced'}>
						{cloudLabel === 'Synced' ? <Check size={15} /> : <Cloud size={15} />}<span>{cloudLabel}</span>
					</Button>}
					<div className="whiteboard-canvas-actions">
						<Button variant="ghost" size="icon" type="button" aria-label="Search and tags" title="Search & tags (Ctrl+K)" onClick={() => setSidePanelTab((t) => (t === 'search' ? null : 'search'))}><Search size={16} /></Button>
						<Button variant="ghost" size="icon" type="button" aria-label="Layers panel" title="Layers & Similar" onClick={() => setSidePanelTab((t) => (t === 'layers' ? null : 'layers'))}><Layers size={16} /></Button>
						<CanvasMenu settings={activeBoard.settings} dark={darkBoard} onChange={updateBoardSettings} onDark={setDarkBoard} />
						<Button variant="ghost" size="icon" type="button" aria-label={darkBoard ? 'Light board' : 'Dark board'} title={darkBoard ? 'Switch to light board' : 'Switch to dark board'} onClick={() => setDarkBoard(!darkBoard)}>{darkBoard ? <Sun size={16} /> : <Moon size={16} />}</Button>
						<Button variant="ghost" size="icon" type="button" aria-label="Version history" title="Version history" onClick={() => setShowVersions(true)}><History size={16} /></Button>
						<Dropdown.Root modal={false}>
							<Dropdown.Trigger asChild><Button variant="ghost" size="icon" type="button" aria-label="More board actions" title="More board actions"><Ellipsis size={17} /></Button></Dropdown.Trigger>
							<Dropdown.Portal><Dropdown.Content className="board-control-menu" align="end" sideOffset={8}>
								<Dropdown.Item onSelect={() => setShowMiroImport(true)}><CloudDownload size={15} /> Import from Miro</Dropdown.Item>
								<Dropdown.Item onSelect={() => { setBackupMessage(''); setShowBackup(true) }}><Download size={15} /> Board backup</Dropdown.Item>
								{DESKTOP_PRODUCTION && <Dropdown.Item onSelect={() => { setLicenseDraft(''); setLicenseError(''); setEditingLicense(true) }}><Sparkles size={15} /> tldraw license</Dropdown.Item>}
							</Dropdown.Content></Dropdown.Portal>
						</Dropdown.Root>
					</div>
				</div>
			</header>
			<div className="canvas-workspace" style={{ '--board-background': getBoardBackground(activeBoard.settings, darkBoard) } as React.CSSProperties}>
				<div className="canvas-area" onDropCapture={handleCanvasDropCapture}
					onDragEnterCapture={event => {
						if (!editorRef.current || editorRef.current.getIsReadonly() || !event.dataTransfer.types.includes('Files')) return
						fileDragDepth.current++
						setIsFileOverCanvas(true)
					}}
					onDragLeaveCapture={() => {
						fileDragDepth.current = Math.max(0, fileDragDepth.current - 1)
						if (fileDragDepth.current === 0) setIsFileOverCanvas(false)
					}}>
					{isFileOverCanvas && <div className="board-drop-cue" role="status">Drop files on the canvas</div>}
					{syncNotice}
					{folderProgress && (
						<div className="board-folder-progress" role="status" aria-live="polite">
							<div className="board-folder-progress-top">
								<strong>
									{folderProgress.phase === 'scanning'
										? 'Scanning folder…'
										: folderProgress.phase === 'placing'
											? `Placing ${folderProgress.total} placeholders…`
											: `Importing ${folderProgress.label} · ${folderProgress.completed} / ${folderProgress.total}`}
								</strong>
								<button type="button" aria-label="Cancel import" onClick={() => { folderAbortRef.current?.abort(); setFolderProgress(null) }}>
									<X size={14} />
								</button>
							</div>
							<div className="board-folder-progress-bar">
								<span style={{ width: `${Math.min(100, Math.round((folderProgress.completed / Math.max(folderProgress.total, 1)) * 100))}%` }} />
							</div>
						</div>
					)}
					{editor && !folderProgress && (
						<UnfinishedImportBar editor={editor} onFinish={(files) => void runFolderImport(files, files.length === 1 ? files[0].name : `${files.length} files`)} />
					)}
					<Tldraw key={activeBoard.persistenceKey} persistenceKey={activeBoard.persistenceKey} licenseKey={licenseKey === LOCAL_DEV_LICENSE ? undefined : licenseKey} maxAssetSize={MAX_MEDIA_SIZE} themes={boardThemes} overlayUtils={boardOverlays} options={BOARD_OPTIONS} user={VIEW_DARK !== undefined ? viewUser : undefined} cameraOptions={BOARD_CAMERA_OPTIONS} components={BOARD_COMPONENTS} shapeUtils={BOARD_SHAPE_UTILS} onMount={mountEditor} />
					{editor && (
						<BoardCanvasControls
							editor={editor}
							showMinimap={showMinimap}
							onToggleMinimap={() => setShowMinimap((m) => !m)}
							onOpenCloudImport={() => setShowCloudImport(true)}
							onOpenMiroImport={() => setShowMiroImport(true)}
							onImportFolderFiles={(files, label) => void runFolderImport(files, label)}
							namingConfig={namingConfig}
							onNamingConfigChange={updateNamingConfig}
							mediaLabels={mediaLabels}
							onMediaLabelsChange={updateMediaLabels}
						/>
					)}
					{editor && showMinimap && <BoardMinimap editor={editor} onClose={() => setShowMinimap(false)} />}
					{editor && <BoardReviewNotes editor={editor} fallback={sidePanelTab &&
						<BoardSidePanel editor={editor} tab={sidePanelTab} onTabChange={setSidePanelTab} onClose={() => setSidePanelTab(null)} />
					} />}
					{editor && focusShapeId && <FocusView editor={editor} initialShapeId={focusShapeId} onClose={() => setFocusShapeId(null)} />}
				</div>
			</div>
			{editor && <CloudImportDialog editor={editor} open={showCloudImport} onOpenChange={setShowCloudImport} />}
			<VersionHistoryDialog editor={editor} boardId={activeBoard.id} open={showVersions} onOpenChange={setShowVersions}
				shapeUtils={BOARD_SHAPE_UTILS} licenseKey={licenseKey === LOCAL_DEV_LICENSE ? undefined : licenseKey} />
			<Dialog open={showBackup} onOpenChange={(open) => {
				if (!backupBusy) {
					setShowBackup(open)
					if (!open) setBackupMessage('')
				}
			}}><DialogContent className="miro-modal whiteboard-dialog">
				<div className="modal-icon"><Download size={20} /></div><DialogTitle>Back up this board</DialogTitle>
				<DialogDescription>Download an editable copy with its media. Restore it from Home on any device.</DialogDescription>
				<Button className="dialog-action" type="button" disabled={backupBusy || !editorRef.current} onClick={() => void downloadBackup()}>{backupBusy ? 'Preparing backup…' : 'Download backup'}</Button>
				{backupMessage && <p role="status">{backupMessage}</p>}
			</DialogContent></Dialog>
			<Dialog open={showMiroImport} onOpenChange={setShowMiroImport}><DialogContent className="miro-modal whiteboard-dialog">
				<div className="modal-icon"><CloudDownload size={20} /></div><DialogTitle>Import a Miro board</DialogTitle>
				<DialogDescription>The token stays in this browser tab only. Board sends it only to Miro's API.</DialogDescription>
				<label>Miro board URL<input value={miroBoard} onChange={(event) => setMiroBoard(event.target.value)} spellCheck={false} /></label>
				<label>Read-only access token<input type="password" value={miroToken} onChange={(event) => setMiroToken(event.target.value)} autoComplete="off" placeholder="Paste the token here, never in chat" /></label>
				<Button className="dialog-action" type="button" onClick={analyzeMiroBoard} disabled={miroStatus === 'loading'}>{miroStatus === 'loading' ? 'Working…' : 'Analyze board'}</Button>
				{miroItems.length > 0 && miroStatus !== 'loading' && <Button className="dialog-action" type="button" onClick={importBoard}>Import {miroItems.length} items into Board</Button>}
				{miroProgress && <ImportProgress progress={miroProgress} />}
				{miroMessage && <p className={`analysis-result ${miroStatus}`}>{miroMessage}</p>}
			</DialogContent></Dialog>
		</main>
	)
}

function ImportProgress({ progress }: { progress: MiroProgress }) {
	const percent = progress.total ? Math.min(100, Math.round((progress.completed / progress.total) * 100)) : null
	const elapsedSeconds = Math.max(0, (Date.now() - progress.startedAt) / 1000)
	const remainingSeconds = percent && percent < 100 && elapsedSeconds >= 1
		? (elapsedSeconds / Math.max(progress.completed, 1)) * Math.max((progress.total ?? 0) - progress.completed, 0)
		: null
	return <div className="import-progress" role="status" aria-live="polite">
		<div className="progress-heading"><strong>{progress.label}</strong><span>{percent === null ? 'Scanning…' : `${percent}%`}</span></div>
		<div className={`progress-track ${percent === null ? 'indeterminate' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}><span style={percent === null ? undefined : { width: `${percent}%` }} /></div>
		<div className="progress-meta"><span>{progress.detail}</span><span>{percent === 100 ? `Completed in ${formatDuration(elapsedSeconds)}` : remainingSeconds !== null ? `About ${formatDuration(remainingSeconds)} remaining` : 'Calculating time…'}</span></div>
	</div>
}

export default App
