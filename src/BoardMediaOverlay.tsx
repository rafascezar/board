import { useEffect, useLayoutEffect, useRef } from 'react'
import { useEditor, useValue, type Editor, type TLImageShape, type TLVideoShape } from 'tldraw'

import { isAnimatedImage } from './BoardImageShape'

type MediaBounds = { left: number; top: number; width: number; height: number }

function getVideoElement(editor: Editor, shape: TLVideoShape) {
	const token = shape.id.split(':')[1]
	return editor.getContainer().querySelector<HTMLVideoElement>(`.tl-video-shape-${CSS.escape(token)}`)
}

function getBounds(editor: Editor, shape: TLImageShape | TLVideoShape): MediaBounds | null {
	const bounds = editor.getShapePageBounds(shape)
	if (!bounds) return null
	const topLeft = editor.pageToViewport({ x: bounds.x, y: bounds.y })
	const bottomRight = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
	const width = Math.max(0, bottomRight.x - topLeft.x)
	const height = Math.max(0, bottomRight.y - topLeft.y)
	return width < 44 || height < 44 ? null : { left: topLeft.x, top: topLeft.y, width, height }
}

function GifControl({ editor, shape, bounds }: { editor: Editor; shape: TLImageShape; bounds: MediaBounds }) {
	const playing = shape.props.playing
	const setPlaying = (next: boolean) => editor.updateShape({ id: shape.id, type: 'image', props: { playing: next } })

	return <div className="board-video-overlay" style={bounds}>
		<span className="board-video-badge">GIF</span>
		<button className={`board-video-play ${playing ? 'is-playing' : ''}`} type="button" aria-label={playing ? 'Pause GIF' : 'Play GIF'} title={playing ? 'Pause GIF' : 'Play GIF'} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setPlaying(!playing) }}>
			{playing
				? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm6 0h4v14h-4z" /></svg>
				: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>}
		</button>
	</div>
}

export function BoardMediaOverlay() {
	const editor = useEditor()
	const initializedMedia = useRef(new Set<string>())
	const media = useValue('board media', () => editor.getCurrentPageShapes().filter((shape): shape is TLImageShape | TLVideoShape => {
		if (shape.type === 'video') return true
		return shape.type === 'image' && !!isAnimatedImage(editor, shape)
	}), [editor])
	const editingShapeId = useValue('editing media', () => editor.getEditingShapeId(), [editor])
	const camera = useValue('media overlay camera', () => editor.getCamera(), [editor])
	void camera

	useLayoutEffect(() => {
		const changes = media.flatMap((shape) => {
			if (initializedMedia.current.has(shape.id)) return []
			initializedMedia.current.add(shape.id)
			return [{ id: shape.id, type: shape.type, props: shape.type === 'video' ? { playing: false, autoplay: false } : { playing: false } }]
		})
		if (changes.length) editor.updateShapes(changes as never)
	}, [editor, media])

	useEffect(() => {
		const changes: Array<{ id: TLVideoShape['id']; type: 'video'; props: { playing: false } }> = []
		for (const shape of media) {
			if (shape.type !== 'video' || shape.id === editingShapeId) continue
			getVideoElement(editor, shape)?.pause()
			if (shape.props.playing) changes.push({ id: shape.id, type: 'video', props: { playing: false } })
		}
		if (changes.length) editor.updateShapes(changes)
	}, [editor, editingShapeId, media])

	const playVideo = (shape: TLVideoShape) => {
		const video = getVideoElement(editor, shape)
		if (video) {
			video.muted = false
			void video.play().catch(() => undefined)
		}
		editor.updateShape({ id: shape.id, type: 'video', props: { playing: true, autoplay: false } })
		editor.select(shape.id)
		editor.setEditingShape(shape.id)
	}

	return <div className="board-media-overlays" aria-label="Media controls">
		{media.map((shape) => {
			const bounds = getBounds(editor, shape)
			if (!bounds) return null
			if (shape.type === 'image') return <GifControl key={shape.id} editor={editor} shape={shape} bounds={bounds} />
			if (shape.id === editingShapeId) return null
			return <div className="board-video-overlay" key={shape.id} style={bounds}>
				<span className="board-video-badge">Video</span>
				<button className="board-video-play" type="button" aria-label="Play video" title="Play video" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); playVideo(shape) }}>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>
				</button>
			</div>
		})}
	</div>
}
