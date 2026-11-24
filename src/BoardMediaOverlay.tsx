import { useEffect } from 'react'
import { useEditor, useValue, type TLVideoShape } from 'tldraw'

function getVideoElement(editor: ReturnType<typeof useEditor>, shape: TLVideoShape) {
	const token = shape.id.split(':')[1]
	return editor.getContainer().querySelector<HTMLVideoElement>(`.tl-video-shape-${CSS.escape(token)}`)
}

export function BoardMediaOverlay() {
	const editor = useEditor()
	const videos = useValue('board videos', () => editor.getCurrentPageShapes().filter((shape): shape is TLVideoShape => shape.type === 'video'), [editor])
	const editingShapeId = useValue('editing media', () => editor.getEditingShapeId(), [editor])
	const camera = useValue('media overlay camera', () => editor.getCamera(), [editor])
	void camera

	useEffect(() => {
		for (const shape of videos) {
			if (shape.id !== editingShapeId) getVideoElement(editor, shape)?.pause()
		}
	}, [editor, editingShapeId, videos])

	const play = (shape: TLVideoShape) => {
		const video = getVideoElement(editor, shape)
		if (video) {
			video.muted = false
			void video.play().catch(() => undefined)
		}
		editor.select(shape.id)
		editor.setEditingShape(shape.id)
	}

	return <div className="board-media-overlays" aria-label="Media controls">
		{videos.map((shape) => {
			if (shape.id === editingShapeId) return null
			const bounds = editor.getShapePageBounds(shape)
			if (!bounds) return null
			const topLeft = editor.pageToViewport({ x: bounds.x, y: bounds.y })
			const bottomRight = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
			const width = Math.max(0, bottomRight.x - topLeft.x)
			const height = Math.max(0, bottomRight.y - topLeft.y)
			if (width < 44 || height < 44) return null
			return <div className="board-video-overlay" key={shape.id} style={{ left: topLeft.x, top: topLeft.y, width, height }}>
				<span className="board-video-badge">Video</span>
				<button className="board-video-play" type="button" aria-label="Play video" title="Play video" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); play(shape) }}>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>
				</button>
			</div>
		})}
	</div>
}
