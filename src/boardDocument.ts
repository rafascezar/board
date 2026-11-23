import type { AppState, BinaryFiles } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'

const STORAGE_KEY = 'board.document.v1'

export type BoardObject = {
	id: string
	type: string
	x: number
	y: number
	width: number
	height: number
	rotation: number
	groupIds: readonly string[]
	style: {
		stroke: string
		background: string
		strokeWidth: number
		opacity: number
	}
	text?: string
	points?: readonly (readonly [number, number])[]
	assetId?: string | null
}

export type BoardDocument = {
	format: 'board'
	version: 1
	updatedAt: string
	objects: BoardObject[]
	assets: Array<{
		id: string
		mimeType: string
		createdAt: number
	}>
	engine: {
		name: 'excalidraw'
		version: 1
		elements: readonly ExcalidrawElement[]
		appState: Partial<AppState>
		files: BinaryFiles
	}
}

const emptyDocument = (): BoardDocument => ({
	format: 'board',
	version: 1,
	updatedAt: new Date().toISOString(),
	objects: [],
	assets: [],
	engine: {
		name: 'excalidraw',
		version: 1,
		elements: [],
		appState: {},
		files: {},
	},
})

export function createBoardDocument(
	elements: readonly ExcalidrawElement[],
	appState: AppState,
	files: BinaryFiles,
): BoardDocument {
	const activeElements = elements.filter((element) => !element.isDeleted)

	return {
		format: 'board',
		version: 1,
		updatedAt: new Date().toISOString(),
		objects: activeElements.map((element) => ({
			id: element.id,
			type: element.type,
			x: element.x,
			y: element.y,
			width: element.width,
			height: element.height,
			rotation: element.angle,
			groupIds: element.groupIds,
			style: {
				stroke: element.strokeColor,
				background: element.backgroundColor,
				strokeWidth: element.strokeWidth,
				opacity: element.opacity,
			},
			...('text' in element ? { text: element.text } : {}),
			...('points' in element ? { points: element.points } : {}),
			...('fileId' in element ? { assetId: element.fileId } : {}),
		})),
		assets: Object.values(files).map((file) => ({
			id: file.id,
			mimeType: file.mimeType,
			createdAt: file.created,
		})),
		engine: {
			name: 'excalidraw',
			version: 1,
			elements,
			appState: {
				viewBackgroundColor: appState.viewBackgroundColor,
				scrollX: appState.scrollX,
				scrollY: appState.scrollY,
				zoom: appState.zoom,
			},
			files,
		},
	}
}

export function saveBoardDocument(document: BoardDocument) {
	localStorage.setItem(STORAGE_KEY, JSON.stringify(document))
}

export function loadBoardDocument(): BoardDocument {
	const stored = localStorage.getItem(STORAGE_KEY)
	if (!stored) return emptyDocument()

	try {
		const document = JSON.parse(stored) as BoardDocument
		if (document.format !== 'board' || document.version !== 1) return emptyDocument()
		return document
	} catch {
		return emptyDocument()
	}
}
