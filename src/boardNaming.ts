import { atom, type Editor, type TLShape } from 'tldraw'
import type { BoardMeta } from './boards'
import { getArrangeShapes } from './boardPowerTools'

export type NameLabelMode = 'hover' | 'always' | 'off'
export type NameSuffixSeparator = '_' | '-' | ' '
export type NameSuffixFormat = '01' | '001' | '1' | 'A'

export type NamingConfig = {
	labels: NameLabelMode
	separator: NameSuffixSeparator
	format: NameSuffixFormat
	start: number
}

const NAMING_DEFAULTS_KEY = 'board.naming-defaults.v1'

export const DEFAULT_NAMING_CONFIG: NamingConfig = {
	labels: 'hover',
	separator: '_',
	format: '01',
	start: 1,
}

export function loadNamingDefaults(): NamingConfig {
	try {
		const raw = localStorage.getItem(NAMING_DEFAULTS_KEY)
		if (!raw) return DEFAULT_NAMING_CONFIG
		const parsed = JSON.parse(raw) as Partial<NamingConfig>
		return {
			labels: parsed.labels === 'always' || parsed.labels === 'off' || parsed.labels === 'hover' ? parsed.labels : 'hover',
			separator: parsed.separator === '-' || parsed.separator === ' ' || parsed.separator === '_' ? parsed.separator : '_',
			format: parsed.format === '001' || parsed.format === '1' || parsed.format === 'A' || parsed.format === '01' ? parsed.format : '01',
			start: typeof parsed.start === 'number' && Number.isFinite(parsed.start) && parsed.start >= 0 ? Math.floor(parsed.start) : 1,
		}
	} catch {
		return DEFAULT_NAMING_CONFIG
	}
}

export function saveNamingDefaults(config: NamingConfig) {
	try {
		localStorage.setItem(NAMING_DEFAULTS_KEY, JSON.stringify(config))
	} catch { /* Ignore storage quota errors. */ }
}

export function getBoardNamingConfig(settings: BoardMeta['settings']): NamingConfig {
	const defaults = loadNamingDefaults()
	return {
		labels: settings?.nameLabels ?? defaults.labels,
		separator: settings?.nameSuffixSeparator ?? defaults.separator,
		format: settings?.nameSuffixFormat ?? defaults.format,
		start: typeof settings?.nameSuffixStart === 'number' && Number.isFinite(settings.nameSuffixStart)
			? Math.max(0, Math.floor(settings.nameSuffixStart))
			: defaults.start,
	}
}

/** Reactive mirror of the open board's naming & label display settings. */
export const boardNamingAtom = atom<NamingConfig>('board naming config', DEFAULT_NAMING_CONFIG)

/** Reactive flag set while the Rename popover is open so spatial gutter overlays step aside. */
export const boardRenameOpenAtom = atom<boolean>('board rename open', false)

export function formatCounter(indexNumber: number, format: NameSuffixFormat): string {
	const n = Math.max(0, Math.floor(indexNumber))
	if (format === '01') return String(n).padStart(2, '0')
	if (format === '001') return String(n).padStart(3, '0')
	if (format === '1') return String(n)
	// Alphabetic: 1 -> A, 2 -> B, ..., 26 -> Z, 27 -> AA
	let value = Math.max(1, n)
	let out = ''
	while (value > 0) {
		value -= 1
		out = String.fromCharCode(65 + (value % 26)) + out
		value = Math.floor(value / 26)
	}
	return out
}

export function formatSuffixSample(config: Pick<NamingConfig, 'separator' | 'format' | 'start'>): string {
	const sep = config.separator === ' ' ? ' ' : config.separator
	return `${sep}${formatCounter(config.start, config.format)}`
}

export function buildItemName(baseName: string, index: number, total: number, config: NamingConfig): string {
	const clean = baseName.trim()
	if (!clean) return ''
	if (total <= 1) return clean
	return `${clean}${config.separator}${formatCounter(config.start + index, config.format)}`
}

export function buildPatternName(editor: Editor, shape: TLShape, pattern: string, index: number, total: number, config: NamingConfig) {
	const tokens = /\{(number|original|frame|section|size|date)\}/g
	if (!pattern.match(tokens)) return buildItemName(pattern, index, total, config)
	const frame = shape.type === 'frame' ? shape : editor.findShapeAncestor(shape, item => item.type === 'frame')
	const bounds = editor.getShapePageBounds(shape)
	const values: Record<string, string> = {
		number: formatCounter(config.start + index, config.format),
		original: stripFileExtension(getShapeOriginalName(editor, shape) || getShapeCustomName(shape) || shape.type),
		frame: frame?.type === 'frame' ? frame.props.name : '',
		section: frame?.type === 'frame' ? frame.props.name : '',
		size: bounds ? `${Math.round(bounds.w)}x${Math.round(bounds.h)}` : '',
		date: new Date().toLocaleDateString('sv-SE'),
	}
	return pattern.replace(tokens, (_, token) => values[token]).trim()
}

const GENERATED_PLACEHOLDER_NAMES = new Set(['tldrawfile', 'blob'])

export function stripFileExtension(name: string): string {
	return name.replace(/\.[a-z0-9]{1,6}$/i, '').trim() || name.trim()
}

export function getShapeCustomName(shape: TLShape): string | null {
	const meta = (shape.meta ?? {}) as Record<string, unknown>
	if (typeof meta.boardName === 'string' && meta.boardName.trim()) return meta.boardName.trim()
	return null
}

/** Returns the shape's original file/source name (or frame title) when it hasn't been custom-named yet. */
export function getShapeOriginalName(editor: Editor, shape: TLShape): string | null {
	if (shape.type === 'frame') {
		const title = shape.props.name.trim()
		return title || null
	}
	if (shape.type !== 'image' && shape.type !== 'video') return null
	const meta = (shape.meta ?? {}) as Record<string, unknown>
	if (typeof meta.boardFileName === 'string' && meta.boardFileName.trim()) {
		const candidate = meta.boardFileName.trim()
		if (!GENERATED_PLACEHOLDER_NAMES.has(candidate.toLowerCase())) return candidate
	}
	const assetId = shape.props.assetId
	if (assetId) {
		const asset = editor.getAsset(assetId)
		if (asset && 'name' in asset.props && typeof asset.props.name === 'string') {
			const candidate = asset.props.name.trim()
			if (candidate && !GENERATED_PLACEHOLDER_NAMES.has(candidate.toLowerCase())) return candidate
		}
	}
	return null
}

/** Custom name first; falls back to the original filename for media shapes. */
export function getShapeDisplayName(editor: Editor, shape: TLShape): { name: string; isCustom: boolean } | null {
	const custom = getShapeCustomName(shape)
	if (custom) return { name: custom, isCustom: true }
	const original = getShapeOriginalName(editor, shape)
	if (original) return { name: original, isCustom: false }
	return null
}

/** Returns unlocked target shapes in spatial reading order (top-to-bottom rows, left-to-right within each row). */
export function getNamingTargets(editor: Editor): TLShape[] {
	const shapes = getArrangeShapes(editor).filter((s) => !editor.isShapeOrAncestorLocked(s))
	const measured = shapes
		.map((shape) => ({ shape, bounds: editor.getShapePageBounds(shape) }))
		.filter((item): item is { shape: TLShape; bounds: NonNullable<ReturnType<Editor['getShapePageBounds']>> } => Boolean(item.bounds))
	if (measured.length <= 1) return measured.map((m) => m.shape)

	// Group into row bands by overlapping vertical intervals, then sort left-to-right inside each row.
	const byTop = [...measured].sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x)
	const rows: Array<{ maxY: number; items: typeof measured }> = []
	for (const item of byTop) {
		const last = rows[rows.length - 1]
		// Treat items whose vertical overlap is at least 35% of the shorter item as the same visual row.
		if (last) {
			const overlap = Math.min(last.maxY, item.bounds.maxY) - item.bounds.y
			const minH = Math.min(item.bounds.h, last.maxY - last.items[0].bounds.y)
			if (overlap > Math.max(1, minH * 0.35)) {
				last.items.push(item)
				last.maxY = Math.max(last.maxY, item.bounds.maxY)
				continue
			}
		}
		rows.push({ maxY: item.bounds.maxY, items: [item] })
	}

	const ordered: TLShape[] = []
	for (const row of rows) {
		row.items.sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
		for (const item of row.items) ordered.push(item.shape)
	}
	return ordered
}

/** Sorts target shapes in column reading order (left-to-right column bands, top-to-bottom within each column). */
export function sortShapesByColumns(editor: Editor, shapes: TLShape[]): TLShape[] {
	const measured = shapes
		.map((shape) => ({ shape, bounds: editor.getShapePageBounds(shape) }))
		.filter((item): item is { shape: TLShape; bounds: NonNullable<ReturnType<Editor['getShapePageBounds']>> } => Boolean(item.bounds))
	if (measured.length <= 1) return measured.map((m) => m.shape)

	const byLeft = [...measured].sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
	const cols: Array<{ maxX: number; items: typeof measured }> = []
	for (const item of byLeft) {
		const last = cols[cols.length - 1]
		if (last) {
			const overlap = Math.min(last.maxX, item.bounds.maxX) - item.bounds.x
			const minW = Math.min(item.bounds.w, last.maxX - last.items[0].bounds.x)
			if (overlap > Math.max(1, minW * 0.35)) {
				last.items.push(item)
				last.maxX = Math.max(last.maxX, item.bounds.maxX)
				continue
			}
		}
		cols.push({ maxX: item.bounds.maxX, items: [item] })
	}

	const ordered: TLShape[] = []
	for (const col of cols) {
		col.items.sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x)
		for (const item of col.items) ordered.push(item.shape)
	}
	return ordered
}

/** If selected items already share a common base prefix before a suffix (e.g. hero_01..hero_05), suggest "hero". */
export function inferInitialBaseName(editor: Editor, targets: TLShape[]): string {
	if (!targets.length) return ''
	if (targets.length === 1) {
		const custom = getShapeCustomName(targets[0])
		if (custom) return custom
		const original = getShapeOriginalName(editor, targets[0])
		return original ? stripFileExtension(original) : ''
	}
	const names = targets.map(getShapeCustomName).filter((n): n is string => Boolean(n))
	if (!names.length) return ''
	const stripped = names.map((name) => name.replace(/(?:[_\-\s])(?:\d+|[A-Z]{1,3})$/, '').trim())
	const first = stripped[0]
	if (first && stripped.every((s) => s === first)) return first
	return ''
}

export function applyNamesToTargets(editor: Editor, targets: TLShape[], baseName: string, config: NamingConfig, replace?: { find: string; with: string }) {
	if (!targets.length || editor.getIsReadonly()) return
	const clean = baseName.trim()
	const updates = targets.flatMap((shape, index) => {
		const source = getShapeDisplayName(editor, shape)?.name || ''
		if (replace && (!replace.find || !source.includes(replace.find))) return []
		const nextName = replace?.find ? source.split(replace.find).join(replace.with).trim()
			: clean ? buildPatternName(editor, shape, clean, index, targets.length, config) : ''
		if (!replace && !clean && !getShapeCustomName(shape)) return []
		const nextMeta = { ...(shape.meta ?? {}), boardName: nextName || null }
		if (shape.type === 'frame' && nextName) {
			return [{ id: shape.id, type: shape.type, meta: nextMeta, props: { name: nextName } }]
		}
		return [{ id: shape.id, type: shape.type, meta: nextMeta }]
	})
	if (!updates.length) return
	editor.markHistoryStoppingPoint(replace ? 'Find and replace names' : clean ? (targets.length > 1 ? 'Batch name selection' : 'Name item') : 'Clear names')
	editor.updateShapes(updates as never)
}

export function sanitizeDownloadFileName(name: string): string {
	return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim()
}
