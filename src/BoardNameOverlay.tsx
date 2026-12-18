import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useEditor, useValue, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import { Check, ChevronDown, TextCursorInput, X } from 'lucide-react'
import { BoardSelect } from './components/BoardSelect'
import { boardCameraAnimatingAtom } from './boardCamera'
import { isAnimatedImage } from './BoardImageShape'
import { mediaLabelsAtom } from './boardMediaState'
import {
	applyNamesToTargets,
	boardNamingAtom,
	buildPatternName,
	formatSuffixSample,
	getNamingTargets,
	getShapeCustomName,
	getShapeDisplayName,
	inferInitialBaseName,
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
			return editor.getCurrentPageShapes().filter((s) => Boolean(getShapeDisplayName(editor, s)))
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
		// Reserve space on top-right for VIDEO / GIF badges when visible so pills never collide.
		const reserveRight = showMediaLabels && (shape.type === 'video' || shape.type === 'image') ? 62 : 16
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

/** Compact floating Tab-triggered rename / batch-naming popover anchored cleanly above the selection. */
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
		const card = cardRef.current
		if (!card) return
		const hasPlayableMedia = targets.some(
			(s) => s.type === 'video' || (s.type === 'image' && isAnimatedImage(editor, s)),
		)
		const updatePosition = () => {
			const screen = editor.getViewportScreenBounds()
			const bounds = editor.getSelectionPageBounds()
			const halfWidth = card.offsetWidth / 2
			const height = card.offsetHeight
			const safeTop = 66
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
			const top = Math.max(safeTop, Math.min(screen.height - height - 14, y))
			setPos(current => current.left === left && current.top === top ? current : { left, top })
		}
		updatePosition()
		const resize = new ResizeObserver(updatePosition)
		resize.observe(card)
		resize.observe(editor.getContainer())
		const focus = requestAnimationFrame(() => {
			inputRef.current?.focus()
			inputRef.current?.select()
		})
		return () => {
			cancelAnimationFrame(focus)
			resize.disconnect()
		}
	}, [editor, open, targets])

	useEffect(() => {
		if (!open) return
		const onDown = (event: PointerEvent) => {
			if (cardRef.current && !cardRef.current.contains(event.target as Node)) {
				onClose()
				editor.focus()
			}
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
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

	const multiple = targets.length > 1
	const hasExistingNames = targets.some((t) => Boolean(getShapeCustomName(t)))
	const rank = new Map(editor.getSelectedShapeIds().map((id, index) => [id, index]))
	const ordered = order === 'rows' ? targets : [...targets].sort((a, b) => {
		if (order === 'selected') return (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || 0
		const aa = editor.getShapePageBounds(a)
		const bb = editor.getShapePageBounds(b)
		return aa && bb ? aa.x - bb.x || aa.y - bb.y : 0
	})
	const preview = ordered.slice(0, 6).map((shape, index) => {
		const before = getShapeDisplayName(editor, shape)?.name || shape.type
		const after = mode === 'replace' ? find ? before.split(find).join(replacement) : before
			: buildPatternName(editor, shape, draft, index, targets.length, config)
		return { id: shape.id, before, after }
	})

	const submit = (event: React.FormEvent) => {
		event.preventDefault()
		if (mode === 'replace' && !find) return
		applyNamesToTargets(editor, ordered, draft, config, mode === 'replace' ? { find, with: replacement } : undefined)
		onClose()
		editor.focus()
	}

	const clearNames = () => {
		applyNamesToTargets(editor, targets, '', config)
		onClose()
		editor.focus()
	}

	return (
		<div
			ref={cardRef}
			className="board-rename-popover"
			role="dialog"
			aria-label={multiple ? `Name ${targets.length} items` : 'Name item'}
			style={{ left: pos.left, top: pos.top }}
			onPointerDown={(e) => e.stopPropagation()}
		>
			{multiple && <div className="board-rename-pattern-controls">
				<button type="button" aria-pressed={mode === 'pattern'} onClick={() => setMode('pattern')}>Pattern</button>
				<button type="button" aria-pressed={mode === 'replace'} onClick={() => setMode('replace')}>Find &amp; replace</button>
				<BoardSelect
					ariaLabel="Rename order"
					value={order}
					onChange={setOrder}
					options={[
						{ value: 'rows', label: 'Left to right' },
						{ value: 'columns', label: 'Top to bottom' },
						{ value: 'selected', label: 'As selected' },
					]}
				/>
			</div>}
			<form className="board-rename-row" onSubmit={submit}>
				<TextCursorInput size={14} className="board-rename-icon" />
				<input
					ref={inputRef}
					type="text"
					value={mode === 'replace' ? find : draft}
					placeholder={mode === 'replace' ? 'Find text…' : multiple ? `Name ${targets.length} items…` : 'Name item…'}
					aria-label={mode === 'replace' ? 'Find text' : multiple ? 'Base name for selection' : 'Item name'}
					spellCheck={false}
					onChange={(e) => mode === 'replace' ? setFind(e.target.value) : setDraft(e.target.value)}
				/>
				{mode === 'replace' && <input aria-label="Replace with" placeholder="Replace with…" value={replacement} onChange={event => setReplacement(event.target.value)} />}
				{multiple && mode === 'pattern' && (
					<button
						type="button"
						className={`board-rename-suffix-btn ${showConfig ? 'is-active' : ''}`}
						title="Customize sequential suffix"
						onClick={() => setShowConfig((v) => !v)}
					>
						<span>{formatSuffixSample(config)}</span>
						<ChevronDown size={12} />
					</button>
				)}
				<button type="submit" className="board-rename-apply" aria-label="Apply name" title="Apply (Enter)">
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

			{multiple && mode === 'pattern' && <div className="board-rename-pattern-controls">
				{([['frame', 'Frame'], ['section', 'Section'], ['number', 'Number'], ['original', 'Original name'], ['size', 'Size'], ['date', 'Date']] as const)
					.map(([token, label]) => <button key={token} type="button" onClick={() => {
						setDraft(value => value + `{${token}}`)
						inputRef.current?.focus()
					}}>+ {label}</button>)}
			</div>}
			{(draft.trim() || find || hasExistingNames) && (
				<div className="board-rename-preview">
					<div className="board-rename-preview-list">
						{preview.map(({ id, before, after }) => <div key={id}><span title={before}>{before}</span><span aria-hidden="true">→</span><b title={after}>{after || 'Unnamed'}</b></div>)}
					</div>
					{hasExistingNames && (
						<button type="button" onClick={clearNames}>Clear</button>
					)}
				</div>
			)}

			{multiple && showConfig && (
				<div className="board-rename-config">
					<div className="board-rename-config-row">
						<span>Separator</span>
						<div className="board-rename-pills">
							{SEPARATORS.map((opt) => (
								<button
									key={opt.value}
									type="button"
									data-active={config.separator === opt.value}
									onClick={() => onConfigChange({ separator: opt.value })}
								>
									{opt.label}
								</button>
							))}
						</div>
					</div>
					<div className="board-rename-config-row">
						<span>Counter</span>
						<div className="board-rename-pills">
							{FORMATS.map((opt) => (
								<button
									key={opt.value}
									type="button"
									data-active={config.format === opt.value}
									onClick={() => onConfigChange({ format: opt.value })}
								>
									{opt.label}
								</button>
							))}
						</div>
					</div>
					<div className="board-rename-config-row">
						<span>Start at</span>
						<input
							type="number"
							min={0}
							max={9999}
							value={config.start}
							aria-label="Starting number"
							onChange={(e) => {
								const next = Math.max(0, Math.min(9999, Number(e.target.value) || 0))
								onConfigChange({ start: next })
							}}
						/>
					</div>
				</div>
			)}
		</div>
	)
}
