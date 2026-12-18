// Explo_04 "Selecting" (sb-select.html): select similar, invert, select all in section, the
// per-kind selection chips, and the organise shortcuts (0 overview, ⇧⌘I invert, ⌘A in a frame).
import { useEffect, useMemo, useState } from 'react'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { ChevronDown, Film, Flag, Image, Maximize2, Palette, RectangleHorizontal, Shapes, Shuffle, SquareDashed, StickyNote, Type, X } from 'lucide-react'
import { useValue, type Editor, type TLAssetId, type TLParentId, type TLShape, type TLShapeId } from 'tldraw'
import { Keys } from './BoardKeys'
import { getFlag } from './boardFlags'
import { goToViewpoint } from './boardViewpoints'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)
const MOD = isMac ? '⌘' : 'Ctrl'
const SHIFT = isMac ? '⇧' : 'Shift'

/* ---------- Scope helpers ---------- */

/** The top-level frame (section) a shape sits in, or null when it's loose on the page. */
export function getSectionId(editor: Editor, shape: TLShape): TLShapeId | null {
	const ancestors = editor.getShapeAncestors(shape)
	const top = ancestors[0] ?? shape
	return top.type === 'frame' && top.id !== shape.id ? top.id : null
}

/** Where "everything" lives for the selection: its shared parent (a frame or group being edited), else the page. */
function selectionScope(editor: Editor): TLParentId {
	const selected = editor.getSelectedShapes()
	const parent = selected[0]?.parentId
	if (parent && selected.every(shape => shape.parentId === parent)) return parent
	return editor.getFocusedGroupId()
}

function selectableIn(editor: Editor, parentId: TLParentId) {
	return editor.getSortedChildIdsForParent(parentId).filter(id => !editor.isShapeOrAncestorLocked(id))
}

export function invertSelection(editor: Editor) {
	const scope = selectionScope(editor)
	const selected = new Set(editor.getSelectedShapeIds())
	editor.setSelectedShapes(selectableIn(editor, scope).filter(id => !selected.has(id)))
}

/** Every item in the frame the selection sits in. Returns false when the selection isn't inside a frame. */
export function selectAllInSection(editor: Editor) {
	const selected = editor.getSelectedShapes()
	const parent = selected[0] && editor.getShape(selected[0].parentId)
	if (!parent || parent.type !== 'frame' || selected.some(shape => shape.parentId !== parent.id)) return false
	editor.setSelectedShapes(selectableIn(editor, parent.id))
	return true
}

/* ---------- Kinds ---------- */

export type SelectKind = 'image' | 'video' | 'note' | 'text' | 'frame' | 'shape'
export function getSelectKind(shape: TLShape): SelectKind {
	if (shape.type === 'image' || shape.type === 'video' || shape.type === 'note' || shape.type === 'text' || shape.type === 'frame') return shape.type
	return 'shape'
}
const KIND_LABEL: Record<SelectKind, string> = { image: 'Images', video: 'Videos', note: 'Notes', text: 'Text', frame: 'Frames', shape: 'Shapes' }
const KIND_ICON: Record<SelectKind, typeof Image> = { image: Image, video: Film, note: StickyNote, text: Type, frame: SquareDashed, shape: Shapes }

/* ---------- Similarity ---------- */

type Orientation = 'Portrait' | 'Landscape' | 'Square'
function orientationOf(editor: Editor, shape: TLShape): Orientation | null {
	const b = editor.getShapePageBounds(shape)
	if (!b || !b.w || !b.h) return null
	const r = b.w / b.h
	return r > 1.08 ? 'Landscape' : r < 0.92 ? 'Portrait' : 'Square'
}

type Rgb = [number, number, number]
const colourCache = new Map<string, Promise<Rgb[] | null>>()

/** Three dominant colours of an image (coarse 4-bit buckets over a 24px copy), cached per asset. */
function imagePalette(editor: Editor, shape: TLShape): Promise<Rgb[] | null> {
	const assetId = (shape.props as { assetId?: TLAssetId | null }).assetId
	if (shape.type !== 'image' || !assetId) return Promise.resolve(null)
	const hydratedAt = (editor.getAsset(assetId)?.meta as { boardHydratedAt?: number } | undefined)?.boardHydratedAt ?? 0
	const cacheKey = `${assetId}:${hydratedAt}`
	let pending = colourCache.get(cacheKey)
	if (!pending) {
		pending = (async () => {
			const w = (shape.props as { w?: number }).w || 400
			const url = await editor.resolveAssetUrl(assetId, { screenScale: Math.min(1, 96 / w), dpr: 1 })
			if (!url) return null
			const img = new window.Image()
			img.crossOrigin = 'anonymous'
			img.src = url
			await img.decode()
			const canvas = document.createElement('canvas')
			canvas.width = 24
			canvas.height = 24
			const ctx = canvas.getContext('2d', { willReadFrequently: true })
			if (!ctx) return null
			ctx.drawImage(img, 0, 0, 24, 24)
			const data = ctx.getImageData(0, 0, 24, 24).data
			const buckets = new Map<number, { n: number; r: number; g: number; b: number }>()
			for (let i = 0; i < data.length; i += 4) {
				const key = (data[i] >> 5) << 6 | (data[i + 1] >> 5) << 3 | (data[i + 2] >> 5)
				const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
				bucket.n++; bucket.r += data[i]; bucket.g += data[i + 1]; bucket.b += data[i + 2]
				buckets.set(key, bucket)
			}
			return [...buckets.values()].sort((a, b) => b.n - a.n).slice(0, 3)
				.map(({ n, r, g, b }) => [Math.round(r / n), Math.round(g / n), Math.round(b / n)] as Rgb)
		})()
			.then((res) => { if (!res) colourCache.delete(cacheKey); return res })
			.catch(() => { colourCache.delete(cacheKey); return null })
		colourCache.set(cacheKey, pending)
	}
	return pending
}
const distance = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

function pageCandidates(editor: Editor) {
	return editor.getCurrentPageShapes().filter(shape => shape.type !== 'group' && !editor.isShapeOrAncestorLocked(shape))
}

function addToSelection(editor: Editor, ids: TLShapeId[]) {
	// A child and its frame can't be selected together; keep the deepest picks.
	const all = new Set([...editor.getSelectedShapeIds(), ...ids])
	editor.setSelectedShapes([...all].filter(id => !editor.getShapeAncestors(id).some(ancestor => all.has(ancestor.id))))
	editor.focus()
}

export function selectSameKind(editor: Editor) {
	const kinds = new Set(editor.getSelectedShapes().map(getSelectKind))
	addToSelection(editor, pageCandidates(editor).filter(shape => kinds.has(getSelectKind(shape))).map(shape => shape.id))
}
export function selectSameOrientation(editor: Editor) {
	const wanted = new Set(editor.getSelectedShapes().map(shape => orientationOf(editor, shape)))
	addToSelection(editor, pageCandidates(editor).filter(shape => shape.type !== 'frame' && wanted.has(orientationOf(editor, shape))).map(shape => shape.id))
}
export function selectSimilarSize(editor: Editor) {
	const areas = editor.getSelectedShapes().map(shape => editor.getShapePageBounds(shape)).filter(Boolean).map(b => b!.w * b!.h)
	if (!areas.length) return
	addToSelection(editor, pageCandidates(editor).filter(shape => {
		const b = editor.getShapePageBounds(shape)
		if (!b || shape.type === 'frame') return false
		const area = b.w * b.h
		return areas.some(target => area >= target * 0.75 && area <= target / 0.75)
	}).map(shape => shape.id))
}
export function selectSameFlag(editor: Editor) {
	const flags = new Set(editor.getSelectedShapes().map(getFlag))
	addToSelection(editor, pageCandidates(editor).filter(shape => shape.type !== 'frame' && flags.has(getFlag(shape))).map(shape => shape.id))
}
export function selectSameSection(editor: Editor) {
	const sections = new Set(editor.getSelectedShapes().map(shape => getSectionId(editor, shape)))
	addToSelection(editor, pageCandidates(editor).filter(shape => shape.type !== 'frame' && sections.has(getSectionId(editor, shape))).map(shape => shape.id))
}
export async function selectSimilarColour(editor: Editor) {
	const selected = editor.getSelectedShapes().filter(shape => shape.type === 'image')
	const targets = (await Promise.all(selected.map(shape => imagePalette(editor, shape)))).flatMap(p => (p ? [p[0]] : []))
	if (!targets.length) return
	const images = pageCandidates(editor).filter(shape => shape.type === 'image').slice(0, 600)
	const palettes = await Promise.all(images.map(shape => imagePalette(editor, shape)))
	addToSelection(editor, images.filter((_, i) => {
		const main = palettes[i]?.[0]
		return !!main && targets.some(target => distance(main, target) < 58)
	}).map(shape => shape.id))
}

/* ---------- UI ---------- */

/** Per-kind chips for a mixed selection (sb-select `.selfilter`): icon, count, × drops that kind. */
export function SelectionKindChips({ editor }: { editor: Editor }) {
	const signature = useValue('selection kinds', () => {
		const counts = new Map<SelectKind, number>()
		for (const shape of editor.getSelectedShapes()) counts.set(getSelectKind(shape), (counts.get(getSelectKind(shape)) ?? 0) + 1)
		return [...counts].map(([kind, n]) => `${kind}:${n}`).join(' ')
	}, [editor])
	const kinds = signature ? signature.split(' ').map(part => part.split(':') as [SelectKind, string]) : []
	if (kinds.length < 2) return null
	return <div className="o4-selfilter" role="group" aria-label="Selection by kind">
		{kinds.map(([kind, n]) => {
			const Icon = KIND_ICON[kind]
			return <span key={kind} className="o4-chip">
				<button type="button" className="o4-chip-keep" title={`Keep only ${KIND_LABEL[kind].toLowerCase()}`}
					onClick={() => { editor.setSelectedShapes(editor.getSelectedShapes().filter(shape => getSelectKind(shape) === kind).map(shape => shape.id)); editor.focus() }}>
					<Icon size={13} />{n}
				</button>
				<button type="button" className="o4-chip-x" aria-label={`Remove ${KIND_LABEL[kind].toLowerCase()} from selection`}
					onClick={() => { editor.setSelectedShapes(editor.getSelectedShapes().filter(shape => getSelectKind(shape) !== kind).map(shape => shape.id)); editor.focus() }}>
					<X size={11} />
				</button>
			</span>
		})}
	</div>
}

/** "Select similar ⌄" (sb-select): adds everything on the page that shares a trait with the selection. */
export function SelectSimilarMenu({ editor, className = 'board-arrange' }: { editor: Editor; className?: string }) {
	const [open, setOpen] = useState(false)
	const [palette, setPalette] = useState<Rgb[] | null>(null)
	const summary = useMemo(() => {
		if (!open) return null
		const selected = editor.getSelectedShapes()
		const kinds = [...new Set(selected.map(getSelectKind))]
		const orientations = [...new Set(selected.map(shape => orientationOf(editor, shape)).filter(Boolean))]
		const flags = [...new Set(selected.map(getFlag))]
		const sections = [...new Set(selected.map(shape => getSectionId(editor, shape)))]
		const sectionName = sections.length === 1
			? sections[0] ? (editor.getShape(sections[0])?.props as { name?: string } | undefined)?.name?.trim() || 'Frame' : 'Loose'
			: 'Mixed'
		return {
			kind: kinds.length === 1 ? KIND_LABEL[kinds[0]] : 'Mixed',
			orientation: orientations.length === 1 ? orientations[0] : 'Mixed',
			flag: flags.length === 1 ? flags[0] === 'pick' ? 'Picked' : flags[0] === 'reject' ? 'Rejected' : 'Unflagged' : 'Mixed',
			section: sectionName,
			hasImage: selected.some(shape => shape.type === 'image'),
			inFrame: selected.length > 0 && selected.every(shape => editor.getShape(shape.parentId)?.type === 'frame' && shape.parentId === selected[0].parentId),
		}
	}, [editor, open])
	useEffect(() => {
		if (!open) return
		const image = editor.getSelectedShapes().find(shape => shape.type === 'image')
		let live = true
		if (image) void imagePalette(editor, image).then(p => { if (live) setPalette(p) })
		else setPalette(null)
		return () => { live = false }
	}, [editor, open])
	return <Dropdown.Root modal={false} open={open} onOpenChange={setOpen}>
		<Dropdown.Trigger className={className} data-state-open={open || undefined}>Select similar<ChevronDown size={12} /></Dropdown.Trigger>
		<Dropdown.Portal>
			<Dropdown.Content className="board-control-menu o4-similar-menu" align="start" sideOffset={8} collisionPadding={10}
				onCloseAutoFocus={event => { event.preventDefault(); editor.focus() }}>
				<Dropdown.Label>Add everything on this page that has…</Dropdown.Label>
				<Dropdown.Item onSelect={() => selectSameKind(editor)}><Image size={15} />The same kind<span className="o4-r">{summary?.kind}</span></Dropdown.Item>
				<Dropdown.Item disabled={!summary?.hasImage} onSelect={() => void selectSimilarColour(editor)}><Palette size={15} />Similar colour
					<span className="o4-r o4-pal">{palette?.map((c, i) => <i key={i} style={{ background: `rgb(${c.join(' ')})` }} />)}</span></Dropdown.Item>
				<Dropdown.Item onSelect={() => selectSameOrientation(editor)}><RectangleHorizontal size={15} />The same orientation<span className="o4-r">{summary?.orientation}</span></Dropdown.Item>
				<Dropdown.Item onSelect={() => selectSimilarSize(editor)}><Maximize2 size={15} />A similar size</Dropdown.Item>
				<Dropdown.Item onSelect={() => selectSameFlag(editor)}><Flag size={15} />The same flag<span className="o4-r">{summary?.flag}</span></Dropdown.Item>
				<Dropdown.Item onSelect={() => selectSameSection(editor)}><SquareDashed size={15} />The same section<span className="o4-r">{summary?.section}</span></Dropdown.Item>
				<Dropdown.Separator />
				<Dropdown.Item onSelect={() => { invertSelection(editor); editor.focus() }}><Shuffle size={15} />Invert selection<span className="o4-r"><Keys keys={[SHIFT, MOD, 'I']} /></span></Dropdown.Item>
				<Dropdown.Item disabled={!summary?.inFrame} onSelect={() => { selectAllInSection(editor); editor.focus() }}><SquareDashed size={15} />Select all in section<span className="o4-r"><Keys keys={[MOD, 'A']} /></span></Dropdown.Item>
			</Dropdown.Content>
		</Dropdown.Portal>
	</Dropdown.Root>
}

/**
 * Organise shortcuts. 0 flies to the overview, ⇧⌘I inverts the selection, ⌘A inside a frame
 * selects that frame's items (outside a frame tldraw's select-all runs). Mounted once per editor.
 */
export function useOrganiseKeys(editor: Editor) {
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.repeat || event.defaultPrevented || editor.getEditingShapeId()) return
			const el = event.target instanceof Element ? event.target : null
			if (el && ((el instanceof HTMLElement && el.isContentEditable) || el.closest('input, textarea, select, [role="dialog"], [role="menu"]'))) return
			if (!editor.getInstanceState().isFocused) return
			const mod = event.ctrlKey || event.metaKey
			const key = event.key.toLowerCase()
			if (!mod && !event.altKey && !event.shiftKey && (event.code === 'Digit0' || event.code === 'Numpad0')) {
				event.preventDefault(); event.stopPropagation()
				goToViewpoint(editor, 'overview')
				return
			}
			if (mod && event.shiftKey && !event.altKey && key === 'i' && editor.isIn('select.idle')) {
				event.preventDefault(); event.stopPropagation()
				invertSelection(editor)
				return
			}
			if (mod && !event.shiftKey && !event.altKey && key === 'a' && editor.isIn('select.idle')) {
				const ids = editor.getSelectedShapeIds()
				const parent = ids.length ? editor.getShape(editor.getShape(ids[0])!.parentId) : null
				const siblings = parent?.type === 'frame' ? selectableIn(editor, parent.id) : []
				// Already holding the whole frame: let tldraw select the page.
				if (siblings.length && siblings.some(id => !ids.includes(id)) && selectAllInSection(editor)) {
					event.preventDefault(); event.stopPropagation()
				}
			}
		}
		window.addEventListener('keydown', onKey, true)
		return () => window.removeEventListener('keydown', onKey, true)
	}, [editor])
}
