import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useEditor, useValue, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import { Check, ChevronDown, GripHorizontal, Minus, Plus, TextCursorInput, X } from 'lucide-react'
import { BoardSelect } from './components/BoardSelect'
import { boardCameraAnimatingAtom } from './boardCamera'
import { isAnimatedImage } from './BoardImageShape'
import { croppingVideoIdAtom, mediaLabelsAtom } from './boardMediaState'
import {
	applyNamesToTargets,
	boardNamingAtom,
	boardRenameOpenAtom,
	buildPatternName,
	formatSuffixSample,
	getNamingTargets,
	getShapeCustomName,
	getShapeDisplayName,
	inferInitialBaseName,
	sortShapesByColumns,
	stripFileExtension,
	type NameSuffixFormat,
	type NameSuffixSeparator,
	type NamingConfig,
} from './boardNaming'

const SEPARATORS: Array<{ value: NameSuffixSeparator; label: string }> = [
	{ value: '_', label: '_' },
	{ value: '-', label: '-' },
	{ value: ' ', label: 'Space' },
]

const FORMATS: Array<{ value: NameSuffixFormat; label: string }> = [
	{ value: '01', label: '01' },
	{ value: '001', label: '001' },
	{ value: '1', label: '1' },
	{ value: 'A', label: 'A' },
]

const PATTERN_TOKENS = [
	['number', 'Number', 'Sequential counter (uses your suffix format)'],
	['original', 'Original', 'Original file name without extension'],
	['frame', 'Frame', 'Containing frame name'],
	['section', 'Section', 'Containing section / frame name'],
	['size', 'Size', 'Item dimensions (e.g. 320x180)'],
	['date', 'Date', 'Today’s date (YYYY-MM-DD)'],
] as const

/** On-canvas name pills for explicitly named items (respects board's Names setting: hover / always / off). */
export function BoardNameLabels() {
	const editor = useEditor()
	const labelMode = useValue('board naming label mode', () => boardNamingAtom.get().labels, [])
	const showMediaLabels = useValue('board media labels', () => mediaLabelsAtom.get(), [])
	const cameraAnimating = useValue('board name labels camera animating', () => boardCameraAnimatingAtom.get(), [])
	const isCropping = useValue('board name labels cropping', () => Boolean(editor.getCroppingShapeId() || croppingVideoIdAtom.get()), [editor])
	const readOnly = useValue('board name labels readOnly', () => editor.getIsReadonly(), [editor])
	const [hoveredPillId, setHoveredPillId] = useState<string | null>(null)
	const [editingId, setEditingId] = useState<TLShapeId | null>(null)
	const [editingDraft, setEditingDraft] = useState('')
	const editInputRef = useRef<HTMLInputElement>(null)
	const cancelEditRef = useRef(false)

	useEffect(() => {
		if (!editingId) return
		cancelEditRef.current = false
		requestAnimationFrame(() => {
			editInputRef.current?.focus()
			editInputRef.current?.select()
		})
	}, [editingId])

	const namedShapes = useValue(
		'board named shapes',
		() => {
			if (labelMode === 'off') return [] as TLShape[]
			// Frames render their own title above top-left; skip them here to avoid duplicate titles.
			return editor.getCurrentPageShapes().filter((s) => s.type !== 'frame' && Boolean(getShapeDisplayName(editor, s)))
		},
		[editor, labelMode],
	)

	const activeIds = useValue(
		'board active name ids',
		() => {
			if (labelMode !== 'hover' || !namedShapes.length) return null
			const set = new Set<string>(editor.getSelectedShapeIds())
			// Include children of selected groups so selecting a group/pile reveals its named items.
			for (const id of editor.getSelectedShapeIds()) {
				const shape = editor.getShape(id)
				if (shape && shape.type === 'group') {
					for (const childId of editor.getSortedChildIdsForParent(id)) set.add(childId)
				}
			}
			const hovered = editor.getHoveredShapeId()
			if (hovered) set.add(hovered)
			return set
		},
		[editor, labelMode, namedShapes.length],
	)

	const camera = useValue(
		'board name labels camera',
		() => (labelMode !== 'off' && namedShapes.length > 0 && !cameraAnimating ? editor.getCamera() : null),
		[editor, labelMode, namedShapes.length, cameraAnimating],
	)
	void camera

	if (labelMode === 'off' || cameraAnimating || isCropping || !namedShapes.length) return null

	const commitInlineEdit = (shape: TLShape) => {
		if (cancelEditRef.current) {
			cancelEditRef.current = false
			setEditingId(null)
			return
		}
		const currentCustom = getShapeCustomName(shape) ?? ''
		const display = getShapeDisplayName(editor, shape)
		const initialValue = currentCustom || (display ? stripFileExtension(display.name) : '')
		const next = editingDraft.trim()
		setEditingId(null)
		if (next === initialValue && !currentCustom) return
		if (next !== currentCustom) {
			applyNamesToTargets(editor, [shape], next, boardNamingAtom.get())
		}
	}

	const startInlineEdit = (shape: TLShape, display: { name: string; isCustom: boolean }) => {
		if (readOnly || editor.isShapeOrAncestorLocked(shape)) return
		editor.select(shape.id)
		setEditingId(shape.id)
		setEditingDraft(display.isCustom ? display.name : stripFileExtension(display.name))
	}

	const screen = editor.getViewportScreenBounds()
	const items: Array<{ shape: TLShape; id: TLShapeId; name: string; isCustom: boolean; left: number; top: number; maxWidth: number }> = []

	for (const shape of namedShapes) {
		const isEditing = editingId === shape.id
		if (labelMode === 'hover' && !isEditing && hoveredPillId !== shape.id && !activeIds?.has(shape.id)) continue
		const display = getShapeDisplayName(editor, shape)
		if (!display) continue
		const bounds = editor.getShapePageBounds(shape)
		if (!bounds) continue
		const tl = editor.pageToViewport({ x: bounds.x, y: bounds.y })
		const br = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
		const width = br.x - tl.x
		const height = br.y - tl.y
		if (!isEditing && (width < 56 || height < 32)) continue
		if (br.x < -40 || br.y < -40 || tl.x > screen.width + 40 || tl.y > screen.height + 40) continue
		// Reserve space on top-right only when a VIDEO or GIF badge is actually shown on this card.
		const hasMediaBadge = showMediaLabels && (shape.type === 'video' || (shape.type === 'image' && isAnimatedImage(editor, shape)))
		const reserveRight = hasMediaBadge ? 62 : 16
		items.push({
			shape,
			id: shape.id,
			name: display.name,
			isCustom: display.isCustom,
			left: tl.x + 8,
			top: tl.y + 8,
			maxWidth: Math.max(isEditing ? 160 : 40, width - reserveRight),
		})
	}

	if (!items.length) return null

	return (
		<div className="board-name-labels">
			{items.map((item) => {
				const isEditing = editingId === item.id
				if (isEditing) {
					return (
						<div
							key={item.id}
							className="board-name-pill is-editing"
							style={{
								maxWidth: Math.max(item.maxWidth, 180),
								transform: `translate3d(${item.left}px, ${item.top}px, 0)`,
							}}
							onPointerDown={(e) => e.stopPropagation()}
						>
							<input
								ref={editInputRef}
								type="text"
								value={editingDraft}
								aria-label="Edit item name"
								spellCheck={false}
								style={{ width: `${Math.max(8, Math.min(28, editingDraft.length + 2))}ch` }}
								onChange={(e) => setEditingDraft(e.target.value)}
								onBlur={() => commitInlineEdit(item.shape)}
								onKeyDown={(e) => {
									e.stopPropagation()
									if (e.key === 'Enter') {
										e.preventDefault()
										commitInlineEdit(item.shape)
										editor.focus()
									} else if (e.key === 'Escape') {
										e.preventDefault()
										cancelEditRef.current = true
										setEditingId(null)
										editor.focus()
									}
								}}
							/>
						</div>
					)
				}
				return (
					<span
						key={item.id}
						className={`board-name-pill ${readOnly ? '' : 'is-editable'} ${item.isCustom ? '' : 'is-original'}`}
						title={readOnly ? item.name : `${item.name} — Click to rename`}
						style={{
							maxWidth: item.maxWidth,
							transform: `translate3d(${item.left}px, ${item.top}px, 0)`,
						}}
						onPointerEnter={() => setHoveredPillId(item.id)}
						onPointerLeave={() => setHoveredPillId((cur) => (cur === item.id ? null : cur))}
						onPointerDown={(e) => {
							e.stopPropagation()
							if (e.button !== 0) return
							if (e.shiftKey) {
								const cur = editor.getSelectedShapeIds()
								editor.setSelectedShapes(cur.includes(item.id) ? cur.filter((id) => id !== item.id) : [...cur, item.id])
								editor.focus()
								return
							}
							if (!readOnly) {
								e.preventDefault()
								startInlineEdit(item.shape, { name: item.name, isCustom: item.isCustom })
							}
						}}
					>
						{item.name}
					</span>
				)
			})}
		</div>
	)
}

function clampBoxPosition(
	left: number,
	top: number,
	width: number,
	height: number,
	screenW: number,
	screenH: number,
	safeTop = 62,
	safeBottom = 74,
	safeLeft = 14,
	safeRight = 14,
): { left: number; top: number } {
	const maxLeft = Math.max(safeLeft, screenW - width - safeRight)
	const maxTop = Math.max(safeTop, screenH - height - safeBottom)
	return {
		left: Math.round(Math.max(safeLeft, Math.min(maxLeft, left))),
		top: Math.round(Math.max(safeTop, Math.min(maxTop, top))),
	}
}

/** Pick the best position right near the selection without covering it or colliding with chrome. */
function computeAnchoredPopoverPos(
	editor: Editor,
	card: HTMLElement,
	multiple: boolean,
	hasPlayableMedia: boolean,
): { left: number; top: number } {
	const containerRect = editor.getContainer().getBoundingClientRect()
	const screen = { width: containerRect.width, height: containerRect.height }
	const ox = containerRect.left
	const oy = containerRect.top
	const bounds = editor.getSelectionPageBounds()
	const width = card.offsetWidth || (multiple ? 376 : 344)
	const height = card.offsetHeight || (multiple ? 320 : 48)
	const hasInspector = typeof document !== 'undefined' && Boolean(document.querySelector('.o4-panel'))
	const safeTop = oy + 66
	const safeBottom = window.innerHeight - (oy + screen.height) + 76
	const safeLeft = ox + 14
	const safeRight = window.innerWidth - (ox + screen.width) + (hasInspector ? 368 : 14)
	const gap = 14

	if (!bounds) {
		return clampBoxPosition(
			ox + (screen.width - width) / 2,
			safeTop + 20,
			width,
			height,
			window.innerWidth,
			window.innerHeight,
			safeTop,
			safeBottom,
			safeLeft,
			safeRight,
		)
	}

	const tlVP = editor.pageToViewport({ x: bounds.x, y: bounds.y })
	const brVP = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
	const tl = { x: ox + tlVP.x, y: oy + tlVP.y }
	const br = { x: ox + brVP.x, y: oy + brVP.y }
	const centerX = (tl.x + br.x) / 2
	const centerY = (tl.y + br.y) / 2
	const bottomGap = hasPlayableMedia ? 52 : gap

	if (!multiple) {
		const aboveY = tl.y - height - gap
		const y = aboveY >= safeTop ? aboveY : br.y + bottomGap
		return clampBoxPosition(
			centerX - width / 2,
			y,
			width,
			height,
			window.innerWidth,
			window.innerHeight,
			safeTop,
			safeBottom,
			safeLeft,
			safeRight,
		)
	}

	const spaceRight = window.innerWidth - safeRight - br.x
	const spaceLeft = tl.x - safeLeft
	const spaceBelow = window.innerHeight - safeBottom - br.y
	const spaceAbove = tl.y - safeTop

	// Prefer the side right beside the selection when it fits cleanly without covering items.
	if (spaceBelow >= height + bottomGap) {
		return clampBoxPosition(
			centerX - width / 2,
			br.y + bottomGap,
			width,
			height,
			window.innerWidth,
			window.innerHeight,
			safeTop,
			safeBottom,
			safeLeft,
			safeRight,
		)
	}
	if (spaceRight >= width + gap) {
		return clampBoxPosition(
			br.x + gap,
			centerY - height / 2,
			width,
			height,
			window.innerWidth,
			window.innerHeight,
			safeTop,
			safeBottom,
			safeLeft,
			safeRight,
		)
	}
	if (spaceLeft >= width + gap) {
		return clampBoxPosition(
			tl.x - width - gap,
			centerY - height / 2,
			width,
			height,
			window.innerWidth,
			window.innerHeight,
			safeTop,
			safeBottom,
			safeLeft,
			safeRight,
		)
	}
	if (spaceAbove >= height + gap) {
		return clampBoxPosition(
			centerX - width / 2,
			tl.y - height - gap,
			width,
			height,
			window.innerWidth,
			window.innerHeight,
			safeTop,
			safeBottom,
			safeLeft,
			safeRight,
		)
	}

	// Selection fills the viewport: anchor near whichever edge has the most breathing room.
	if (spaceRight >= spaceLeft && spaceRight >= 180) {
		return clampBoxPosition(
			window.innerWidth - width - safeRight,
			Math.max(safeTop, centerY - height / 2),
			width,
			height,
			window.innerWidth,
			window.innerHeight,
			safeTop,
			safeBottom,
			safeLeft,
			safeRight,
		)
	}
	return clampBoxPosition(
		centerX - width / 2,
		br.y + bottomGap,
		width,
		height,
		window.innerWidth,
		window.innerHeight,
		safeTop,
		safeBottom,
		safeLeft,
		safeRight,
	)
}

/** Tab/F2 rename popover: anchored close to the selection and draggable anywhere on the canvas. */
export function BoardRenamePopover({
	editor,
	open,
	config,
	onConfigChange,
	onClose,
}: {
	editor: Editor
	open: boolean
	config: NamingConfig
	onConfigChange: (patch: Partial<NamingConfig>) => void
	onClose: () => void
}) {
	const [targets, setTargets] = useState<TLShape[]>([])
	const [draft, setDraft] = useState('')
	const [showConfig, setShowConfig] = useState(false)
	const [mode, setMode] = useState<'pattern' | 'replace'>('pattern')
	const [find, setFind] = useState('')
	const [replacement, setReplacement] = useState('')
	const [order, setOrder] = useState<'rows' | 'columns' | 'selected'>('rows')
	const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
	const [dragging, setDragging] = useState(false)
	const cardRef = useRef<HTMLDivElement>(null)
	const inputRef = useRef<HTMLInputElement>(null)
	const wasOpenRef = useRef(false)
	const draggedRef = useRef(false)
	const dragStateRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null)
	const onCloseRef = useRef(onClose)
	onCloseRef.current = onClose

	const multiple = targets.length > 1
	const camera = useValue(
		'board rename camera',
		() => (open && targets.length > 0 && !draggedRef.current ? editor.getCamera() : null),
		[editor, open, targets.length],
	)

	useEffect(() => {
		const active = Boolean(open && targets.length > 0)
		boardRenameOpenAtom.set(active)
		return () => {
			boardRenameOpenAtom.set(false)
		}
	}, [open, targets.length])

	// Initialize session state strictly on the closed -> open transition so live sync ticks
	// or naming config tweaks never erase what the user is typing.
	useEffect(() => {
		if (!open) {
			wasOpenRef.current = false
			draggedRef.current = false
			dragStateRef.current = null
			setDragging(false)
			setPos(null)
			setShowConfig(false)
			setMode('pattern')
			setFind('')
			setReplacement('')
			setOrder('rows')
			return
		}
		if (wasOpenRef.current) return
		const found = getNamingTargets(editor)
		if (!found.length) {
			onCloseRef.current()
			return
		}
		wasOpenRef.current = true
		draggedRef.current = false
		setPos(null)
		setTargets(found)
		setDraft(inferInitialBaseName(editor, found))
		requestAnimationFrame(() => {
			inputRef.current?.focus()
			inputRef.current?.select()
		})
	}, [editor, open])

	// Smartly anchor near the selection before the user drags, and keep within bounds when resized.
	useLayoutEffect(() => {
		if (!open || !targets.length) return
		const card = cardRef.current
		if (!card) return
		const hasPlayableMedia = targets.some(
			(s) => s.type === 'video' || (s.type === 'image' && isAnimatedImage(editor, s)),
		)
		const updatePosition = () => {
			if (window.matchMedia('(max-width: 740px)').matches) return
			if (draggedRef.current) {
				setPos((current) => {
					if (!current) return current
					const next = clampBoxPosition(
						current.left,
						current.top,
						card.offsetWidth,
						card.offsetHeight,
						window.innerWidth,
						window.innerHeight,
						62,
						14,
						14,
						14,
					)
					return next.left === current.left && next.top === current.top ? current : next
				})
				return
			}
			const next = computeAnchoredPopoverPos(editor, card, targets.length > 1, hasPlayableMedia)
			setPos((current) => (current && current.left === next.left && current.top === next.top ? current : next))
		}
		updatePosition()
		const resize = new ResizeObserver(updatePosition)
		resize.observe(card)
		resize.observe(editor.getContainer())
		return () => {
			resize.disconnect()
		}
	}, [editor, open, targets, camera, showConfig, mode])

	// Dragging listeners (header handle for batch, grip icon/strip for single).
	useEffect(() => {
		if (!dragging) return
		const onMove = (event: PointerEvent) => {
			const drag = dragStateRef.current
			const card = cardRef.current
			if (!drag || !card || event.pointerId !== drag.pointerId) return
			const next = clampBoxPosition(
				event.clientX - drag.offsetX,
				event.clientY - drag.offsetY,
				card.offsetWidth,
				card.offsetHeight,
				window.innerWidth,
				window.innerHeight,
				62,
				14,
				14,
				14,
			)
			setPos((current) => (current && current.left === next.left && current.top === next.top ? current : next))
		}
		const onUp = (event: PointerEvent) => {
			const drag = dragStateRef.current
			if (!drag || event.pointerId !== drag.pointerId) return
			dragStateRef.current = null
			setDragging(false)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
		return () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onUp)
		}
	}, [dragging, editor])

	useEffect(() => {
		if (!open) return
		const onDown = (event: PointerEvent) => {
			const target = event.target as HTMLElement | null
			if (!target) return
			if (cardRef.current?.contains(target)) return
			// Keep the panel open when interacting with portaled dropdowns (e.g. Rename order).
			if (target.closest('[data-radix-popper-content-wrapper], .board-select-menu, [role="menu"], [role="listbox"]')) return
			onCloseRef.current()
			editor.focus()
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				// If a portaled dropdown (Rename order) is open, let Escape dismiss only the dropdown.
				if (document.querySelector('.board-select-menu[data-state="open"]')) return
				event.preventDefault()
				event.stopPropagation()
				onCloseRef.current()
				editor.focus()
			}
		}
		window.addEventListener('pointerdown', onDown, true)
		window.addEventListener('keydown', onKey, true)
		return () => {
			window.removeEventListener('pointerdown', onDown, true)
			window.removeEventListener('keydown', onKey, true)
		}
	}, [editor, open])

	if (!open || !targets.length) return null

	const liveTargets = targets.flatMap((t) => {
		const fresh = editor.getShape(t.id)
		return fresh ? [fresh] : []
	})
	if (!liveTargets.length) return null

	const startDrag = (event: React.PointerEvent) => {
		if (event.button !== 0) return
		if (window.matchMedia('(max-width: 740px)').matches) return
		if ((event.target as HTMLElement | null)?.closest('button, input, [role="combobox"]')) return
		const card = cardRef.current
		if (!card) return
		const rect = card.getBoundingClientRect()
		event.preventDefault()
		event.stopPropagation()
		draggedRef.current = true
		dragStateRef.current = {
			pointerId: event.pointerId,
			offsetX: event.clientX - rect.left,
			offsetY: event.clientY - rect.top,
		}
		setPos({ left: Math.round(rect.left), top: Math.round(rect.top) })
		setDragging(true)
	}

	const resetAnchor = () => {
		const card = cardRef.current
		if (!card || window.matchMedia('(max-width: 740px)').matches) return
		draggedRef.current = false
		const hasPlayableMedia = liveTargets.some(
			(s) => s.type === 'video' || (s.type === 'image' && isAnimatedImage(editor, s)),
		)
		setPos(computeAnchoredPopoverPos(editor, card, liveTargets.length > 1, hasPlayableMedia))
	}

	const hasExistingNames = liveTargets.some((t) => Boolean(getShapeCustomName(t)))
	const rank = new Map(editor.getSelectedShapeIds().map((id, index) => [id, index]))
	const ordered = order === 'rows'
		? liveTargets
		: order === 'columns'
			? sortShapesByColumns(editor, liveTargets)
			: [...liveTargets].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))

	const allPreview = ordered.map((shape, index) => {
		const before = getShapeDisplayName(editor, shape)?.name || shape.type
		const matched = mode === 'replace' ? Boolean(find && before.includes(find)) : Boolean(draft.trim())
		const after = mode === 'replace'
			? (find ? before.split(find).join(replacement).trim() : before)
			: buildPatternName(editor, shape, draft, index, ordered.length, config)
		const changed = mode === 'replace' ? matched && after !== before : Boolean(draft.trim())
		return { id: shape.id, before, after, changed }
	})
	const preview = allPreview.slice(0, 6)
	const hiddenCount = Math.max(0, allPreview.length - preview.length)
	const matchCount = mode === 'replace' ? allPreview.filter((item) => item.changed).length : allPreview.length
	const canApply = mode === 'replace' ? Boolean(find && matchCount > 0) : Boolean(draft.trim())

	const switchMode = (next: 'pattern' | 'replace') => {
		setMode(next)
		if (next === 'replace') setShowConfig(false)
		requestAnimationFrame(() => inputRef.current?.focus())
	}

	const insertToken = (token: string) => {
		const el = inputRef.current
		const start = el?.selectionStart ?? draft.length
		const end = el?.selectionEnd ?? draft.length
		const before = draft.slice(0, start)
		const after = draft.slice(end)
		const needsSep = before.length > 0 && !/[_\-\s/{]$/.test(before)
		const piece = `${needsSep ? config.separator : ''}{${token}}`
		const nextValue = `${before}${piece}${after}`
		const caret = before.length + piece.length
		setDraft(nextValue)
		requestAnimationFrame(() => {
			inputRef.current?.focus()
			inputRef.current?.setSelectionRange(caret, caret)
		})
	}

	const submit = (event: React.FormEvent) => {
		event.preventDefault()
		if (!canApply) return
		applyNamesToTargets(editor, ordered, draft, config, mode === 'replace' ? { find, with: replacement } : undefined)
		onClose()
		editor.focus()
	}

	const clearNames = () => {
		applyNamesToTargets(editor, liveTargets, '', config)
		onCloseRef.current()
		editor.focus()
	}

	const setStart = (next: number) => {
		const clamped = Math.max(0, Math.min(9999, Math.floor(Number.isFinite(next) ? next : 0)))
		onConfigChange({ start: clamped })
	}

	const anchoredStyle = pos ? { left: pos.left, top: pos.top } : undefined

	if (!multiple) {
		const single = ordered[0]
		const before = getShapeDisplayName(editor, single)?.name || single.type
		return (
			<div
				ref={cardRef}
				className={`board-rename-popover is-single ${dragging ? 'is-dragging' : ''}`}
				role="dialog"
				aria-label="Name item"
				style={anchoredStyle}
				onPointerDown={(e) => e.stopPropagation()}
			>
				<form className="board-rename-single-form" onSubmit={submit}>
					<div
						className="board-rename-drag-grip"
						title="Drag to move · Double-click to snap back"
						onPointerDown={startDrag}
						onDoubleClick={resetAnchor}
					>
						<GripHorizontal size={14} aria-hidden="true" />
					</div>
					<div className="board-rename-field">
						<TextCursorInput size={14} className="board-rename-icon" aria-hidden="true" />
						<input
							ref={inputRef}
							type="text"
							value={draft}
							placeholder={before ? `Rename ${before}…` : 'Name item…'}
							aria-label="Item name"
							spellCheck={false}
							onChange={(e) => setDraft(e.target.value)}
						/>
						{hasExistingNames && (
							<button type="button" className="board-rename-inline-clear" onClick={clearNames} title="Clear custom name">
								Clear
							</button>
						)}
					</div>
					<button type="submit" className="board-rename-apply" aria-label="Apply name" title="Apply (Enter)" disabled={!canApply}>
						<Check size={14} />
					</button>
					<button
						type="button"
						className="board-rename-close"
						aria-label="Cancel"
						title="Cancel (Esc)"
						onClick={() => { onCloseRef.current(); editor.focus() }}
					>
						<X size={14} />
					</button>
				</form>
			</div>
		)
	}

	return (
		<div
			ref={cardRef}
			className={`board-rename-popover is-batch x4m-panel ${dragging ? 'is-dragging' : ''}`}
			role="dialog"
			aria-label={`Name ${liveTargets.length} items`}
			style={anchoredStyle}
			onPointerDown={(e) => e.stopPropagation()}
		>
			<div
				className="board-rename-header"
				title="Drag to move · Double-click to snap back near selection"
				onPointerDown={startDrag}
				onDoubleClick={resetAnchor}
			>
				<div className="board-rename-title">
					<GripHorizontal size={14} className="board-rename-grip-icon" aria-hidden="true" />
					<h4>Name {liveTargets.length} items</h4>
				</div>
				<button
					type="button"
					className="board-rename-close"
					aria-label="Cancel"
					title="Close (Esc)"
					onClick={() => { onCloseRef.current(); editor.focus() }}
				>
					<X size={15} />
				</button>
			</div>

			<div className="board-rename-toolbar">
				<div className="x4m-seg" role="group" aria-label="Rename mode">
					<button type="button" aria-pressed={mode === 'pattern'} onClick={() => switchMode('pattern')}>Pattern</button>
					<button type="button" aria-pressed={mode === 'replace'} onClick={() => switchMode('replace')}>Find &amp; replace</button>
				</div>
				<BoardSelect
					ariaLabel="Rename order"
					className="board-rename-order-trigger"
					align="end"
					value={order}
					onChange={setOrder}
					options={[
						{ value: 'rows', label: 'Left to right' },
						{ value: 'columns', label: 'Top to bottom' },
						{ value: 'selected', label: 'As selected' },
					]}
				/>
			</div>

			<form className="board-rename-form" onSubmit={submit}>
				{mode === 'pattern' ? (
					<>
						<div className="board-rename-field">
							<TextCursorInput size={14} className="board-rename-icon" aria-hidden="true" />
							<input
								ref={inputRef}
								type="text"
								value={draft}
								placeholder={`Base name for ${targets.length} items…`}
								aria-label="Base name for selection"
								spellCheck={false}
								onChange={(e) => setDraft(e.target.value)}
							/>
							<button
								type="button"
								className={`board-rename-suffix-btn ${showConfig ? 'is-active' : ''}`}
								aria-expanded={showConfig}
								title="Customize sequential suffix"
								onClick={() => setShowConfig((v) => !v)}
							>
								<span>{formatSuffixSample(config)}</span>
								<ChevronDown size={12} />
							</button>
						</div>

						<div className="board-rename-tokens" role="group" aria-label="Insert pattern tokens">
							{PATTERN_TOKENS.map(([token, label, tip]) => (
								<button key={token} type="button" title={tip} onClick={() => insertToken(token)}>
									+ {label}
								</button>
							))}
						</div>

						{showConfig && (
							<div className="board-rename-config">
								<div className="board-rename-config-row">
									<span>Separator</span>
									<div className="x4m-seg">
										{SEPARATORS.map((opt) => (
											<button
												key={opt.value}
												type="button"
												aria-pressed={config.separator === opt.value}
												onClick={() => onConfigChange({ separator: opt.value })}
											>
												{opt.label}
											</button>
										))}
									</div>
								</div>
								<div className="board-rename-config-row">
									<span>Counter</span>
									<div className="x4m-seg">
										{FORMATS.map((opt) => (
											<button
												key={opt.value}
												type="button"
												aria-pressed={config.format === opt.value}
												onClick={() => onConfigChange({ format: opt.value })}
											>
												{opt.label}
											</button>
										))}
									</div>
								</div>
								<div className="board-rename-config-row">
									<span>Start at</span>
									<div className="x4m-stepper">
										<button type="button" aria-label="Decrease starting number" disabled={config.start <= 0} onClick={() => setStart(config.start - 1)}>
											<Minus size={12} />
										</button>
										<input
											type="number"
											inputMode="numeric"
											min={0}
											max={9999}
											value={config.start}
											aria-label="Starting number"
											onChange={(e) => setStart(e.target.valueAsNumber || 0)}
										/>
										<button type="button" aria-label="Increase starting number" disabled={config.start >= 9999} onClick={() => setStart(config.start + 1)}>
											<Plus size={12} />
										</button>
									</div>
								</div>
							</div>
						)}
					</>
				) : (
					<div className="board-rename-replace-fields">
						<label className="board-rename-field is-labeled">
							<span className="board-rename-field-label">Find</span>
							<input
								ref={inputRef}
								type="text"
								value={find}
								placeholder="Text to match…"
								aria-label="Find text"
								spellCheck={false}
								onChange={(e) => setFind(e.target.value)}
							/>
							{find && (
								<button type="button" className="board-rename-field-clear" aria-label="Clear find text" onClick={() => { setFind(''); inputRef.current?.focus() }}>
									<X size={12} />
								</button>
							)}
						</label>
						<label className="board-rename-field is-labeled">
							<span className="board-rename-field-label">Replace</span>
							<input
								type="text"
								value={replacement}
								placeholder="Replace with…"
								aria-label="Replace with"
								spellCheck={false}
								onChange={(e) => setReplacement(e.target.value)}
							/>
							{replacement && (
								<button type="button" className="board-rename-field-clear" aria-label="Clear replacement text" onClick={() => setReplacement('')}>
									<X size={12} />
								</button>
							)}
						</label>
					</div>
				)}

				<div className="board-rename-preview-card">
					<div className="board-rename-preview-head">
						<span>Preview</span>
						<span className={`board-rename-preview-badge ${mode === 'replace' && find && matchCount === 0 ? 'is-empty' : ''}`}>
							{mode === 'replace'
								? (find ? (matchCount === 0 ? 'No matches' : `${matchCount} of ${targets.length} match`) : `${targets.length} items`)
								: (draft.trim() ? `${targets.length} items` : 'Type a name')}
						</span>
					</div>
					<div className="board-rename-preview-list">
						{preview.map(({ id, before, after, changed }) => (
							<div key={id} className={mode === 'replace' && find && !changed ? 'is-unchanged' : changed ? 'is-changed' : ''}>
								<span title={before}>{before}</span>
								<span className="board-rename-arrow" aria-hidden="true">→</span>
								<b title={after || before}>{after || (mode === 'replace' ? 'Original' : before)}</b>
							</div>
						))}
					</div>
					{hiddenCount > 0 && (
						<div className="board-rename-preview-more">+ {hiddenCount} more {hiddenCount === 1 ? 'item' : 'items'}</div>
					)}
				</div>

				<div className="x4m-ft board-rename-footer">
					{hasExistingNames ? (
						<button type="button" className="board-rename-clear-btn" onClick={clearNames}>
							Clear names
						</button>
					) : (
						<small>Undo puts names back.</small>
					)}
					<button type="button" className="x4m-btn" onClick={() => { onClose(); editor.focus() }}>Cancel</button>
					<button type="submit" className="x4m-btn is-primary" disabled={!canApply}>
						Apply <kbd>↵</kbd>
					</button>
				</div>
			</form>
		</div>
	)
}
