import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useEditor, useValue, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import { Check, ChevronDown, Minus, Plus, TextCursorInput, X } from 'lucide-react'
import { BoardSelect } from './components/BoardSelect'
import { boardCameraAnimatingAtom } from './boardCamera'
import { isAnimatedImage } from './BoardImageShape'
import { mediaLabelsAtom } from './boardMediaState'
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

	if (labelMode === 'off' || cameraAnimating || !namedShapes.length) return null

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

/** Tab/F2 rename popover: compact anchor for a single item, sleek gallery panel for batch naming. */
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
	const [pos, setPos] = useState({ left: 0, top: 0 })
	const cardRef = useRef<HTMLDivElement>(null)
	const inputRef = useRef<HTMLInputElement>(null)

	const multiple = targets.length > 1
	const camera = useValue(
		'board rename single camera',
		() => (open && targets.length === 1 ? editor.getCamera() : null),
		[editor, open, targets.length],
	)

	useEffect(() => {
		const active = Boolean(open && targets.length > 0)
		boardRenameOpenAtom.set(active)
		return () => {
			boardRenameOpenAtom.set(false)
		}
	}, [open, targets.length])

	useEffect(() => {
		if (!open) {
			setShowConfig(false)
			setMode('pattern')
			setFind('')
			setReplacement('')
			setOrder('rows')
			return
		}
		const found = getNamingTargets(editor)
		if (!found.length) {
			onClose()
			return
		}
		setTargets(found)
		setDraft(inferInitialBaseName(editor, found))
	}, [editor, open, onClose])

	useLayoutEffect(() => {
		if (!open || !targets.length) return
		const focus = requestAnimationFrame(() => {
			inputRef.current?.focus()
			inputRef.current?.select()
		})
		if (targets.length > 1) {
			return () => cancelAnimationFrame(focus)
		}
		const card = cardRef.current
		if (!card) return () => cancelAnimationFrame(focus)
		const hasPlayableMedia = targets.some(
			(s) => s.type === 'video' || (s.type === 'image' && isAnimatedImage(editor, s)),
		)
		const updatePosition = () => {
			const screen = editor.getViewportScreenBounds()
			const bounds = editor.getSelectionPageBounds()
			const halfWidth = card.offsetWidth / 2
			const height = card.offsetHeight
			const safeTop = 66
			const safeBottom = 78
			let x = screen.width / 2
			let y = safeTop
			if (bounds) {
				const tl = editor.pageToViewport({ x: bounds.x, y: bounds.y })
				const br = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
				x = (tl.x + br.x) / 2
				y = tl.y - height - 14
				if (y < safeTop) y = br.y + (hasPlayableMedia ? 52 : 14)
			}
			const left = Math.max(halfWidth + 14, Math.min(screen.width - halfWidth - 14, x))
			const top = Math.max(safeTop, Math.min(screen.height - height - safeBottom, y))
			setPos(current => current.left === left && current.top === top ? current : { left, top })
		}
		updatePosition()
		const resize = new ResizeObserver(updatePosition)
		resize.observe(card)
		resize.observe(editor.getContainer())
		return () => {
			cancelAnimationFrame(focus)
			resize.disconnect()
		}
	}, [editor, open, targets, camera])

	useEffect(() => {
		if (!open) return
		const onDown = (event: PointerEvent) => {
			const target = event.target as HTMLElement | null
			if (!target) return
			if (cardRef.current?.contains(target)) return
			// Keep the panel open when interacting with portaled dropdowns (e.g. Rename order).
			if (target.closest('[data-radix-popper-content-wrapper], .board-select-menu, [role="menu"], [role="listbox"]')) return
			onClose()
			editor.focus()
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				// If a portaled dropdown (Rename order) is open, let Escape dismiss only the dropdown.
				if (document.querySelector('.board-select-menu[data-state="open"]')) return
				event.preventDefault()
				event.stopPropagation()
				onClose()
				editor.focus()
			}
		}
		window.addEventListener('pointerdown', onDown, true)
		window.addEventListener('keydown', onKey, true)
		return () => {
			window.removeEventListener('pointerdown', onDown, true)
			window.removeEventListener('keydown', onKey, true)
		}
	}, [editor, open, onClose])

	if (!open || !targets.length) return null

	const hasExistingNames = targets.some((t) => Boolean(getShapeCustomName(t)))
	const rank = new Map(editor.getSelectedShapeIds().map((id, index) => [id, index]))
	const ordered = order === 'rows'
		? targets
		: order === 'columns'
			? sortShapesByColumns(editor, targets)
			: [...targets].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))

	const allPreview = ordered.map((shape, index) => {
		const before = getShapeDisplayName(editor, shape)?.name || shape.type
		const matched = mode === 'replace' ? Boolean(find && before.includes(find)) : Boolean(draft.trim())
		const after = mode === 'replace'
			? (find ? before.split(find).join(replacement).trim() : before)
			: buildPatternName(editor, shape, draft, index, targets.length, config)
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
		applyNamesToTargets(editor, targets, '', config)
		onClose()
		editor.focus()
	}

	const setStart = (next: number) => {
		const clamped = Math.max(0, Math.min(9999, Math.floor(Number.isFinite(next) ? next : 0)))
		onConfigChange({ start: clamped })
	}

	if (!multiple) {
		const single = ordered[0]
		const before = getShapeDisplayName(editor, single)?.name || single.type
		return (
			<div
				ref={cardRef}
				className="board-rename-popover is-single"
				role="dialog"
				aria-label="Name item"
				style={{ left: pos.left, top: pos.top }}
				onPointerDown={(e) => e.stopPropagation()}
			>
				<form className="board-rename-single-form" onSubmit={submit}>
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
						onClick={() => { onClose(); editor.focus() }}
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
			className="board-rename-popover is-batch x4m-panel"
			role="dialog"
			aria-label={`Name ${targets.length} items`}
			onPointerDown={(e) => e.stopPropagation()}
		>
			<div className="board-rename-header">
				<h4>Name {targets.length} items</h4>
				<button
					type="button"
					className="board-rename-close"
					aria-label="Cancel"
					title="Close (Esc)"
					onClick={() => { onClose(); editor.focus() }}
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
