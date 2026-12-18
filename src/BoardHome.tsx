// Home screen (Explo_04): app bar with search, "Boards" heading with real counts, sort and grid/list
// segments, board cards with a hover "⋯" menu, inline rename, and the "New board" tile.
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { Cloud, Copy, Download, Ellipsis, KeyRound, LayoutGrid, List, Moon, Plus, Search, TextCursor, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { boardStorageKey, type BoardMeta } from './boards'
import { latestVersionShapeCounts } from './boardVersions'
import { Keys } from './BoardKeys'
import type { CloudBoard } from './workspaceSync'

export type HomeSort = 'edited' | 'name' | 'created'
export type HomeView = 'grid' | 'list'
const SORT_KEY = 'board.home-sort.v1'
const VIEW_KEY = 'board.home-view.v1'
const SORT_LABELS: Record<HomeSort, string> = { edited: 'Recent', name: 'Name', created: 'Created' }
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl'

export function loadHomeSort(): HomeSort {
	const value = localStorage.getItem(SORT_KEY)
	return value === 'name' || value === 'created' ? value : 'edited'
}
function loadHomeView(): HomeView {
	return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'
}

export function sortBoards(boards: BoardMeta[], sort: HomeSort, query: string) {
	const needle = query.trim().toLocaleLowerCase()
	const list = needle ? boards.filter((board) => board.name.toLocaleLowerCase().includes(needle)) : [...boards]
	if (sort === 'name') return list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
	const key = sort === 'created' ? 'createdAt' : 'updatedAt'
	return list.sort((a, b) => Date.parse(b[key]) - Date.parse(a[key]))
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

/** "Edited just now", "Edited 5 minutes ago", "Edited yesterday", "Edited Mar 4". */
export function formatEdited(iso: string, now: number, verb = 'Edited') {
	const time = Date.parse(iso)
	if (!Number.isFinite(time)) return verb
	const seconds = Math.round((time - now) / 1000)
	const abs = Math.abs(seconds)
	if (abs < 60) return `${verb} just now`
	if (abs < 3600) return `${verb} ${relative.format(Math.round(seconds / 60), 'minute')}`
	if (abs < 86_400) return `${verb} ${relative.format(Math.round(seconds / 3600), 'hour')}`
	if (abs < 7 * 86_400) return `${verb} ${relative.format(Math.round(seconds / 86_400), 'day')}`
	const date = new Date(time)
	const sameYear = date.getFullYear() === new Date(now).getFullYear()
	return `${verb} ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })}`
}

/** Current time, refreshed every minute so relative times stay honest while Home is open. */
export function useMinuteClock() {
	const [now, setNow] = useState(() => Date.now())
	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 60_000)
		return () => window.clearInterval(timer)
	}, [])
	return now
}

// ---- Item counts ---------------------------------------------------------------------------
// The open board writes its item count here; boards not opened since fall back to their newest version.
const COUNTS_KEY = 'board.item-counts.v1'
function loadItemCounts(): Record<string, number> {
	try {
		const value = JSON.parse(localStorage.getItem(boardStorageKey(COUNTS_KEY)) ?? '{}') as unknown
		return value && typeof value === 'object' ? value as Record<string, number> : {}
	} catch { return {} }
}
export function saveItemCount(boardId: string, count: number) {
	const counts = loadItemCounts()
	if (counts[boardId] === count) return
	counts[boardId] = count
	localStorage.setItem(boardStorageKey(COUNTS_KEY), JSON.stringify(counts))
}
function useItemCounts(boards: BoardMeta[]) {
	const [counts, setCounts] = useState(loadItemCounts)
	const ids = boards.map((board) => board.id).join('|')
	useEffect(() => {
		const known = loadItemCounts()
		setCounts(known)
		const missing = boards.map((board) => board.id).filter((id) => known[id] === undefined)
		if (!missing.length) return
		let active = true
		void latestVersionShapeCounts(missing).then((found) => { if (active) setCounts((current) => ({ ...found, ...current })) })
		return () => { active = false }
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [ids])
	return counts
}
const itemsLabel = (count: number | undefined) => count === undefined ? '' : `${count.toLocaleString()} ${count === 1 ? 'item' : 'items'}`

// ---- "Open now" presence -----------------------------------------------------------------
// Every window with a board open writes a heartbeat, so Home can mark boards open elsewhere.
const PRESENCE_KEY = 'board.presence.v1'
const PRESENCE_TTL = 25_000
const TAB_ID = typeof crypto !== 'undefined' ? crypto.randomUUID() : String(Math.random())
type Presence = Record<string, { boardId: string; at: number }>
function readPresence(): Presence {
	try { return JSON.parse(localStorage.getItem(boardStorageKey(PRESENCE_KEY)) ?? '{}') as Presence } catch { return {} }
}
function writePresence(update: (presence: Presence) => void) {
	const presence = readPresence()
	update(presence)
	const now = Date.now()
	for (const [tab, entry] of Object.entries(presence)) if (now - entry.at > PRESENCE_TTL) delete presence[tab]
	localStorage.setItem(boardStorageKey(PRESENCE_KEY), JSON.stringify(presence))
}
export function useBoardPresence(boardId: string | null | undefined) {
	useEffect(() => {
		if (!boardId) return
		const beat = () => writePresence((presence) => { presence[TAB_ID] = { boardId, at: Date.now() } })
		const leave = () => writePresence((presence) => { delete presence[TAB_ID] })
		beat()
		const timer = window.setInterval(beat, 10_000)
		window.addEventListener('pagehide', leave)
		return () => {
			window.clearInterval(timer)
			window.removeEventListener('pagehide', leave)
			leave()
		}
	}, [boardId])
}
function useOpenBoards() {
	const [open, setOpen] = useState<Set<string>>(new Set())
	useEffect(() => {
		const refresh = () => {
			const now = Date.now()
			setOpen(new Set(Object.entries(readPresence())
				.filter(([tab, entry]) => tab !== TAB_ID && now - entry.at <= PRESENCE_TTL)
				.map(([, entry]) => entry.boardId)))
		}
		refresh()
		const timer = window.setInterval(refresh, 10_000)
		window.addEventListener('storage', refresh)
		return () => { window.clearInterval(timer); window.removeEventListener('storage', refresh) }
	}, [])
	return open
}

// ---- Small pieces ----------------------------------------------------------------------------
/** The Board mark: an ink rounded square with two light blocks. */
export function BoardLogo({ name }: { name: string }) {
	return <div className="x4-logo"><span className="x4-logo-mark" aria-hidden="true" />{name}</div>
}

/** A text input that edits a name in place: Enter or blur saves, Escape cancels. */
export function InlineName({ value, onCommit, onCancel, className = '', label }: {
	value: string
	onCommit: (name: string) => void
	onCancel: () => void
	className?: string
	label: string
}) {
	const [draft, setDraft] = useState(value)
	const done = useRef(false)
	const finish = (save: boolean) => {
		if (done.current) return
		done.current = true
		const name = draft.trim()
		if (save && name && name !== value) onCommit(name)
		else onCancel()
	}
	return <input className={`x4-inline-name ${className}`.trim()} aria-label={label} value={draft} maxLength={120} autoFocus spellCheck={false}
		onFocus={(event) => event.currentTarget.select()}
		onChange={(event) => setDraft(event.currentTarget.value)}
		onClick={(event) => event.stopPropagation()}
		onKeyDown={(event) => {
			event.stopPropagation()
			if (event.key === 'Enter') { event.preventDefault(); finish(true) }
			else if (event.key === 'Escape') { event.preventDefault(); finish(false) }
		}}
		onBlur={() => finish(true)} />
}

function Seg<T extends string>({ value, options, onChange, label }: {
	value: T
	options: { value: T; label: ReactNode; title?: string }[]
	onChange: (value: T) => void
	label: string
}) {
	return <div className="x4-seg" role="radiogroup" aria-label={label}>
		{options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={value === option.value}
			aria-label={option.title} title={option.title} className={value === option.value ? 'is-on' : undefined}
			onClick={() => onChange(option.value)}>{option.label}</button>)}
	</div>
}

export function BoardCardMenu({ board, disabled, onRename, onDuplicate, onBackup, onOpenDark, onRemove }: {
	board: BoardMeta
	disabled?: boolean
	onRename: () => void
	onDuplicate: () => void
	onBackup: () => void
	onOpenDark: () => void
	onRemove: () => void
}) {
	return <Dropdown.Root modal={false}>
		<Dropdown.Trigger className="x4-card-more" disabled={disabled} aria-label={`More actions for ${board.name}`} title="More actions">
			<Ellipsis size={16} />
		</Dropdown.Trigger>
		<Dropdown.Portal>
			<Dropdown.Content className="board-control-menu x4-home-menu" align="end" sideOffset={6}>
				<Dropdown.Item onSelect={onRename}><TextCursor size={15} />Rename<Keys keys={['F2']} /></Dropdown.Item>
				<Dropdown.Item onSelect={onDuplicate}><Copy size={15} />Duplicate</Dropdown.Item>
				<Dropdown.Item onSelect={onBackup}><Download size={15} />Download backup</Dropdown.Item>
				<Dropdown.Item onSelect={onOpenDark}><Moon size={15} />Open in dark</Dropdown.Item>
				<Dropdown.Separator />
				<Dropdown.Item className="x4-danger" onSelect={onRemove}><Trash2 size={15} />Remove from Home</Dropdown.Item>
			</Dropdown.Content>
		</Dropdown.Portal>
	</Dropdown.Root>
}

// ---- Home screen -----------------------------------------------------------------------------
export type HomeThumbnail = { url: string; background: string }

export function BoardHomeScreen({
	appName, boards, cloudBoards, thumbnails, busy, cloudBusy, notices, now,
	cloudLabel, onCloud, onLicense, onRestoreBackup, onNew, onOpen, onOpenRemote, onOpenDark, onRename, onDuplicate, onBackup, onRemove,
}: {
	appName: string
	boards: BoardMeta[]
	/** Cloud boards not on this device yet. */
	cloudBoards: CloudBoard[]
	thumbnails: Record<string, HomeThumbnail>
	busy: boolean
	cloudBusy: boolean
	notices: ReactNode
	now: number
	/** Cloud sync label, or null on local-only installs. */
	cloudLabel: string | null
	onCloud: () => void
	/** Opens the tldraw license screen; desktop production builds only. */
	onLicense?: () => void
	onRestoreBackup: (file: File) => void
	onNew: () => void
	onOpen: (board: BoardMeta) => void
	onOpenRemote: (remote: CloudBoard) => void
	onOpenDark: (board: BoardMeta) => void
	onRename: (board: BoardMeta, name: string) => void
	onDuplicate: (board: BoardMeta) => void
	onBackup: (board: BoardMeta) => void
	onRemove: (board: BoardMeta) => void
}) {
	const [query, setQuery] = useState('')
	const [sort, setSort] = useState<HomeSort>(loadHomeSort)
	const [view, setView] = useState<HomeView>(loadHomeView)
	const [renaming, setRenaming] = useState<string | null>(null)
	const searchRef = useRef<HTMLInputElement>(null)
	const backupInput = useRef<HTMLInputElement>(null)
	const counts = useItemCounts(boards)
	const openElsewhere = useOpenBoards()
	const shown = sortBoards(boards, sort, query)
	const needle = query.trim().toLocaleLowerCase()
	const remotes = cloudBoards.filter((remote) => !needle || remote.name.toLocaleLowerCase().includes(needle))
	const totalItems = boards.reduce((sum, board) => sum + (counts[board.id] ?? 0), 0)
	const anyCount = boards.some((board) => counts[board.id] !== undefined)

	// ⌘K focuses search, ⌘N makes a new board, F2 renames the focused card.
	const onNewRef = useRef(onNew)
	onNewRef.current = onNew
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			const mod = event.metaKey || event.ctrlKey
			if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
				event.preventDefault()
				searchRef.current?.focus()
				searchRef.current?.select()
			} else if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'n') {
				event.preventDefault()
				onNewRef.current()
			} else if (event.key === 'F2') {
				const card = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-board-id]')
				if (card?.dataset.boardId) { event.preventDefault(); setRenaming(card.dataset.boardId) }
			}
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [])

	const changeSort = (value: HomeSort) => { localStorage.setItem(SORT_KEY, value); setSort(value) }
	const changeView = (value: HomeView) => { localStorage.setItem(VIEW_KEY, value); setView(value) }

	const preview = (board: BoardMeta) => {
		const thumb = thumbnails[board.id]
		return <span className="x4-thumb" style={thumb ? { background: thumb.background } : undefined}>
			{thumb && <img src={thumb.url} alt="" draggable={false} />}
			{!thumb && counts[board.id] === 0 && <span className="x4-thumb-empty">Empty board</span>}
			{openElsewhere.has(board.id) && view === 'grid' && <span className="x4-open-badge"><i className="x4-dot" />Open now</span>}
		</span>
	}

	const card = (board: BoardMeta) => {
		const editing = renaming === board.id
		const meta = [itemsLabel(counts[board.id]), formatEdited(board.updatedAt, now)].filter(Boolean).join(' · ')
		return <article className="x4-card" key={board.id} data-editing={editing || undefined}>
			<button className="x4-card-open" type="button" data-board-id={board.id} disabled={busy} aria-label={`Open ${board.name}`}
				onClick={() => { if (!editing) onOpen(board) }}>
				{preview(board)}
			</button>
			<div className="x4-card-caption">
				<div className="x4-card-copy">
					{editing
						? <InlineName value={board.name} label="Board name" onCommit={(name) => { setRenaming(null); onRename(board, name) }} onCancel={() => setRenaming(null)} />
						: <b title={board.name}>{board.name}</b>}
					{view === 'grid'
						? <small title={new Date(board.updatedAt).toLocaleString()}>{meta}</small>
						: <small>{openElsewhere.has(board.id) && <span className="x4-open-inline"><i className="x4-dot" />Open now</span>}</small>}
				</div>
				{view === 'list' && <>
					<span className="x4-list-cell">{itemsLabel(counts[board.id]) || '—'}</span>
					<span className="x4-list-cell" title={new Date(board.updatedAt).toLocaleString()}>{formatEdited(board.updatedAt, now, '').trim()}</span>
					<span className="x4-list-cell">{formatEdited(board.createdAt, now, '').trim()}</span>
				</>}
				<BoardCardMenu board={board} disabled={busy} onRename={() => setRenaming(board.id)} onDuplicate={() => onDuplicate(board)}
					onBackup={() => onBackup(board)} onOpenDark={() => onOpenDark(board)} onRemove={() => onRemove(board)} />
			</div>
		</article>
	}

	const remoteCard = (remote: CloudBoard) => {
		const thumb = thumbnails[`cloud:${remote.id}`]
		return <article className="x4-card" key={`cloud-${remote.id}`}>
			<button className="x4-card-open" type="button" disabled={cloudBusy} aria-label={`Open ${remote.name} from the cloud`} onClick={() => onOpenRemote(remote)}>
				<span className="x4-thumb" style={thumb ? { background: thumb.background } : remote.coverBackground ? { background: remote.coverBackground } : undefined}>
					{thumb
						? <>
							<img src={thumb.url} alt="" draggable={false} />
							{view === 'grid' && <span className="x4-cloud-badge"><Cloud size={12} />Cloud</span>}
						</>
						: <span className="x4-thumb-empty"><Cloud size={15} /> In the cloud</span>}
				</span>
			</button>
			<div className="x4-card-caption"><div className="x4-card-copy"><b title={remote.name}>{remote.name}</b><small>Cloud · not on this device yet</small></div>
				{view === 'list' && <><span className="x4-list-cell">—</span><span className="x4-list-cell">—</span><span className="x4-list-cell">—</span></>}
			</div>
		</article>
	}

	const searching = needle.length > 0
	const totalBoards = boards.length + cloudBoards.length
	const shownTotal = shown.length + remotes.length
	return <main className="home-shell x4-home">
		<header className="x4-appbar">
			<BoardLogo name="Board" />
			<label className="x4-search">
				<Search size={15} aria-hidden />
				<input ref={searchRef} type="search" placeholder="Search boards" aria-label="Search boards" value={query}
					onChange={(event) => setQuery(event.currentTarget.value)}
					onKeyDown={(event) => { if (event.key === 'Escape') { setQuery(''); event.currentTarget.blur() } }} />
				{query
					? <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); searchRef.current?.focus() }}><X size={14} /></button>
					: <Keys keys={[MOD_KEY, 'K']} className="x4-search-keys" />}
			</label>
			<input ref={backupInput} type="file" accept=".board,application/octet-stream" hidden onChange={(event) => {
				const file = event.currentTarget.files?.[0]
				event.currentTarget.value = ''
				if (file) onRestoreBackup(file)
			}} />
			<Dropdown.Root modal={false}>
				<Dropdown.Trigger className="x4-ib" aria-label="More" title="More"><Ellipsis size={17} /></Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Content className="board-control-menu x4-home-menu" align="end" sideOffset={8}>
						<Dropdown.Item disabled={busy} onSelect={() => backupInput.current?.click()}><Upload size={15} />{busy ? 'Restoring…' : 'Restore backup…'}</Dropdown.Item>
						{cloudLabel && <Dropdown.Item onSelect={onCloud}><Cloud size={15} />Cloud sync<span className="x4-menu-note">{cloudLabel}</span></Dropdown.Item>}
						{onLicense && <Dropdown.Item onSelect={onLicense}><KeyRound size={15} />tldraw license…</Dropdown.Item>}
						<Dropdown.Separator />
						<Dropdown.Label className="x4-menu-version">{appName}</Dropdown.Label>
					</Dropdown.Content>
				</Dropdown.Portal>
			</Dropdown.Root>
			<button className="x4-btn is-primary is-sm" type="button" disabled={busy} onClick={onNew}><Plus size={15} />New board</button>
		</header>

		<section className="x4-home-body">
			{notices}
			<div className="x4-home-head">
				<h1 className="x4-h1">Boards</h1>
				<span className="x4-sub">
					{searching ? `${shownTotal} of ${totalBoards} ${totalBoards === 1 ? 'board' : 'boards'}` : `${totalBoards.toLocaleString()} ${totalBoards === 1 ? 'board' : 'boards'}`}
					{!searching && anyCount ? ` · ${totalItems.toLocaleString()} ${totalItems === 1 ? 'item' : 'items'}` : ''}
				</span>
				<div className="x4-home-right">
					<Seg label="Sort boards" value={sort} onChange={changeSort}
						options={(Object.keys(SORT_LABELS) as HomeSort[]).map((value) => ({ value, label: SORT_LABELS[value] }))} />
					<Seg label="Layout" value={view} onChange={changeView} options={[
						{ value: 'grid', label: <LayoutGrid size={14} />, title: 'Grid' },
						{ value: 'list', label: <List size={14} />, title: 'List' },
					]} />
				</div>
			</div>

			{view === 'list' && (shown.length > 0 || remotes.length > 0) && <div className="x4-list-head" aria-hidden="true">
				<span>Name</span><span>Items</span><span>Edited</span><span>Created</span><span />
			</div>}
			<section className={view === 'list' ? 'x4-list' : 'x4-grid'} aria-label="Your boards">
				{shown.map(card)}
				{remotes.map(remoteCard)}
				{!searching && (view === 'grid'
					? <button className="x4-newtile" type="button" disabled={busy} onClick={onNew}>
						<span className="x4-newtile-plus"><Plus size={18} /></span>
						<b>New board</b>
						<Keys keys={[MOD_KEY, 'N']} />
					</button>
					: <button className="x4-newrow" type="button" disabled={busy} onClick={onNew}>
						<span className="x4-newtile-plus"><Plus size={15} /></span><b>New board</b><Keys keys={[MOD_KEY, 'N']} />
					</button>)}
				{searching && shown.length === 0 && remotes.length === 0 && <p className="x4-no-results">No boards match “{query.trim()}”.</p>}
			</section>
		</section>
	</main>
}
