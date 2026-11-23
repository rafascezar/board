import { Excalidraw } from '@excalidraw/excalidraw'
import type { AppState, BinaryFiles } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { useMemo, useRef } from 'react'
import { createBoardDocument, loadBoardDocument, saveBoardDocument } from './boardDocument'

const SAVE_DELAY_MS = 350

function App() {
	const initialDocument = useMemo(() => loadBoardDocument(), [])
	const saveTimer = useRef<number | undefined>(undefined)
	const handleChange = (
		elements: readonly ExcalidrawElement[],
		appState: AppState,
		files: BinaryFiles,
	) => {
		window.clearTimeout(saveTimer.current)
		saveTimer.current = window.setTimeout(() => {
			saveBoardDocument(createBoardDocument(elements, appState, files))
		}, SAVE_DELAY_MS)
	}

	return (
		<main className="board-shell">
			<Excalidraw
				initialData={{
					elements: initialDocument.engine.elements,
					appState: {
						...initialDocument.engine.appState,
						currentItemRoughness: 0,
						currentItemFillStyle: 'solid',
						currentItemStrokeColor: '#1f2937',
						currentItemFontFamily: 2,
						viewBackgroundColor: '#f8fafc',
					},
					files: initialDocument.engine.files,
				}}
				langCode="pt-BR"
				name="Board"
				onChange={handleChange}
				renderTopRightUI={() => (
					<div className="save-status" role="status">
						<span className="save-dot saved" />
						Salvamento automático local
					</div>
				)}
				UIOptions={{
					canvasActions: {
						loadScene: false,
						saveToActiveFile: false,
						toggleTheme: false,
					},
				}}
			/>
		</main>
	)
}

export default App
