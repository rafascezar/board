import { useEffect, useRef, useState } from 'react'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { boardThemes, boardOverlays } from './BoardGuides'
import './boardGroups'
import { createShapeId, createTLStore, getUserPreferences, loadSnapshot, Tldraw, useTldrawCurrentUser, type Editor, type TLAssetId, type TLComponents, type TLRecord, type TLShapeId, type TLUserPreferences } from 'tldraw'
import { importMiroItems, type MiroImportProgress, type MiroItem } from './miroImport'
import { collectBoardBackup, exportBoardBackup, listEmptyLocalMediaIds, restoreBoardBackup, restoreBoardParts } from './boardBackup'
import { BoardHomeScreen, BoardLogo, InlineName, saveItemCount, useBoardPresence, useMinuteClock } from './BoardHome'
import {
	CloudAuthError,
	CloudRevisionConflict,
	deleteCloudBoardCover,
	fetchCloudBoardCover,
	fetchCloudBoardPayload,
	fetchCloudCoverImageBlob,
	fetchCloudMediaOriginal,
	getCloudLicense,
	isRemoteTokenClient,
	listCloudBoards,
	listCloudBoardsWithTrash,
	loadDeviceToken,
	pullCloudBoard,
	pullCloudBoardDelta,
	pushCloudBoard,
	saveCloudLicense,
	trashCloudBoard,
	uploadCloudBoardCover,
	type CloudBoard,
} from './workspaceSync'
import { CloudAuthDialog } from './CloudAuthDialog'
import { connectLiveBoardSync, type LiveSyncStatus } from './liveBoardSync'
import {
	clearLazyAssetMap,
	getLazyAssetMap,
	getPendingLazyAssetIds,
	hydrateLazyAssetBatch,
	installHydratedAssetResolver,
	revokeHydratedAssetUrls,
} from './lazyMedia'
import { inspectTldrawLicense } from './tldrawLicenseCheck'
import { BOARD_NAME } from './version'
import { boardStorageKey, createBoardMeta, loadBoards, saveBoards, type BoardMeta } from './boards'
import { BoardBackground } from './gpuImageLayer'
import { boardGrid, CanvasMenu, getBoardBackground, getGridStyle, type BoardSettings } from './BoardCanvasGrid'
import { BoardImageShapeUtil, BoardVideoShapeUtil } from './BoardImageShape'
import { BoardArrowShapeUtil, BoardDrawShapeUtil, BoardHighlightShapeUtil } from './BoardInkShapes'
import { BoardFrameShapeUtil, registerFrameAutoGrow } from './BoardFrameShape'
import { BoardNoteShapeUtil, registerBoardStickyNotes } from './BoardNoteShape'
import { BoardStickyStackShapeUtil } from './BoardStickyStackShape'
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
import { VersionHistoryPanel, useAutoVersions } from './VersionHistory'
import {
	createThumbnailScheduler,
	deleteBoardThumbnail,
	getBoardThumbnail,
	loadBoardThumbnails,
	renderCoverFromCloudManifest,
	saveBoardThumbnail,
} from './boardThumbnails'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { BoardConfirmDialog } from './components/BoardActionDialog'
import { ArrowLeft, Check, Cloud, CloudDownload, Download, Ellipsis, History, Layers, Moon, Search, Sparkles, Sun, Trash2, X } from 'lucide-react'

const LICENSE_STORAGE_KEY = 'board.tldraw.license.v1'
// Local development runs without the Site backend; tldraw needs no key on localhost.
const LOCAL_DEV_LICENSE = 'local-dev'
// The Tauri desktop shell also runs without the Site backend for now,
// but production desktop builds still require a runtime tldraw license key.
const IS_DESKTOP = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
const USE_DEV_LICENSE = import.meta.env.DEV && !IS_DESKTOP
const DESKTOP_PRODUCTION = IS_DESKTOP && !import.meta.env.DEV
const INITIAL_PAIR_CODE = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('pair')?.trim() || null : null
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
const BOARD_SHAPE_UTILS = [
	BoardImageShapeUtil,
	BoardVideoShapeUtil,
	BoardLinkCardShapeUtil,
	BoardFrameShapeUtil,
	BoardDrawShapeUtil,
	BoardHighlightShapeUtil,
	BoardArrowShapeUtil,
	BoardNoteShapeUtil,
	BoardStickyStackShapeUtil,
]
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
	const coverSyncInFlightRef = useRef<Set<string>>(new Set())
	const coverManifestTriedRef = useRef<Set<string>>(new Set())
	const [thumbnails, setThumbnails] = useState<Record<string, { url: string; background: string }>>({})
	const [thumbnailRevision, setThumbnailRevision] = useState(0)
	const [editor, setEditor] = useState<Editor | null>(null)
	const [showCloud, setShowCloud] = useState(() => Boolean(INITIAL_PAIR_CODE))
	const [pairCode, setPairCode] = useState<string | null>(INITIAL_PAIR_CODE)
	const [cloudReady, setCloudReady] = useState(false)
	const [licenseLoading, setLicenseLoading] = useState(true)
	const [licenseError, setLicenseError] = useState('')
	const [cloudBoards, setCloudBoards] = useState<CloudBoard[]>([])
	const [cloudStatus, setCloudStatus] = useState('')
	const [cloudBusy, setCloudBusy] = useState(false)
	const [cloudProgress, setCloudProgress] = useState('')
	const [liveStatus, setLiveStatus] = useState<LiveSyncStatus>('disconnected')
	const [pendingOfflineCount, setPendingOfflineCount] = useState(0)
	const cloudBusyRef = useRef(false)
	const syncWorkspaceRef = useRef<() => Promise<void>>(async () => {})
	const syncTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
	const [licenseKey, setLicenseKey] = useState(() => localStorage.getItem(LICENSE_STORAGE_KEY) ?? (USE_DEV_LICENSE ? LOCAL_DEV_LICENSE : ''))
	const [licenseDraft, setLicenseDraft] = useState('')
	const [editingLicense, setEditingLicense] = useState(false)
	const [tldrawGated, setTldrawGated] = useState(false)
	const licenseCheck = inspectTldrawLicense(licenseKey)
	const [showBackup, setShowBackup] = useState(false)
	const [showVersions, setShowVersions] = useState(false)
	const [backupBusy, setBackupBusy] = useState(false)
	const [backupMessage, setBackupMessage] = useState('')
	// Home's toast offers "Open" for a board that was just restored or duplicated.
	const [toastBoardId, setToastBoardId] = useState<string | null>(null)
	// A board just made from "New board" opens with its name ready to type.
	const [renamingTitle, setRenamingTitle] = useState(false)
	const homeNow = useMinuteClock()
	// New boards and renames happen inline on Home; only removal asks first.
	const [boardDialog, setBoardDialog] = useState<{ kind: 'delete'; board: BoardMeta } | null>(null)
	const [showMiroImport, setShowMiroImport] = useState(false)
	const [miroToken, setMiroToken] = useState('')
	const [miroBoard, setMiroBoard] = useState('https://miro.com/app/board/uXjVEMnc8nQ=/')
	const [miroItems, setMiroItems] = useState<MiroItem[]>([])
	const [miroStatus, setMiroStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
	const [miroMessage, setMiroMessage] = useState('')
	const [miroProgress, setMiroProgress] = useState<MiroProgress | null>(null)
	const [miroImported, setMiroImported] = useState(false)
	// Explo_04 import steps: 1 connect · 2 analysed · 3 importing or done.
	const miroStep = miroImported || (miroStatus === 'loading' && miroItems.length > 0) ? 3 : miroItems.length > 0 ? 2 : 1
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

	const clearPairCode = () => {
		setPairCode(null)
		if (typeof window !== 'undefined' && window.location.search.includes('pair=')) {
			const nextUrl = new URL(window.location.href)
			nextUrl.searchParams.delete('pair')
			window.history.replaceState(null, '', nextUrl.toString())
		}
	}

	const bootstrapCloud = async () => {
		if (isRemoteTokenClient()) {
			const token = await loadDeviceToken()
			if (!token) {
				setCloudReady(false)
				setCloudStatus('')
				setLicenseLoading(false)
				return
			}
		}
		try {
			const saved = await getCloudLicense()
			const local = localStorage.getItem(LICENSE_STORAGE_KEY)
			const key = saved ?? (local && local !== LOCAL_DEV_LICENSE ? await saveCloudLicense(local) : '')
			if (key) {
				localStorage.setItem(LICENSE_STORAGE_KEY, key)
				setLicenseKey(key)
			}
			setLicenseError('')
			setCloudStatus('')
			setCloudReady(true)
		} catch (error) {
			if (error instanceof CloudAuthError) {
				setCloudReady(false)
				setCloudStatus('')
				if (INITIAL_PAIR_CODE) setShowCloud(true)
			} else {
				const message = error instanceof Error ? error.message : 'Could not load the Board account.'
				setLicenseError(message)
				setCloudStatus(message)
			}
		} finally {
			setLicenseLoading(false)
		}
	}

	useEffect(() => {
		void bootstrapCloud()
	}, [])

	const runCloud = async (work: () => Promise<void>) => {
		if (cloudBusyRef.current) return
		cloudBusyRef.current = true
		setCloudBusy(true)
		try {
			await work()
		} catch (error) {
			if (error instanceof CloudAuthError) {
				setCloudReady(false)
				setLiveStatus('disconnected')
				setCloudStatus('')
			} else {
				setCloudStatus(error instanceof Error ? error.message : 'Cloud sync failed.')
			}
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
			let trashedIds: string[] = []
			const failures: string[] = []
			try {
				const listing = await listCloudBoardsWithTrash()
				remote = listing.boards
				trashedIds = listing.trashedIds
			} catch (error) {
				if (error instanceof CloudAuthError) throw error
				failures.push(error instanceof Error ? error.message : 'Could not list Cloud boards.')
			}
			// On a fresh device with synced cloud boards, remove the untouched empty default 'primary' placeholder
			// so Home doesn't show a duplicate blank "Form OS" card beside the real cloud boards.
			if (remote.length > 0) {
				const currentLocal = loadBoards()
				const openIdNow = localStorage.getItem(ACTIVE_BOARD_STORAGE_KEY)
				const primary = currentLocal.find((item) => item.id === 'primary' && !item.cloud && !item.cloudDirty && item.id !== openIdNow)
				if (primary && indexedDB.databases) {
					const hasDb = (await indexedDB.databases().catch(() => [])).some(({ name }) => name === 'TLDRAW_DOCUMENT_v2' + primary.persistenceKey)
					if (!hasDb) {
						commitBoards(currentLocal.filter((item) => item.id !== 'primary'))
					}
				}
			}
			// Apply synced 30-day Trash removals from other devices (never discarding conflicted/dirty local work).
			if (trashedIds.length > 0) {
				const trashedSet = new Set(trashedIds)
				const currentLocal = loadBoards()
				const kept = currentLocal.filter((item) => {
					const cid = item.cloud?.id ?? item.cloudId
					if (!cid || !trashedSet.has(cid)) return true
					return Boolean(item.cloudConflict || item.cloudDirty)
				})
				if (kept.length !== currentLocal.length) {
					commitBoards(kept)
					const openId = localStorage.getItem(ACTIVE_BOARD_STORAGE_KEY)
					if (openId && !kept.some((b) => b.id === openId)) {
						setActiveBoardId(null)
						localStorage.removeItem(ACTIVE_BOARD_STORAGE_KEY)
					}
				}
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
					const existingRemote = index >= 0 ? remote[index] : undefined
					const summary: CloudBoard = {
						id: link.id,
						rev: link.rev,
						name: link.name,
						...(existingRemote?.coverRev ? { coverRev: existingRemote.coverRev, coverBackground: existingRemote.coverBackground } : {}),
					}
					if (index < 0) remote.push(summary)
					else remote[index] = summary
					commitBoards(loadBoards().map((item) => item.id === board.id ? {
						...item, cloud: { id: link.id, rev: link.localRev ?? link.rev }, cloudConflict: false, cloudDirty: item.cloudDirty === board.cloudDirty ? null : item.cloudDirty,
					} : item))
					// Ensure a freshly pushed board uploads its cover to R2 so other devices see it right away.
					void getBoardThumbnail(board.id).then(async (localThumb) => {
						if (!localThumb) return
						if (existingRemote?.coverRev && localThumb.coverRev === existingRemote.coverRev) return
						const coverRev = await uploadCloudBoardCover(link.id, localThumb.blob, localThumb.background)
						if (coverRev) {
							const stamped = { ...localThumb, coverRev }
							await saveBoardThumbnail(board.id, stamped).catch(() => undefined)
							await saveBoardThumbnail(`cloud:${link.id}`, stamped).catch(() => undefined)
						}
					}).catch(() => undefined)
				} catch (error) {
					if (error instanceof CloudRevisionConflict || (error instanceof Error && error.message === 'Invalid workspace revision.')) {
						commitBoards(loadBoards().map((item) => item.id === board.id ? { ...item, cloudConflict: 1 } : item))
						continue
					}
					failures.push(board.name + ': ' + (error instanceof Error ? error.message : 'Sync failed.'))
				}
			}
			// Pull newer cloud revisions directly into the currently open board (without moving camera or re-downloading existing media).
			const openId = localStorage.getItem(ACTIVE_BOARD_STORAGE_KEY)
			const mountedEditor = editorRef.current
			if (openId && mountedEditor) {
				const openBoardMeta = loadBoards().find((item) => item.id === openId)
				const remoteMatch = openBoardMeta
					? remote.find((item) => item.id === (openBoardMeta.cloud?.id ?? openBoardMeta.cloudId ?? openBoardMeta.id))
					: undefined
				if (
					openBoardMeta
					&& remoteMatch
					&& remoteMatch.rev !== openBoardMeta.cloud?.rev
					&& openBoardMeta.cloudDirty === null
					&& !openBoardMeta.cloudConflict
				) {
					try {
						setCloudProgress(`Updating ${openBoardMeta.name}…`)
						const delta = await pullCloudBoardDelta(remoteMatch, openBoardMeta, (completed, total) => {
							setCloudProgress(`Updating ${openBoardMeta.name} · Media ${completed}/${total}…`)
						})
						const freshMeta = loadBoards().find((item) => item.id === openId)
						if (freshMeta && freshMeta.cloudDirty === null && !freshMeta.cloudConflict && editorRef.current === mountedEditor) {
							const tempStore = createTLStore({ schema: mountedEditor.store.schema })
							loadSnapshot(tempStore, delta.manifest.document)
							const nextRecords = tempStore.allRecords().filter((record) =>
								mountedEditor.store.schema.types[record.typeName]?.scope === 'document',
							)
							const nextById = new Map(nextRecords.map((record) => [record.id, record]))
							const currentDocRecords = mountedEditor.store.allRecords().filter((record) =>
								mountedEditor.store.schema.types[record.typeName]?.scope === 'document',
							)
							const toRemove = currentDocRecords
								.filter((record) => !nextById.has(record.id))
								.map((record) => record.id)
							const downloadedSet = new Set(delta.downloadedAssetIds)
							const hydratedNow = Date.now()
							const toPut: TLRecord[] = []
							for (const nextRecord of nextRecords) {
								const existing = mountedEditor.store.get(nextRecord.id)
								const needsHydrateStamp = nextRecord.typeName === 'asset' && downloadedSet.has(nextRecord.id)
								if (needsHydrateStamp) {
									const prevMeta = ((nextRecord as { meta?: Record<string, unknown> }).meta ?? {})
									toPut.push({ ...nextRecord, meta: { ...prevMeta, boardHydratedAt: hydratedNow } } as TLRecord)
								} else if (!existing || JSON.stringify(existing) !== JSON.stringify(nextRecord)) {
									toPut.push(nextRecord)
								}
							}
							if (toPut.length > 0 || toRemove.length > 0) {
								const hadShapes = mountedEditor.getCurrentPageShapeIds().size > 0
								mountedEditor.store.mergeRemoteChanges(() => {
									if (toPut.length > 0) mountedEditor.store.put(toPut)
									if (toRemove.length > 0) mountedEditor.store.remove(toRemove)
								})
								if (!hadShapes && mountedEditor.getCurrentPageShapeIds().size > 0) {
									const visible = mountedEditor.getShapeIdsInsideBounds(mountedEditor.getViewportPageBounds())
									if (visible.size === 0) mountedEditor.zoomToFit({ animation: { duration: 0 } })
								}
								thumbnailsRef.current?.schedule()
							}
							commitBoards(loadBoards().map((item) => item.id === openId ? {
								...item,
								name: delta.manifest.name,
								settings: delta.manifest.settings,
								updatedAt: new Date().toISOString(),
								cloud: { id: remoteMatch.id, rev: delta.rev },
								cloudConflict: false,
								cloudDirty: null,
							} : item))
						}
					} catch (error) {
						failures.push(openBoardMeta.name + ': ' + (error instanceof Error ? error.message : 'Update failed.'))
					}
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
		const poll = setInterval(() => { if (!document.hidden) refresh() }, 15_000)
		return () => {
			window.removeEventListener('focus', refresh)
			window.removeEventListener('online', refresh)
			clearInterval(poll)
			clearTimeout(syncTimer.current)
		}
	}, [cloudReady, licenseKey])

	// Milestone 3: Connect the open board to its Cloudflare Durable Object (`BoardRoomDO`) for sub-second live sync.
	const activeCloudBoardId = activeBoard?.cloud?.id ?? activeBoard?.cloudId
	useEffect(() => {
		if (!editor || !cloudReady || !activeCloudBoardId) {
			setLiveStatus('disconnected')
			return
		}
		return connectLiveBoardSync({
			editor,
			cloudBoardId: activeCloudBoardId,
			onStatus: (status) => setLiveStatus(status),
			onRemoteRevision: () => {
				if (!cloudBusyRef.current) void syncWorkspaceRef.current()
			},
			onNeedDeltaPull: () => {
				if (!cloudBusyRef.current) void syncWorkspaceRef.current()
			},
		})
	}, [editor, cloudReady, activeCloudBoardId])

	// Milestone 2: Automatically hydrate visible/selected lazy originals (and self-heal any 0-byte placeholders).
	useEffect(() => {
		if (!editor || !cloudReady || !activeBoard) {
			setPendingOfflineCount(0)
			return
		}
		const persistenceKey = activeBoard.persistenceKey
		installHydratedAssetResolver(editor, persistenceKey)
		const abort = new AbortController()

		void (async () => {
			const lazyMap = getLazyAssetMap(persistenceKey)
			const pendingSet = new Set(getPendingLazyAssetIds(persistenceKey))
			const emptyIds = await listEmptyLocalMediaIds(persistenceKey).catch(() => [] as string[])
			if (abort.signal.aborted) return
			const forceIds = new Set<string>()
			for (const id of emptyIds) {
				if (lazyMap[id]) {
					pendingSet.add(id)
					forceIds.add(id)
				}
			}
			const pending = [...pendingSet]
			setPendingOfflineCount(pending.length)
			if (pending.length === 0) return

			const visibleAssetIds = new Set<string>()
			for (const shapeId of editor.getShapeIdsInsideBounds(editor.getViewportPageBounds())) {
				const rec = editor.getShape(shapeId)
				const assetId = (rec?.props as { assetId?: string } | undefined)?.assetId
				if (assetId) visibleAssetIds.add(assetId)
			}
			const prioritized = [
				...pending.filter((id) => visibleAssetIds.has(id)),
				...pending.filter((id) => !visibleAssetIds.has(id)),
			]

			await hydrateLazyAssetBatch(
				persistenceKey,
				prioritized,
				(entry) => fetchCloudMediaOriginal(entry.hash, entry.size, entry.type),
				editor,
				{
					concurrency: 3,
					signal: abort.signal,
					forceIds,
					onProgress: () => {
						if (!abort.signal.aborted) {
							setPendingOfflineCount(getPendingLazyAssetIds(persistenceKey).length)
						}
					},
				},
			)
			if (!abort.signal.aborted) {
				thumbnailsRef.current?.schedule()
			}
		})()

		return () => {
			abort.abort()
		}
	}, [editor, cloudReady, activeBoard?.persistenceKey, activeBoard?.cloud?.rev])

	// Revoke session hydrated blob URLs when switching away from a board.
	useEffect(() => {
		const persistenceKey = activeBoard?.persistenceKey
		if (!persistenceKey) return
		return () => revokeHydratedAssetUrls(persistenceKey)
	}, [activeBoard?.persistenceKey])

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
			setCloudProgress(`Opening ${remote.name}…`)
			const local = await pullCloudBoard(remote, (completed, total) => {
				setCloudProgress(total > 0 ? `Downloading ${remote.name} · ${completed}/${total}…` : `Opening ${remote.name}…`)
			})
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
		<button className="x4-btn is-xs" type="button" disabled={!cloudReady || cloudBusy}
			onClick={useLatestCloudVersions}>Use latest cloud versions</button>
	</div>

	useEffect(() => {
		setTldrawGated(false)
		if (USE_DEV_LICENSE || !activeBoardId) return
		const checkGate = () => {
			if (document.querySelector('[data-testid="tl-license-expired"]')) {
				setTldrawGated(true)
			}
		}
		const observer = new MutationObserver(checkGate)
		observer.observe(document.body, { childList: true, subtree: true })
		const timer = setTimeout(checkGate, 5500)
		return () => {
			observer.disconnect()
			clearTimeout(timer)
		}
	}, [activeBoardId, licenseKey])

	const syncProblem = cloudStatus && cloudStatus !== 'Synced' && cloudStatus !== 'Changes pending'
	const licenseIssue = licenseCheck?.issue
		?? (tldrawGated ? `tldraw disabled the canvas on ${window.location.hostname} because the license key was rejected or expired.` : null)
	const licenseShortIssue = licenseCheck?.shortIssue
		?? (tldrawGated ? `tldraw license rejected on ${window.location.hostname}` : null)
	const openLicenseEditor = () => { setLicenseDraft(''); setLicenseError(''); setEditingLicense(true) }
	const licenseNotice = licenseIssue && <div className="board-sync-notice" role="alert">
		<span>{licenseIssue}</span>
		<button className="x4-btn is-xs" type="button" onClick={openLicenseEditor}>
			Update license
		</button>
	</div>
	const headerNoticePill = licenseIssue ? (
		<div className="board-header-notice" role="alert" title={licenseIssue}>
			<i className="board-header-notice-dot" aria-hidden="true" />
			<span>{licenseShortIssue ?? licenseIssue}</span>
			<button type="button" onClick={openLicenseEditor}>Update license</button>
		</div>
	) : syncProblem ? (
		<div className="board-header-notice" role="status" title={cloudStatus}>
			<i className="board-header-notice-dot" aria-hidden="true" />
			<span>{cloudStatus}</span>
			<button type="button" disabled={cloudBusy} onClick={() => cloudReady ? void syncWorkspaceRef.current() : window.location.reload()}>
				Retry sync
			</button>
		</div>
	) : null
	const syncNotice = syncProblem && <div className="board-sync-notice" role="status">
		<span>{cloudStatus}</span>
		<button className="x4-btn is-xs" type="button" disabled={cloudBusy}
			onClick={() => cloudReady ? void syncWorkspaceRef.current() : window.location.reload()}>
			Retry sync
		</button>
	</div>
	const cloudLabel = cloudReady
		? (cloudBusy ? 'Syncing…' : liveStatus === 'live' && (cloudStatus === 'Synced' || !cloudStatus) ? 'Live' : cloudStatus === 'Synced' ? 'Synced' : 'Cloud')
		: 'Sign in'
	const keepActiveBoardOffline = () => {
		if (!activeBoard || !cloudReady) return
		void runCloud(async () => {
			const pending = getPendingLazyAssetIds(activeBoard.persistenceKey)
			if (pending.length === 0) return
			await hydrateLazyAssetBatch(
				activeBoard.persistenceKey,
				pending,
				(entry) => fetchCloudMediaOriginal(entry.hash, entry.size, entry.type),
				editorRef.current,
				{
					concurrency: 4,
					onProgress: (completed, total) => {
						setCloudProgress(`Downloading originals ${completed}/${total}…`)
						setPendingOfflineCount(getPendingLazyAssetIds(activeBoard.persistenceKey).length)
					},
				},
			)
			setPendingOfflineCount(getPendingLazyAssetIds(activeBoard.persistenceKey).length)
			setCloudStatus('Synced')
		})
	}
	const cloudDialog = (
		<CloudAuthDialog
			open={showCloud}
			onOpenChange={setShowCloud}
			cloudReady={cloudReady}
			cloudBusy={cloudBusy}
			cloudStatus={cloudStatus}
			cloudProgress={cloudProgress}
			liveStatus={liveStatus}
			pendingOfflineCount={activeBoard ? pendingOfflineCount : 0}
			onKeepOffline={activeBoard ? keepActiveBoardOffline : undefined}
			pairCode={pairCode}
			onClearPairCode={clearPairCode}
			onAuthenticated={bootstrapCloud}
			onSignedOut={() => {
				setCloudReady(false)
				setLiveStatus('disconnected')
				setCloudBoards([])
				setCloudStatus('')
			}}
			onSyncNow={() => void syncWorkspaceRef.current()}
		/>
	)

	const openBoard = (id: string) => {
		if (backupBusy) return
		setCloudStatus('')
		const now = new Date().toISOString()
		commitBoards(loadBoards().map((board) => board.id === id ? { ...board, updatedAt: now } : board))
		localStorage.setItem(ACTIVE_BOARD_STORAGE_KEY, id)
		clearViewParams()
		setDarkOverride(undefined)
		setRenamingTitle(false)
		setActiveBoardId(id)
		editorRef.current = null
		setEditor(null)
	}

	const goHome = () => {
		if (cloudBusyRef.current) return
		setActiveBoardId(null)
		setRenamingTitle(false)
		setShowVersions(false)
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
		setMiroImported(false)
	}

	const mountEditor = (editor: Editor) => {
		editorRef.current = editor
		if (activeBoard?.persistenceKey) {
			installHydratedAssetResolver(editor, activeBoard.persistenceKey)
		}
		registerFrameAutoGrow(editor)
		registerBoardStickyNotes(editor)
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
		// Freshly pulled cloud boards / restored backups start with default camera (0, 0, z=1)
		// which can land on empty space; fit the board automatically when no shapes intersect the viewport.
		const fitIfBlank = () => {
			if (editorRef.current !== editor) return
			if (editor.getCurrentPageShapeIds().size === 0) return
			editor.updateViewportScreenBounds(editor.getContainer())
			const screen = editor.getViewportScreenBounds()
			if (screen.w <= 0 || screen.h <= 0) return
			const visible = editor.getShapeIdsInsideBounds(editor.getViewportPageBounds())
			if (visible.size === 0) {
				editor.zoomToFit({ animation: { duration: 0 } })
			}
		}
		fitIfBlank()
		requestAnimationFrame(() => {
			fitIfBlank()
			requestAnimationFrame(fitIfBlank)
		})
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
			updatedAt: new Date().toISOString(),
			cloudDirty: crypto.randomUUID(),
			settings: { background: b.settings?.background ?? '#f6f6f4', gridEnabled: b.settings?.gridEnabled ?? false, gridSize: b.settings?.gridSize ?? 20, ...b.settings, ...patch },
		} : b))
		if (cloudReady) scheduleSync()
	}

	useAutoVersions(editor, activeBoard?.id)

	// Home thumbnails: capture shortly after opening, after edits settle, and when leaving,
	// and sync the cover to Cloudflare R2 so Web, iPhone, and Desktop show it on first load.
	useEffect(() => {
		if (!editor || !activeBoardId) return
		const thumbnails = createThumbnailScheduler(editor, activeBoardId, () => editor.user.getIsDarkMode(),
			(entry) => {
				setThumbnailRevision((n) => n + 1)
				if (!cloudReady) return
				const current = loadBoards().find((b) => b.id === activeBoardId)
				const cloudId = current?.cloud?.id
				if (!cloudId) return
				if (!entry) {
					void deleteCloudBoardCover(cloudId)
					return
				}
				void uploadCloudBoardCover(cloudId, entry.blob, entry.background).then(async (coverRev) => {
					if (!coverRev) return
					const stamped = { ...entry, coverRev }
					await saveBoardThumbnail(activeBoardId, stamped).catch(() => undefined)
					await saveBoardThumbnail(`cloud:${cloudId}`, stamped).catch(() => undefined)
				}).catch(() => undefined)
			})
		thumbnailsRef.current = thumbnails
		thumbnails.schedule()
		const stop = editor.store.listen(() => thumbnails.schedule(), { scope: 'document', source: 'user' })
		return () => {
			stop()
			thumbnails.flush()
			thumbnails.dispose()
			if (thumbnailsRef.current === thumbnails) thumbnailsRef.current = null
		}
	}, [editor, activeBoardId, cloudReady])
	useEffect(() => { thumbnailsRef.current?.schedule() }, [darkBoard])

	// Home shows each board's item count and marks boards open in another window.
	useBoardPresence(activeBoardId)
	useEffect(() => {
		if (!editor || !activeBoardId) return
		let timer: ReturnType<typeof setTimeout> | undefined
		const count = () => {
			timer = undefined
			let items = 0
			for (const record of editor.store.allRecords()) if (record.typeName === 'shape' && record.type !== 'group') items++
			saveItemCount(activeBoardId, items)
		}
		count()
		const stop = editor.store.listen(() => { if (timer === undefined) timer = setTimeout(count, 1500) }, { scope: 'document' })
		return () => { stop(); if (timer !== undefined) { clearTimeout(timer); count() } }
	}, [editor, activeBoardId])

	// Load stored thumbnails for both local and cloud boards (kept alive for Home cards and board header avatar).
	useEffect(() => {
		let cancelled = false
		const urls: string[] = []
		const keys = new Set<string>(boards.map((board) => board.id))
		for (const remote of cloudBoards) keys.add(`cloud:${remote.id}`)
		for (const board of boards) {
			if (board.cloud?.id) keys.add(`cloud:${board.cloud.id}`)
		}
		void loadBoardThumbnails([...keys]).then((found) => {
			if (cancelled) return
			const next: Record<string, { url: string; background: string }> = {}
			const urlFor = (key: string) => {
				const entry = found.get(key)
				if (!entry) return null
				const url = URL.createObjectURL(entry.blob)
				urls.push(url)
				return { url, background: entry.background }
			}
			for (const key of found.keys()) {
				const item = urlFor(key)
				if (item) next[key] = item
			}
			// If a local board has a cloud link but no local cover yet, show its synced cloud cover right away.
			for (const board of boards) {
				if (!next[board.id] && board.cloud?.id && next[`cloud:${board.cloud.id}`]) {
					next[board.id] = next[`cloud:${board.cloud.id}`]
				}
			}
			setThumbnails(next)
		})
		return () => {
			cancelled = true
			for (const url of urls) URL.revokeObjectURL(url)
		}
	}, [boards, cloudBoards, thumbnailRevision])

	// Sync cloud board covers in the background so Web, iPhone, and Desktop show covers on first load
	// even for remote boards not yet pulled or pre-existing boards without an uploaded R2 cover yet.
	useEffect(() => {
		if (!cloudReady || cloudBoards.length === 0) return
		let cancelled = false
		const run = async () => {
			const queue = [...cloudBoards]
			let idx = 0
			const worker = async () => {
				while (idx < queue.length && !cancelled) {
					const remote = queue[idx++]
					const flightKey = `${remote.id}:${remote.coverRev ?? remote.rev}`
					if (coverSyncInFlightRef.current.has(flightKey)) continue
					coverSyncInFlightRef.current.add(flightKey)
					try {
						const localBoard = loadBoards().find((b) => b.cloud?.id === remote.id)
						const cloudKey = `cloud:${remote.id}`
						const [cachedCloud, cachedLocal] = await Promise.all([
							getBoardThumbnail(cloudKey),
							localBoard ? getBoardThumbnail(localBoard.id) : Promise.resolve(null),
						])
						if (cancelled) return

						if (remote.coverRev) {
							const hasLatestCloud = cachedCloud?.coverRev === remote.coverRev
							const hasLatestLocal = !localBoard || cachedLocal?.coverRev === remote.coverRev
							if (hasLatestCloud && hasLatestLocal) continue
							if (hasLatestCloud && localBoard && !cachedLocal) {
								await saveBoardThumbnail(localBoard.id, cachedCloud).catch(() => undefined)
								if (!cancelled) setThumbnailRevision((n) => n + 1)
								continue
							}
							const downloaded = await fetchCloudBoardCover(remote.id, remote.coverRev)
							if (!downloaded || cancelled) continue
							const entry = { blob: downloaded.blob, background: downloaded.background, coverRev: downloaded.rev || remote.coverRev }
							await saveBoardThumbnail(cloudKey, entry).catch(() => undefined)
							if (localBoard && (!cachedLocal || !localBoard.cloudDirty)) {
								await saveBoardThumbnail(localBoard.id, entry).catch(() => undefined)
							}
							if (!cancelled) setThumbnailRevision((n) => n + 1)
							continue
						}

						// No R2 cover uploaded yet for this board: backfill from local thumbnail if present.
						if (cachedLocal) {
							const rev = await uploadCloudBoardCover(remote.id, cachedLocal.blob, cachedLocal.background)
							const stamped = rev ? { ...cachedLocal, coverRev: rev } : cachedLocal
							await saveBoardThumbnail(cloudKey, stamped).catch(() => undefined)
							if (localBoard && rev) await saveBoardThumbnail(localBoard.id, stamped).catch(() => undefined)
							if (!cancelled) setThumbnailRevision((n) => n + 1)
							continue
						}

						// Fresh device + pre-existing cloud board with no R2 cover yet:
						// synthesize a schematic cover from the lightweight board manifest + small previews,
						// cache locally, display immediately, and upload to R2 for all devices.
						const attemptKey = `${remote.id}:${remote.rev}`
						if (cachedCloud || coverManifestTriedRef.current.has(attemptKey)) continue
						coverManifestTriedRef.current.add(attemptKey)
						const payload = await fetchCloudBoardPayload(remote.id)
						if (!payload || cancelled) continue
						const generated = await renderCoverFromCloudManifest(payload.manifest, payload.hashes, fetchCloudCoverImageBlob)
						if (!generated || cancelled) continue
						await saveBoardThumbnail(cloudKey, generated).catch(() => undefined)
						if (localBoard) await saveBoardThumbnail(localBoard.id, generated).catch(() => undefined)
						if (!cancelled) setThumbnailRevision((n) => n + 1)
						const rev = await uploadCloudBoardCover(remote.id, generated.blob, generated.background)
						if (rev) {
							const stamped = { ...generated, coverRev: rev }
							await saveBoardThumbnail(cloudKey, stamped).catch(() => undefined)
							if (localBoard) await saveBoardThumbnail(localBoard.id, stamped).catch(() => undefined)
						}
					} catch {
						// Cover sync is best-effort; never interrupt Home or board editing.
					} finally {
						coverSyncInFlightRef.current.delete(flightKey)
					}
				}
			}
			await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker))
		}
		void run()
		return () => { cancelled = true }
	}, [cloudReady, cloudBoards, boards])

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
		setToastBoardId(null)
		try {
			const pending = getPendingLazyAssetIds(target.persistenceKey)
			if (pending.length > 0 && cloudReady) {
				setBackupMessage(`Downloading ${pending.length} original files…`)
				await hydrateLazyAssetBatch(
					target.persistenceKey,
					pending,
					(entry) => fetchCloudMediaOriginal(entry.hash, entry.size, entry.type),
					editor,
					{ concurrency: 4 },
				)
			}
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
			setBackupMessage(`Backup saved · ${link.download}`)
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
		setToastBoardId(null)
		try {
			const board = await restoreBoardBackup(file)
			commitBoards([board, ...loadBoards()])
			if (cloudReady) scheduleSync()
			setBackupMessage(`Restored “${board.name}” from backup`)
			setToastBoardId(board.id)
		} catch (error) {
			setBackupMessage(error instanceof Error ? error.message : 'Unable to restore this backup.')
		} finally {
			setBackupBusy(false)
		}
	}

	const newBoard = () => {
		if (backupBusy || cloudBusyRef.current) return
		setCloudStatus('')
		// No prompt: the board opens as "Untitled board" with its name ready to type in the header.
		const board = createBoardMeta('Untitled board')
		commitBoards([board, ...loadBoards()])
		if (cloudReady) scheduleSync()
		openBoard(board.id)
		setRenamingTitle(true)
	}

	const duplicateBoard = async (board: BoardMeta) => {
		if (backupBusy) return
		setBackupBusy(true)
		setBackupMessage('')
		setToastBoardId(null)
		try {
			// Hydrate any preview-only or empty lazy media first so the copy has all verified originals.
			if (cloudReady) {
				const lazyMap = getLazyAssetMap(board.persistenceKey)
				const pendingSet = new Set(getPendingLazyAssetIds(board.persistenceKey))
				const emptyIds = await listEmptyLocalMediaIds(board.persistenceKey).catch(() => [] as string[])
				const forceIds = new Set<string>()
				for (const id of emptyIds) {
					if (lazyMap[id]) { pendingSet.add(id); forceIds.add(id) }
				}
				const pending = [...pendingSet]
				if (pending.length > 0) {
					setBackupMessage(`Downloading ${pending.length} original files…`)
					await hydrateLazyAssetBatch(
						board.persistenceKey,
						pending,
						(entry) => fetchCloudMediaOriginal(entry.hash, entry.size, entry.type),
						null,
						{ concurrency: 4, forceIds },
					)
				}
			}
			// A duplicate is a backup restored straight away: same document and media, new id and storage.
			const { manifest, parts } = await collectBoardBackup(null, board)
			const copy = await restoreBoardParts({ ...manifest, name: `${board.name} copy` }, async (_entry, index) => parts[index])
			commitBoards([copy, ...loadBoards()])
			if (cloudReady) scheduleSync()
			setBackupMessage(`Duplicated “${board.name}”`)
			setToastBoardId(copy.id)
		} catch (error) {
			setBackupMessage(error instanceof Error ? error.message : 'Unable to duplicate this board.')
		} finally {
			setBackupBusy(false)
		}
	}

	const renameBoard = (boardId: string, value: string) => {
		const name = value.trim()
		const board = loadBoards().find((item) => item.id === boardId)
		if (!board || !name || name === board.name) return
		commitBoards(loadBoards().map((item) => item.id === boardId ? { ...item, name, cloudDirty: crypto.randomUUID(), updatedAt: new Date().toISOString() } : item))
		if (boardId === activeBoardId) editorRef.current?.updateDocumentSettings({ name })
		if (cloudReady) scheduleSync()
	}

	const deleteBoard = (board: BoardMeta) => {
		setBoardDialog({ kind: 'delete', board })
	}

	const commitDeleteBoard = (board: BoardMeta) => {
		commitBoards(loadBoards().filter((item) => item.id !== board.id))
		clearLazyAssetMap(board.persistenceKey)
		void deleteBoardThumbnail(board.id)
		const cloudId = board.cloud?.id ?? board.cloudId
		if (cloudReady && cloudId) {
			void deleteBoardThumbnail(`cloud:${cloudId}`)
			void trashCloudBoard(cloudId, board.name)
				.then(() => {
					setCloudBoards((prev) => prev.filter((item) => item.id !== cloudId))
				})
				.catch((error) => {
					setCloudStatus(error instanceof Error ? error.message : 'Could not move cloud board to Trash.')
				})
		}
	}

	const saveLicense = async () => {
		const value = licenseDraft.trim()
		if (!value) return
		if (!cloudReady) {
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
		setMiroImported(false)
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
			setMiroImported(true)
			setMiroMessage(`Imported ${result.imported} items, including ${result.imagesImported} original images${result.imagePlaceholders ? `; ${result.imagePlaceholders} images became placeholders` : ''}${result.coordinateFallbacks ? `; ${result.coordinateFallbacks} unresolved parent coordinates` : ''}${result.imageFailures.length ? `. First image error: ${result.imageFailures[0]}` : ''}.`)
		} catch (error) {
			setMiroStatus('error')
			setMiroMessage(error instanceof Error ? error.message : 'Unable to import the Miro board.')
			setMiroProgress(null)
		}
	}

	if (licenseLoading && !licenseKey) return <main className="license-screen x4-license"><p className="x4-license-loading" role="status"><span className="x4-logo-mark" aria-hidden="true" />Opening Board…</p></main>

	const licenseField = (autoFocus: boolean) => <label className="x4-dlg-label">
		<span>tldraw license key</span>
		<textarea className="x4-input is-area is-mono" value={licenseDraft} onChange={(event) => setLicenseDraft(event.target.value)} autoFocus={autoFocus} autoComplete="off" spellCheck={false} placeholder="Paste the key here, never in chat" />
	</label>
	if (!licenseKey || editingLicense) return (
		<main className="license-screen x4-license">
			{cloudDialog}
			<section className="license-card" aria-labelledby="license-title">
			<BoardLogo name="Board" />
			<h1 id="license-title">{licenseKey ? 'Update your license' : 'Activate Board'}</h1>
			{DESKTOP_PRODUCTION ? (
				<>
					<p>Sign in to pull your workspace license automatically, or paste your tldraw license key for local-only use on this computer.</p>
					{licenseError && <p className="x4-license-error" role="alert">{licenseError}</p>}
					{licenseField(true)}
					<div className="x4-license-ft">
						<small className="x4-mono">{BOARD_NAME}</small>
						{!cloudReady && <button className="x4-btn" type="button" onClick={() => setShowCloud(true)}>Sign in to Cloud</button>}
						{licenseKey && <button className="x4-btn" type="button" onClick={() => { setEditingLicense(false); setLicenseDraft(''); setLicenseError('') }}>Cancel</button>}
						<button className="x4-btn is-primary" type="button" onClick={saveLicense} disabled={!licenseDraft.trim()}>Save license</button>
					</div>
				</>
			) : (
				<>
					<p>{licenseKey
						? 'Paste an updated tldraw license key covering this domain. If you are signed into Board Cloud, the new key syncs to your other devices too.'
						: 'Sign in to Board Cloud to pull your synced license and boards, or paste a tldraw license key below for a new workspace.'}</p>
					{licenseCheck && (
						<p className="x4-dlg-note">
							Current key hosts: <code>{licenseCheck.hosts.join(', ') || 'none'}</code>
							{licenseCheck.expiryDate ? ` · Expires ${licenseCheck.expiryDate.toISOString().slice(0, 10)}` : ''}
						</p>
					)}
					{licenseIssue && <p className="x4-license-error" role="alert">{licenseIssue}</p>}
					{licenseError && <p className="x4-license-error" role="alert">{licenseError}</p>}
					{licenseKey ? (
						<>
							{licenseField(true)}
							<div className="x4-license-ft">
								<small className="x4-mono">{BOARD_NAME}</small>
								<button className="x4-btn" type="button" onClick={() => { setEditingLicense(false); setLicenseDraft(''); setLicenseError('') }}>Cancel</button>
								<button className="x4-btn is-primary" type="button" onClick={saveLicense} disabled={!licenseDraft.trim()}>Save license</button>
							</div>
						</>
					) : (
						<>
							<details className="x4-license-details"><summary>Set up a new workspace license</summary>
								{licenseField(false)}
								<div className="x4-license-ft"><span /><button className="x4-btn is-sm is-primary" type="button" onClick={saveLicense} disabled={!licenseDraft.trim()}>Save license</button></div>
							</details>
							<div className="x4-license-ft">
								<small className="x4-mono">{BOARD_NAME}</small>
								{!cloudReady && <button className="x4-btn is-primary" type="button" onClick={() => setShowCloud(true)}>Sign in to Cloud</button>}
								<button className="x4-btn" type="button" onClick={() => void bootstrapCloud()}>Check account again</button>
							</div>
						</>
					)}
				</>
			)}
		</section></main>
	)

	if (!activeBoard) return (
		<>
			{cloudDialog}
			<BoardConfirmDialog
				open={boardDialog?.kind === 'delete'}
				onOpenChange={(open) => { if (!open) setBoardDialog(null) }}
				icon={<Trash2 size={18} />}
				title={boardDialog ? `Remove “${boardDialog.board.name}”?` : 'Remove board?'}
				description="It will be removed from Home. Its local data remains recoverable in this profile."
				confirmLabel="Remove board"
				danger
				onConfirm={() => { if (boardDialog) commitDeleteBoard(boardDialog.board) }}
			/>
			<BoardHomeScreen
				appName={BOARD_NAME}
				boards={boards}
				cloudBoards={cloudBoards.filter((remote) => !boards.some((board) => board.cloud?.id === remote.id && !board.cloudConflict))}
				thumbnails={thumbnails}
				busy={backupBusy}
				cloudBusy={cloudBusy}
				now={homeNow}
				cloudLabel={cloudLabel}
				onCloud={() => setShowCloud(true)}
				onLicense={!USE_DEV_LICENSE ? () => { setLicenseDraft(''); setLicenseError(''); setEditingLicense(true) } : undefined}
				notices={<>
					{(backupMessage || backupBusy) && <div className="x4-toasts">
						<HomeToast message={backupMessage || 'Working on it…'} busy={backupBusy && !backupMessage}
							failed={!backupBusy && !toastBoardId && !backupMessage.startsWith('Backup saved')}
							onOpen={toastBoardId ? () => { const id = toastBoardId; setBackupMessage(''); setToastBoardId(null); openBoard(id) } : undefined}
							onDismiss={() => { setBackupMessage(''); setToastBoardId(null) }} />
					</div>}
					{licenseNotice}
					{syncNotice}
					{conflictNotices}
					{cloudProgress && <p className="board-sync-progress" role="status">{cloudProgress}</p>}
				</>}
				onRestoreBackup={(file) => void restoreBackup(file)}
				onNew={newBoard}
				onOpen={(board) => {
					const remote = cloudBoards.find((item) => item.id === board.cloud?.id && item.rev !== board.cloud.rev)
					const current = loadBoards().find((item) => item.id === board.id)
					if (remote && current?.cloudDirty === null) openRemote(remote, current)
					else openBoard(board.id)
				}}
				onOpenRemote={(remote) => openRemote(remote)}
				onOpenDark={(board) => { openBoard(board.id); setDarkOverride(true) }}
				onRename={(board, name) => renameBoard(board.id, name)}
				onDuplicate={(board) => void duplicateBoard(board)}
				onBackup={(board) => void downloadBackup(board)}
				onRemove={deleteBoard}
			/>
		</>
	)

	return (
		<main className={`board-shell board-view ${darkBoard ? 'is-dark-board' : ''}`}>
			{cloudDialog}
			<header className="board-header">
				<div className="board-header-left">
					<div className="whiteboard-title">
						<Button className="home-button" variant="ghost" size="icon" type="button" onClick={goHome} aria-label="All boards" title="All boards"><ArrowLeft size={19} /></Button>
						<span className="board-header-thumbnail x4-board-avatar" aria-hidden="true">{thumbnails[activeBoard.id]
							? <img src={thumbnails[activeBoard.id].url} alt="" />
							: <span className="x4-letter">{(activeBoard.name.trim()[0] ?? 'B').toUpperCase()}</span>}</span>
						<div className="current-board x4-current-board">{renamingTitle
							? <InlineName key={activeBoard.id} value={activeBoard.name} label="Board name" className="x4-title-input"
								onCommit={(name) => { setRenamingTitle(false); renameBoard(activeBoard.id, name) }}
								onCancel={() => setRenamingTitle(false)} />
							: <button type="button" className="x4-title-button" title="Rename board" onClick={() => setRenamingTitle(true)}><strong>{activeBoard.name}</strong></button>}</div>
					</div>
					{editor && <BoardPages editor={editor} />}
				</div>
				{headerNoticePill}
				<div className="board-header-actions">
						<Button className="whiteboard-sync" variant="ghost" size="sm" type="button" onClick={() => setShowCloud(true)} aria-label="Cloud sync" title={cloudLabel} data-synced={cloudLabel === 'Synced' || cloudLabel === 'Live'}>
						{cloudLabel === 'Synced' || cloudLabel === 'Live' ? <Check size={15} /> : <Cloud size={15} />}<span>{cloudLabel}</span>
					</Button>
					<div className="whiteboard-canvas-actions">
						<Button variant="ghost" size="icon" type="button" aria-label="Search and tags" title="Search & tags (Ctrl+K)" onClick={() => setSidePanelTab((t) => (t === 'search' ? null : 'search'))}><Search size={16} /></Button>
						<Button variant="ghost" size="icon" type="button" aria-label="Layers panel" title="Layers & Similar" onClick={() => setSidePanelTab((t) => (t === 'layers' ? null : 'layers'))}><Layers size={16} /></Button>
						<CanvasMenu settings={activeBoard.settings} dark={darkBoard} onChange={updateBoardSettings} onDark={setDarkBoard} minimap={showMinimap} onMinimap={setShowMinimap} />
						<Button variant="ghost" size="icon" type="button" aria-label={darkBoard ? 'Light board' : 'Dark board'} title={darkBoard ? 'Switch to light board' : 'Switch to dark board'} onClick={() => setDarkBoard(!darkBoard)}>{darkBoard ? <Sun size={16} /> : <Moon size={16} />}</Button>
						<Button variant="ghost" size="icon" type="button" aria-label="Version history" title="Version history" aria-pressed={showVersions} onClick={() => setShowVersions((open) => !open)}><History size={16} /></Button>
						<Dropdown.Root modal={false}>
							<Dropdown.Trigger asChild><Button variant="ghost" size="icon" type="button" aria-label="More board actions" title="More board actions"><Ellipsis size={17} /></Button></Dropdown.Trigger>
							<Dropdown.Portal><Dropdown.Content className="board-control-menu" align="end" sideOffset={8}>
								<Dropdown.Item onSelect={() => setShowCloud(true)}><Cloud size={15} /> Cloud sync · {cloudLabel}</Dropdown.Item>
								<Dropdown.Item onSelect={() => setShowMiroImport(true)}><CloudDownload size={15} /> Import from Miro</Dropdown.Item>
								<Dropdown.Item onSelect={() => { setBackupMessage(''); setShowBackup(true) }}><Download size={15} /> Board backup</Dropdown.Item>
								{!USE_DEV_LICENSE && <Dropdown.Item onSelect={() => { setLicenseDraft(''); setLicenseError(''); setEditingLicense(true) }}><Sparkles size={15} /> tldraw license</Dropdown.Item>}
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
					<Tldraw key={`${activeBoard.persistenceKey}:${licenseKey.slice(-12)}`} persistenceKey={activeBoard.persistenceKey} licenseKey={licenseKey === LOCAL_DEV_LICENSE ? undefined : licenseKey} maxAssetSize={MAX_MEDIA_SIZE} themes={boardThemes} overlayUtils={boardOverlays} options={BOARD_OPTIONS} user={VIEW_DARK !== undefined ? viewUser : undefined} cameraOptions={BOARD_CAMERA_OPTIONS} components={BOARD_COMPONENTS} shapeUtils={BOARD_SHAPE_UTILS} onMount={mountEditor} />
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
			<VersionHistoryPanel editor={editor} boardId={activeBoard.id} open={showVersions} onOpenChange={setShowVersions}
				shapeUtils={BOARD_SHAPE_UTILS} licenseKey={licenseKey === LOCAL_DEV_LICENSE ? undefined : licenseKey}
				background={getBoardBackground(activeBoard.settings, darkBoard)}
				cloudBoardId={cloudReady ? activeCloudBoardId : undefined}
				persistenceKey={activeBoard.persistenceKey}
				onRestored={() => {
					commitBoards(loadBoards().map((item) => item.id === activeBoard.id
						? { ...item, updatedAt: new Date().toISOString(), cloudDirty: crypto.randomUUID() } : item))
					thumbnailsRef.current?.schedule()
					if (cloudReady) scheduleSync()
				}} />
			<Dialog open={showBackup} onOpenChange={(open) => {
				if (!backupBusy) {
					setShowBackup(open)
					if (!open) setBackupMessage('')
				}
			}}><DialogContent className="x4-dialog">
				<div className="x4-dlg-hd"><DialogTitle>Back up this board</DialogTitle></div>
				<DialogDescription className="x4-dlg-sub">An editable copy with all its media, in one .board file. Restore it from Home on any device.</DialogDescription>
				<div className="x4-dlg-body">
					<div className="x4-src">
						<span className="x4-src-thumb">{thumbnails[activeBoard.id] ? <img src={thumbnails[activeBoard.id].url} alt="" /> : <Download size={16} />}</span>
						<span className="x4-src-copy"><b>{activeBoard.name}</b><small>{activeBoard.name.replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 100)}.board</small></span>
					</div>
				</div>
				<div className="x4-dlg-ft">
					<small className="x4-dlg-note" role="status">{backupBusy ? 'Packing media…' : backupMessage
						? <>{backupMessage.startsWith('Backup saved') && <Check size={13} aria-hidden />}<span>{backupMessage}</span></>
						: 'Saved to your downloads'}</small>
					<button className="x4-btn is-sm" type="button" disabled={backupBusy} onClick={() => { setShowBackup(false); setBackupMessage('') }}>{backupMessage.startsWith('Backup saved') ? 'Done' : 'Cancel'}</button>
					<button className="x4-btn is-sm is-primary" type="button" disabled={backupBusy || !editorRef.current} onClick={() => void downloadBackup()}><Download size={14} />{backupBusy ? 'Preparing…' : 'Download backup'}</button>
				</div>
			</DialogContent></Dialog>
			<Dialog open={showMiroImport} onOpenChange={setShowMiroImport}><DialogContent className="x4-dialog is-wide">
				<div className="x4-dlg-hd"><DialogTitle>Import from Miro</DialogTitle></div>
				<DialogDescription className="x4-dlg-sub">Images, notes, frames and connectors come in as they were. Nothing from Miro can run inside Board.</DialogDescription>
				<div className="x4-steps" aria-hidden="true">{[1, 2, 3].map((step) => <span key={step} className={step <= miroStep ? 'is-on' : undefined} />)}</div>
				{miroStep === 1 ? <div className="x4-dlg-body x4-dlg-fields">
					<label className="x4-dlg-label"><span>Board link</span>
						<input className="x4-input" value={miroBoard} onChange={(event) => setMiroBoard(event.target.value)} spellCheck={false} disabled={miroStatus === 'loading'} placeholder="https://miro.com/app/board/…" /></label>
					<label className="x4-dlg-label"><span>Read-only access token</span>
						<input className="x4-input is-mono" type="password" value={miroToken} onChange={(event) => setMiroToken(event.target.value)} autoComplete="off" disabled={miroStatus === 'loading'} placeholder="Paste the token here, never in chat"
							onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void analyzeMiroBoard() } }} /></label>
				</div> : <div className="x4-src">
					<span className="x4-src-logo" aria-hidden="true">m</span>
					<span className="x4-src-copy"><b>Miro board {getMiroBoardId(miroBoard)}</b>
						<small>{miroBoard.replace(/^https?:\/\//, '').slice(0, 34)}{miroBoard.replace(/^https?:\/\//, '').length > 34 ? '…' : ''} · {miroItems.length} items · {miroItems.filter((item) => item.type === 'frame').length} frames</small></span>
					<button className="x4-tb" type="button" disabled={miroStatus === 'loading'} onClick={() => { setMiroItems([]); setMiroProgress(null); setMiroMessage(''); setMiroStatus('idle'); setMiroImported(false) }}>Change</button>
				</div>}
				{miroProgress && <ImportProgress progress={miroProgress} />}
				{miroMessage && miroStatus !== 'loading' && <div className={`x4-ln is-${miroStatus === 'error' ? 'warn' : 'ok'}`} role="status">
					<span className="x4-ln-st">{miroStatus === 'error' ? '!' : <Check size={11} strokeWidth={3} />}</span><span>{miroMessage}</span>
				</div>}
				<div className="x4-dlg-ft">
					<small className="x4-dlg-note">{miroStep === 1
						? 'The token stays in this tab and is only sent to Miro.'
						: <>Into this board · <b>{activeBoard.name}</b></>}</small>
					{miroStep === 1 && <>
						<button className="x4-btn is-sm" type="button" onClick={() => setShowMiroImport(false)}>Cancel</button>
						<button className="x4-btn is-sm is-primary" type="button" onClick={() => void analyzeMiroBoard()} disabled={miroStatus === 'loading'}>{miroStatus === 'loading' ? 'Reading board…' : 'Analyze board'}</button>
					</>}
					{miroStep > 1 && !miroImported && <>
						<button className="x4-btn is-sm" type="button" onClick={() => setShowMiroImport(false)}>{miroStatus === 'loading' ? 'Run in background' : 'Cancel'}</button>
						<button className="x4-btn is-sm is-primary" type="button" onClick={() => void importBoard()} disabled={miroStatus === 'loading' || !miroItems.length}>{miroStatus === 'loading' ? 'Importing…' : `Import ${miroItems.length} items`}</button>
					</>}
					{miroImported && <button className="x4-btn is-sm is-primary" type="button" onClick={() => setShowMiroImport(false)}>Done</button>}
				</div>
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
	return <div className="x4-prog" role="status" aria-live="polite">
		<div className={`x4-bar ${percent === null ? 'is-indeterminate' : ''}`} role="progressbar" aria-label={progress.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}><i style={percent === null ? undefined : { width: `${percent}%` }} /></div>
		<div className="x4-prog-meta">
			<span>{progress.label}{progress.detail ? ` · ${progress.detail}` : ''}</span>
			<span className="x4-mono">{percent === 100 ? `done in ${formatDuration(elapsedSeconds)}` : remainingSeconds !== null ? `≈ ${formatDuration(remainingSeconds)} left` : percent === null ? 'scanning' : `${percent}%`}</span>
		</div>
	</div>
}

/** Home's ink toast, bottom left (Explo_04 .toast): what just happened, with "Open" when there's a board to go to. */
function HomeToast({ message, busy, failed, onOpen, onDismiss }: {
	message: string; busy: boolean; failed: boolean; onOpen?: () => void; onDismiss: () => void
}) {
	const dismiss = useRef(onDismiss)
	dismiss.current = onDismiss
	useEffect(() => {
		if (busy) return
		const timer = window.setTimeout(() => dismiss.current(), failed ? 12_000 : 8_000)
		return () => window.clearTimeout(timer)
	}, [message, busy, failed])
	const [lead, ...rest] = message.split(' · ')
	return <div className={`x4-toast ${failed ? 'is-light' : ''}`} role={failed ? 'alert' : 'status'}>
		{busy ? <span className="x4-spin" aria-hidden /> : failed ? <X size={16} aria-hidden /> : message.startsWith('Backup saved') ? <Download size={16} aria-hidden /> : <Check size={16} aria-hidden />}
		<span className="x4-toast-text">{lead}{rest.length > 0 && <> · <span className="x4-mono">{rest.join(' · ')}</span></>}</span>
		{onOpen && <button className="x4-toast-act" type="button" onClick={onOpen}>Open</button>}
		{!busy && <button className="x4-toast-x" type="button" aria-label="Dismiss" onClick={onDismiss}><X size={14} /></button>}
	</div>
}

export default App
