import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useValue, type Editor, type TLNoteShape } from 'tldraw'
import {
	Bold,
	ChevronDown,
	Columns2,
	Layers,
	Link2,
	List,
	ListChecks,
	Plus,
	RotateCcw,
	Square,
	Strikethrough,
	Trash2,
	UserRound,
} from 'lucide-react'
import {
	STICKY_COLORS,
	getLastStickyColor,
	getStickyAuthor,
	getStickyAuthorName,
	getStickyColorDef,
	isStickyWide,
	nextStickyRotation,
	setLastStickyColor,
	setShowStickyAuthorDefault,
	setStickyAuthorName,
	spawnAdjacentSticky,
	type StickyColorId,
} from './BoardNoteShape'
import { createStickyStack, type BoardStickyStackShape } from './BoardStickyStackShape'

const FONT_OPTIONS: { id: TLNoteShape['props']['font']; label: string }[] = [
	{ id: 'sans', label: 'Sans' },
	{ id: 'serif', label: 'Serif' },
	{ id: 'mono', label: 'Mono' },
	{ id: 'draw', label: 'Hand' },
]

const SIZE_OPTIONS: { id: TLNoteShape['props']['size']; label: string }[] = [
	{ id: 's', label: 'Small' },
	{ id: 'm', label: 'Medium' },
	{ id: 'l', label: 'Large' },
	{ id: 'xl', label: 'XL' },
]

type PopoverKind = 'color' | 'font' | 'size' | 'author' | null

function toggleTipTapCommand(
	editor: Editor,
	note: TLNoteShape,
	cmd: 'bold' | 'strike' | 'bulletList' | 'checklist',
) {
	// If currently editing this sticky, run TipTap command directly on the live rich text editor.
	const rte = editor.getRichTextEditor()
	if (rte && editor.getEditingShapeId() === note.id) {
		if (cmd === 'bold') rte.chain().focus().toggleBold().run()
		else if (cmd === 'strike') rte.chain().focus().toggleStrike().run()
		else if (cmd === 'bulletList') rte.chain().focus().toggleBulletList().run()
		else if (cmd === 'checklist') {
			const text = rte.getText()
			if (text.trim().startsWith('☐ ') || text.trim().startsWith('☑ ')) {
				const next = text
					.split('\n')
					.map((line) => line.replace(/^[☐☑]\s+/, ''))
					.join('\n')
				rte.commands.setContent(next.split('\n').map((l) => `<p>${l}</p>`).join(''))
			} else {
				const lines = text.trim() ? text.split('\n') : ['']
				rte.commands.setContent(lines.map((l) => `<p>☐ ${l.replace(/^[☐☑]\s+/, '')}</p>`).join(''))
			}
			rte.commands.focus('end')
		}
		return
	}

	// Otherwise enter edit mode, select all, and apply formatting cleanly on the next tick.
	editor.setEditingShape(note.id)
	window.setTimeout(() => {
		const live = editor.getRichTextEditor()
		if (!live) return
		if (cmd === 'bold') live.chain().focus().selectAll().toggleBold().run()
		else if (cmd === 'strike') live.chain().focus().selectAll().toggleStrike().run()
		else if (cmd === 'bulletList') live.chain().focus().selectAll().toggleBulletList().run()
		else if (cmd === 'checklist') {
			const text = live.getText()
			const lines = text.trim() ? text.split('\n') : ['']
			const allChecked = lines.every((l) => /^[☐☑]\s/.test(l.trim()))
			const nextLines = allChecked
				? lines.map((l) => l.replace(/^[☐☑]\s+/, ''))
				: lines.map((l) => `☐ ${l.replace(/^[☐☑]\s+/, '')}`)
			live.commands.setContent(nextLines.map((l) => `<p>${l}</p>`).join(''))
			live.commands.focus('end')
		}
	}, 30)
}

export function BoardStickyBar({ editor }: { editor: Editor }) {
	const barRef = useRef<HTMLDivElement>(null)
	const [openPop, setOpenPop] = useState<PopoverKind>(null)
	const [authorInput, setAuthorInput] = useState(() => getStickyAuthorName())

	const selectedKey = useValue(
		'board selected sticky key',
		() => {
			if (editor.getIsReadonly()) return ''
			const selected = editor.getSelectedShapes()
			if (!selected.length || !selected.every((s) => s.type === 'note')) return ''
			if (selected.some((s) => editor.isShapeOrAncestorLocked(s))) return ''
			return selected.map((s) => s.id).join(',')
		},
		[editor],
	)
	const notes = useValue(
		'board selected sticky notes',
		() => {
			if (!selectedKey) return [] as TLNoteShape[]
			return selectedKey
				.split(',')
				.map((id) => editor.getShape(id as TLNoteShape['id']))
				.filter((s): s is TLNoteShape => s?.type === 'note')
		},
		[editor, selectedKey],
	)

	const singleNote = notes.length === 1 ? notes[0] : null
	const isEditing = useValue('board editing sticky', () => {
		const id = editor.getEditingShapeId()
		return Boolean(id && selectedKey && selectedKey.split(',').includes(id))
	}, [editor, selectedKey])

	const interacting = useValue(
		'board sticky interacting',
		() => editor.isInAny('select.translating', 'select.resizing', 'select.rotating', 'select.brushing'),
		[editor],
	)

	// Tab while editing a sticky spawns the next sticky to the right for rapid brainstorming!
	useEffect(() => {
		if (!singleNote || !isEditing) return
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) return
			const target = event.target as HTMLElement | null
			if (!target?.closest('.tl-note__container, .ProseMirror')) return
			event.preventDefault()
			event.stopPropagation()
			spawnAdjacentSticky(editor, singleNote, event.shiftKey ? 'left' : 'right')
		}
		window.addEventListener('keydown', onKeyDown, true)
		return () => window.removeEventListener('keydown', onKeyDown, true)
	}, [editor, singleNote, isEditing])

	// Close popover when selection changes
	useEffect(() => {
		setOpenPop(null)
	}, [singleNote?.id, notes.length])

	// Close popover on outside pointerdown
	useEffect(() => {
		if (!openPop) return
		const onDown = (event: PointerEvent) => {
			if (barRef.current && !barRef.current.contains(event.target as Node)) setOpenPop(null)
		}
		window.addEventListener('pointerdown', onDown, true)
		return () => window.removeEventListener('pointerdown', onDown, true)
	}, [openPop])

	// Compute screen bounds of selection so both the floating bar and 4 quick-add dots track camera zoom/pan live.
	const screenRect = useValue(
		'board sticky screen rect',
		() => {
			if (!selectedKey || interacting) return null
			const pageBounds = editor.getSelectionRotatedPageBounds() ?? editor.getSelectionPageBounds()
			if (!pageBounds) return null
			const tl = editor.pageToViewport({ x: pageBounds.minX, y: pageBounds.minY })
			const br = editor.pageToViewport({ x: pageBounds.maxX, y: pageBounds.maxY })
			return {
				left: Math.round(Math.min(tl.x, br.x)),
				right: Math.round(Math.max(tl.x, br.x)),
				top: Math.round(Math.min(tl.y, br.y)),
				bottom: Math.round(Math.max(tl.y, br.y)),
				cx: Math.round((tl.x + br.x) / 2),
				cy: Math.round((tl.y + br.y) / 2),
				w: Math.round(Math.abs(br.x - tl.x)),
				h: Math.round(Math.abs(br.y - tl.y)),
			}
		},
		[editor, selectedKey, interacting],
	)

	// Keep bar clamped inside viewport — only update state when rounded coordinates actually change.
	const [barPos, setBarPos] = useState<{ left: number; top: number } | null>(null)
	useLayoutEffect(() => {
		if (!screenRect) {
			setBarPos((prev) => (prev === null ? prev : null))
			return
		}
		const el = barRef.current
		const bw = el?.offsetWidth || 380
		const bh = el?.offsetHeight || 44
		const vw = window.innerWidth
		const left = Math.round(Math.max(12 + bw / 2, Math.min(vw - 12 - bw / 2, screenRect.cx)))
		const aboveTop = screenRect.top - bh - 36
		const top = Math.round(aboveTop >= 68 ? aboveTop : Math.min(window.innerHeight - bh - 80, screenRect.bottom + 36))
		setBarPos((prev) => (prev && prev.left === left && prev.top === top ? prev : { left, top }))
	}, [screenRect?.cx, screenRect?.top, screenRect?.bottom, openPop])

	if (!notes.length || !screenRect) return null

	const first = notes[0]
	const activeColor = getStickyColorDef(first)
	const activeWide = isStickyWide(first)
	const activeAuthor = getStickyAuthor(first)
	const isTilted = Math.abs(first.rotation) > 0.004
	const sizeLabel = SIZE_OPTIONS.find((s) => s.id === first.props.size)?.label ?? 'Small'

	const applyColor = (colorId: StickyColorId) => {
		const def = STICKY_COLORS.find((c) => c.id === colorId)
		if (!def) return
		setLastStickyColor(colorId)
		editor.markHistoryStoppingPoint('Sticky color')
		editor.updateShapes(
			notes.map((n) => ({
				id: n.id,
				type: 'note' as const,
				props: { color: def.tldraw },
				meta: { boardNoteColor: def.id },
			})),
		)
	}

	const applyFont = (font: TLNoteShape['props']['font']) => {
		editor.markHistoryStoppingPoint('Sticky font')
		editor.updateShapes(notes.map((n) => ({ id: n.id, type: 'note' as const, props: { font } })))
		setOpenPop(null)
	}

	const applySize = (size: TLNoteShape['props']['size']) => {
		editor.markHistoryStoppingPoint('Sticky size')
		editor.updateShapes(notes.map((n) => ({ id: n.id, type: 'note' as const, props: { size } })))
		setOpenPop(null)
	}

	const toggleWide = () => {
		const nextWide = !activeWide
		editor.markHistoryStoppingPoint(nextWide ? 'Wide sticky' : 'Square sticky')
		editor.updateShapes(notes.map((n) => ({ id: n.id, type: 'note' as const, meta: { boardNoteWide: nextWide } })))
	}

	const toggleTilt = () => {
		editor.markHistoryStoppingPoint(isTilted ? 'Straighten sticky' : 'Tilt sticky')
		editor.updateShapes(
			notes.map((n) => ({
				id: n.id,
				type: 'note' as const,
				rotation: isTilted ? 0 : nextStickyRotation(),
			})),
		)
	}

	const toggleAuthor = () => {
		const nextShow = !activeAuthor
		const name = getStickyAuthorName()
		setShowStickyAuthorDefault(nextShow)
		editor.markHistoryStoppingPoint(nextShow ? 'Show sticky author' : 'Hide sticky author')
		editor.updateShapes(
			notes.map((n) => ({
				id: n.id,
				type: 'note' as const,
				meta: { boardNoteAuthor: nextShow ? name : false },
			})),
		)
	}

	const saveAuthorName = (name: string) => {
		const clean = name.trim() || 'Rafa Cezar'
		setStickyAuthorName(clean)
		setAuthorInput(clean)
		setShowStickyAuthorDefault(true)
		editor.markHistoryStoppingPoint('Update sticky author')
		editor.updateShapes(
			notes.map((n) => ({
				id: n.id,
				type: 'note' as const,
				meta: { boardNoteAuthor: clean },
			})),
		)
		setOpenPop(null)
	}

	const editLink = () => {
		if (!singleNote) return
		const current = singleNote.props.url || ''
		const next = window.prompt('Link URL for this sticky note (leave blank to remove):', current)
		if (next === null) return
		editor.markHistoryStoppingPoint('Sticky link')
		editor.updateShape({ id: singleNote.id, type: 'note', props: { url: next.trim() } })
	}

	const showDots = Boolean(singleNote) && !isEditing && screenRect.w >= 72 && screenRect.h >= 72

	return (
		<>
			{/* Floating FigJam-style Sticky Toolbar */}
			<div
				ref={barRef}
				className="board-sticky-bar"
				role="toolbar"
				aria-label="Sticky note options"
				style={barPos ? { left: `${barPos.left}px`, top: `${barPos.top}px` } : { left: `${screenRect.cx}px`, top: `${Math.max(68, screenRect.top - 68)}px` }}
				onPointerDown={(e) => e.stopPropagation()}
			>
				{/* Color Trigger + Popover */}
				<span className="board-sticky-anchor">
					{openPop === 'color' && (
						<div className="board-sticky-pop is-colors" role="group" aria-label="Sticky colors">
							{STICKY_COLORS.map((c) => (
								<button
									key={c.id}
									type="button"
									className={`board-sticky-swatch${activeColor.id === c.id ? ' is-active' : ''}`}
									style={{ backgroundColor: c.fill }}
									title={c.label}
									aria-label={c.label}
									aria-pressed={activeColor.id === c.id}
									onClick={() => applyColor(c.id)}
								/>
							))}
						</div>
					)}
					<button
						type="button"
						className="board-sticky-btn is-swatch-btn"
						aria-label="Sticky color"
						title="Color"
						aria-expanded={openPop === 'color'}
						onClick={() => setOpenPop((p) => (p === 'color' ? null : 'color'))}
					>
						<i className="board-sticky-dot" style={{ backgroundColor: activeColor.fill }} />
						<ChevronDown size={12} />
					</button>
				</span>

				<span className="board-sticky-sep" aria-hidden="true" />

				{/* Font Trigger + Popover */}
				<span className="board-sticky-anchor">
					{openPop === 'font' && (
						<div className="board-sticky-pop is-menu" role="menu" aria-label="Font">
							{FONT_OPTIONS.map((f) => (
								<button
									key={f.id}
									type="button"
									role="menuitemradio"
									aria-checked={first.props.font === f.id}
									className={first.props.font === f.id ? 'is-active' : undefined}
									onClick={() => applyFont(f.id)}
								>
									{f.label}
								</button>
							))}
						</div>
					)}
					<button
						type="button"
						className="board-sticky-btn is-text"
						aria-label="Font family"
						title="Font"
						aria-expanded={openPop === 'font'}
						onClick={() => setOpenPop((p) => (p === 'font' ? null : 'font'))}
					>
						<span>Aa</span>
						<ChevronDown size={12} />
					</button>
				</span>

				{/* Size Trigger + Popover */}
				<span className="board-sticky-anchor">
					{openPop === 'size' && (
						<div className="board-sticky-pop is-menu" role="menu" aria-label="Text size">
							{SIZE_OPTIONS.map((s) => (
								<button
									key={s.id}
									type="button"
									role="menuitemradio"
									aria-checked={first.props.size === s.id}
									className={first.props.size === s.id ? 'is-active' : undefined}
									onClick={() => applySize(s.id)}
								>
									{s.label}
								</button>
							))}
						</div>
					)}
					<button
						type="button"
						className="board-sticky-btn is-text"
						aria-label="Text size"
						title="Text size"
						aria-expanded={openPop === 'size'}
						onClick={() => setOpenPop((p) => (p === 'size' ? null : 'size'))}
					>
						<span>{sizeLabel}</span>
						<ChevronDown size={12} />
					</button>
				</span>

				{singleNote && (
					<>
						<span className="board-sticky-sep" aria-hidden="true" />
						<button type="button" className="board-sticky-btn" title="Bold (Ctrl+B)" aria-label="Bold"
							onMouseDown={(e) => e.preventDefault()} onClick={() => toggleTipTapCommand(editor, singleNote, 'bold')}>
							<Bold size={15} />
						</button>
						<button type="button" className="board-sticky-btn" title="Strikethrough" aria-label="Strikethrough"
							onMouseDown={(e) => e.preventDefault()} onClick={() => toggleTipTapCommand(editor, singleNote, 'strike')}>
							<Strikethrough size={15} />
						</button>
						<button type="button" className={`board-sticky-btn${singleNote.props.url ? ' is-on' : ''}`} title="Add link" aria-label="Add link"
							onClick={editLink}>
							<Link2 size={15} />
						</button>
						<button type="button" className="board-sticky-btn" title="Bullet list" aria-label="Bullet list"
							onMouseDown={(e) => e.preventDefault()} onClick={() => toggleTipTapCommand(editor, singleNote, 'bulletList')}>
							<List size={15} />
						</button>
						<button type="button" className="board-sticky-btn" title="Checklist" aria-label="Checklist"
							onMouseDown={(e) => e.preventDefault()} onClick={() => toggleTipTapCommand(editor, singleNote, 'checklist')}>
							<ListChecks size={15} />
						</button>
					</>
				)}

				<span className="board-sticky-sep" aria-hidden="true" />

				{/* Square / Wide */}
				<button
					type="button"
					className={`board-sticky-btn${activeWide ? ' is-on' : ''}`}
					title={activeWide ? 'Switch to square sticky' : 'Switch to wide sticky'}
					aria-label={activeWide ? 'Square sticky' : 'Wide sticky'}
					aria-pressed={activeWide}
					onClick={toggleWide}
				>
					{activeWide ? <Square size={15} /> : <Columns2 size={15} />}
				</button>

				{/* Straighten / Playful Tilt */}
				<button
					type="button"
					className={`board-sticky-btn${isTilted ? ' is-on' : ''}`}
					title={isTilted ? 'Straighten (0°)' : 'Playful tilt'}
					aria-label={isTilted ? 'Straighten sticky' : 'Tilt sticky'}
					onClick={toggleTilt}
				>
					<RotateCcw size={14} />
				</button>

				{/* Author Stamp Trigger + Popover */}
				<span className="board-sticky-anchor">
					{openPop === 'author' && (
						<form
							className="board-sticky-pop is-author"
							onSubmit={(e) => {
								e.preventDefault()
								saveAuthorName(authorInput)
							}}
						>
							<label>
								<span>Author stamp</span>
								<input
									type="text"
									value={authorInput}
									onChange={(e) => setAuthorInput(e.target.value)}
									placeholder="Rafa Cezar"
									autoFocus
								/>
							</label>
							<div className="board-sticky-author-acts">
								<button type="button" onClick={() => { toggleAuthor(); setOpenPop(null) }}>
									{activeAuthor ? 'Hide stamp' : 'Show stamp'}
								</button>
								<button type="submit" className="is-primary">Save</button>
							</div>
						</form>
					)}
					<button
						type="button"
						className={`board-sticky-btn${activeAuthor ? ' is-on' : ''}`}
						title={activeAuthor ? `Author: ${activeAuthor} (click to edit/hide)` : 'Show author stamp'}
						aria-label="Author stamp"
						aria-pressed={Boolean(activeAuthor)}
						onClick={() => setOpenPop((p) => (p === 'author' ? null : 'author'))}
					>
						<UserRound size={15} />
					</button>
				</span>

				<span className="board-sticky-sep" aria-hidden="true" />

				{/* Delete */}
				<button
					type="button"
					className="board-sticky-btn is-danger"
					title="Delete sticky"
					aria-label="Delete sticky"
					onClick={() => {
						editor.markHistoryStoppingPoint('Delete sticky')
						editor.deleteShapes(notes.map((n) => n.id))
					}}
				>
					<Trash2 size={15} />
				</button>
			</div>

			{/* 4 Side Quick-Add Dots (↑ ↓ ← →) — rendered without a full-screen wrapper so canvas clicks are never blocked */}
			{showDots && singleNote && (
				<>
					<button
						type="button"
						className="board-sticky-qdot"
						style={{ left: `${screenRect.cx}px`, top: `${screenRect.top - 18}px` }}
						title="Add sticky above"
						aria-label="Add sticky above"
						onPointerDown={(e) => e.stopPropagation()}
						onClick={() => spawnAdjacentSticky(editor, singleNote, 'up')}
					>
						<Plus size={12} strokeWidth={2.4} />
					</button>
					<button
						type="button"
						className="board-sticky-qdot"
						style={{ left: `${screenRect.cx}px`, top: `${screenRect.bottom + 18}px` }}
						title="Add sticky below"
						aria-label="Add sticky below"
						onPointerDown={(e) => e.stopPropagation()}
						onClick={() => spawnAdjacentSticky(editor, singleNote, 'down')}
					>
						<Plus size={12} strokeWidth={2.4} />
					</button>
					<button
						type="button"
						className="board-sticky-qdot"
						style={{ left: `${screenRect.left - 18}px`, top: `${screenRect.cy}px` }}
						title="Add sticky left"
						aria-label="Add sticky left"
						onPointerDown={(e) => e.stopPropagation()}
						onClick={() => spawnAdjacentSticky(editor, singleNote, 'left')}
					>
						<Plus size={12} strokeWidth={2.4} />
					</button>
					<button
						type="button"
						className="board-sticky-qdot"
						style={{ left: `${screenRect.right + 18}px`, top: `${screenRect.cy}px` }}
						title="Add sticky right (Tab)"
						aria-label="Add sticky right"
						onPointerDown={(e) => e.stopPropagation()}
						onClick={() => spawnAdjacentSticky(editor, singleNote, 'right')}
					>
						<Plus size={12} strokeWidth={2.4} />
					</button>
				</>
			)}
		</>
	)
}

/** Floating bar above the bottom dock when Sticky tool (N) is active: 10 pastel colors + Drop Stack pad. */
export function BoardStickyDockBar({ editor }: { editor: Editor }) {
	const [activeColor, setActiveColor] = useState<StickyColorId>(() => getLastStickyColor())

	const pickColor = (id: StickyColorId) => {
		setActiveColor(id)
		setLastStickyColor(id)
	}

	return (
		<div
			className="x4m-topts board-sticky-dock-bar"
			role="toolbar"
			aria-label="Sticky note color and stack"
			onPointerDown={(e) => e.stopPropagation()}
		>
			<div className="board-sticky-dock-colors" role="group" aria-label="Sticky color">
				{STICKY_COLORS.map((c) => (
					<button
						key={c.id}
						type="button"
						className={`board-sticky-dock-swatch${activeColor === c.id ? ' is-active' : ''}`}
						style={{ backgroundColor: c.fill }}
						title={c.label}
						aria-label={c.label}
						aria-pressed={activeColor === c.id}
						onClick={() => pickColor(c.id)}
					/>
				))}
			</div>
			<span className="x4m-vsep" aria-hidden="true" />
			<button
				type="button"
				className="board-sticky-stack-btn"
				title="Drop a real-world sticky pad onto the board"
				onClick={() => createStickyStack(editor, activeColor)}
			>
				<Layers size={15} />
				<span>Stack</span>
			</button>
		</div>
	)
}

/** Compact floating bar above a selected Sticky Stack pad: change pad color or delete. */
export function BoardStickyStackBar({ editor }: { editor: Editor }) {
	const stackKey = useValue(
		'board selected sticky stack key',
		() => {
			if (editor.getIsReadonly()) return ''
			const selected = editor.getSelectedShapes()
			if (!selected.length || !selected.every((s) => s.type === 'board-sticky-stack')) return ''
			return selected.map((s) => s.id).join(',')
		},
		[editor],
	)
	const stacks = useValue(
		'board selected sticky stacks',
		() => {
			if (!stackKey) return [] as BoardStickyStackShape[]
			return stackKey
				.split(',')
				.map((id) => editor.getShape(id as BoardStickyStackShape['id']))
				.filter((s): s is BoardStickyStackShape => s?.type === 'board-sticky-stack')
		},
		[editor, stackKey],
	)
	const interacting = useValue(
		'board stack interacting',
		() => editor.isInAny('select.translating', 'select.resizing', 'select.rotating', 'select.brushing'),
		[editor],
	)
	const rect = useValue(
		'board stack screen rect',
		() => {
			if (!stackKey || interacting) return null
			const bounds = editor.getSelectionRotatedPageBounds() ?? editor.getSelectionPageBounds()
			if (!bounds) return null
			const tl = editor.pageToViewport({ x: bounds.minX, y: bounds.minY })
			const br = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
			return { cx: Math.round((tl.x + br.x) / 2), top: Math.round(Math.min(tl.y, br.y)), bottom: Math.round(Math.max(tl.y, br.y)) }
		},
		[editor, stackKey, interacting],
	)

	if (!stacks.length || !rect) return null
	const activeColor = stacks[0].props.color
	const top = rect.top - 56 >= 68 ? rect.top - 56 : Math.min(window.innerHeight - 120, rect.bottom + 16)

	return (
		<div
			className="board-sticky-bar is-stack-bar"
			role="toolbar"
			aria-label="Sticky stack options"
			style={{ left: `${Math.max(190, Math.min(window.innerWidth - 190, rect.cx))}px`, top: `${top}px` }}
			onPointerDown={(e) => e.stopPropagation()}
		>
			<div className="board-sticky-pop-inline" role="group" aria-label="Stack color">
				{STICKY_COLORS.map((c) => (
					<button
						key={c.id}
						type="button"
						className={`board-sticky-swatch${activeColor === c.id ? ' is-active' : ''}`}
						style={{ backgroundColor: c.fill }}
						title={c.label}
						aria-label={c.label}
						aria-pressed={activeColor === c.id}
						onClick={() => {
							setLastStickyColor(c.id)
							editor.markHistoryStoppingPoint('Sticky stack color')
							editor.updateShapes(
								stacks.map((s) => ({
									id: s.id,
									type: 'board-sticky-stack' as const,
									props: { color: c.id },
								})),
							)
						}}
					/>
				))}
			</div>
			<span className="board-sticky-sep" aria-hidden="true" />
			<button
				type="button"
				className="board-sticky-btn is-danger"
				title="Delete sticky stack"
				aria-label="Delete sticky stack"
				onClick={() => {
					editor.markHistoryStoppingPoint('Delete sticky stack')
					editor.deleteShapes(stacks.map((s) => s.id))
				}}
			>
				<Trash2 size={15} />
			</button>
		</div>
	)
}
