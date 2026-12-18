// Home screen helpers: relative edit times, board sorting and search, and the per-card "⋯" menu.
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { ArrowDownUp, Check, Copy, Download, MoreHorizontal, Pencil, Search, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { BoardMeta } from './boards'

/** Search and sort only appear once Home has enough boards to need them. */
export const HOME_TOOLS_MIN_BOARDS = 6

export type HomeSort = 'edited' | 'name' | 'created'
const SORT_KEY = 'board.home-sort.v1'
const SORT_LABELS: Record<HomeSort, string> = { edited: 'Last edited', name: 'Name', created: 'Date created' }

export function loadHomeSort(): HomeSort {
	const value = localStorage.getItem(SORT_KEY)
	return value === 'name' || value === 'created' ? value : 'edited'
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
export function formatEdited(iso: string, now: number) {
	const time = Date.parse(iso)
	if (!Number.isFinite(time)) return 'Edited'
	const seconds = Math.round((time - now) / 1000)
	const abs = Math.abs(seconds)
	if (abs < 60) return 'Edited just now'
	if (abs < 3600) return `Edited ${relative.format(Math.round(seconds / 60), 'minute')}`
	if (abs < 86_400) return `Edited ${relative.format(Math.round(seconds / 3600), 'hour')}`
	if (abs < 7 * 86_400) return `Edited ${relative.format(Math.round(seconds / 86_400), 'day')}`
	const date = new Date(time)
	const sameYear = date.getFullYear() === new Date(now).getFullYear()
	return `Edited ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })}`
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

export function HomeTools({ query, onQuery, sort, onSort }: {
	query: string
	onQuery: (value: string) => void
	sort: HomeSort
	onSort: (value: HomeSort) => void
}) {
	return <div className="home-tools">
		<label className="home-search">
			<Search size={15} aria-hidden />
			<input type="search" placeholder="Search boards" aria-label="Search boards" value={query}
				onChange={(event) => onQuery(event.currentTarget.value)}
				onKeyDown={(event) => { if (event.key === 'Escape') onQuery('') }} />
			{query && <button type="button" aria-label="Clear search" onClick={() => onQuery('')}><X size={14} /></button>}
		</label>
		<Dropdown.Root modal={false}>
			<Dropdown.Trigger className="home-sort" aria-label={`Sort boards: ${SORT_LABELS[sort]}`}>
				<ArrowDownUp size={14} aria-hidden />{SORT_LABELS[sort]}
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Content className="board-control-menu board-arrange-menu home-menu" align="end" sideOffset={6}>
					<Dropdown.RadioGroup value={sort} onValueChange={(value) => {
						localStorage.setItem(SORT_KEY, value)
						onSort(value as HomeSort)
					}}>
						{(Object.keys(SORT_LABELS) as HomeSort[]).map((value) =>
							<Dropdown.RadioItem key={value} value={value} data-current={value === sort}>
								<span>{SORT_LABELS[value]}</span>
								<Dropdown.ItemIndicator className="board-menu-check"><Check size={14} /></Dropdown.ItemIndicator>
							</Dropdown.RadioItem>)}
					</Dropdown.RadioGroup>
				</Dropdown.Content>
			</Dropdown.Portal>
		</Dropdown.Root>
	</div>
}

export function BoardCardMenu({ board, disabled, onRename, onDuplicate, onBackup, onRemove }: {
	board: BoardMeta
	disabled?: boolean
	onRename: () => void
	onDuplicate: () => void
	onBackup: () => void
	onRemove: () => void
}) {
	return <Dropdown.Root modal={false}>
		<Dropdown.Trigger className="board-card-menu-trigger" disabled={disabled} aria-label={`More actions for ${board.name}`} title="More actions">
			<MoreHorizontal size={16} />
		</Dropdown.Trigger>
		<Dropdown.Portal>
			<Dropdown.Content className="board-control-menu board-arrange-menu home-menu" align="end" sideOffset={6}>
				<Dropdown.Item onSelect={onRename}><Pencil size={14} />Rename</Dropdown.Item>
				<Dropdown.Item onSelect={onDuplicate}><Copy size={14} />Duplicate</Dropdown.Item>
				<Dropdown.Item onSelect={onBackup}><Download size={14} />Download backup</Dropdown.Item>
				<Dropdown.Separator />
				<Dropdown.Item className="home-menu-danger" onSelect={onRemove}><Trash2 size={14} />Remove from Home</Dropdown.Item>
			</Dropdown.Content>
		</Dropdown.Portal>
	</Dropdown.Root>
}
