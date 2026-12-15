// Phase 5 Present Mode: fullscreen presentation stepping smoothly through Frames (or Pages).
import { useEffect, useMemo, useState } from 'react'
import { type Editor } from 'tldraw'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'

type Slide =
	| { kind: 'frame'; id: string; title: string }
	| { kind: 'page'; id: string; title: string }

export function PresentMode({ editor, onExit }: { editor: Editor; onExit: () => void }) {
	const slides = useMemo<Slide[]>(() => {
		const frames = editor
			.getCurrentPageShapes()
			.filter((s) => s.type === 'frame')
			.sort((a, b) => {
				const ab = editor.getShapePageBounds(a)
				const bb = editor.getShapePageBounds(b)
				if (!ab || !bb) return 0
				const rowDiff = Math.round(ab.y / 200) - Math.round(bb.y / 200)
				return rowDiff !== 0 ? rowDiff : ab.x - bb.x
			})
		if (frames.length > 0) {
			return frames.map((f, i) => ({
				kind: 'frame',
				id: f.id,
				title: ((f.props as { name?: string }).name || `Frame ${i + 1}`).trim(),
			}))
		}
		return editor.getPages().map((p) => ({ kind: 'page', id: p.id, title: p.name }))
	}, [editor])

	const [index, setIndex] = useState(0)

	useEffect(() => {
		const prevReadonly = editor.getIsReadonly()
		editor.updateInstanceState({ isReadonly: true })
		editor.selectNone()
		return () => {
			editor.updateInstanceState({ isReadonly: prevReadonly })
		}
	}, [editor])

	useEffect(() => {
		const slide = slides[index]
		if (!slide) return
		if (slide.kind === 'frame') {
			const bounds = editor.getShapePageBounds(slide.id as never)
			if (bounds) editor.zoomToBounds(bounds, { inset: 48, animation: { duration: 360 } })
		} else {
			editor.setCurrentPage(slide.id as never)
			requestAnimationFrame(() => editor.zoomToFit({ animation: { duration: 360 } }))
		}
	}, [editor, slides, index])

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault()
				onExit()
			} else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
				e.preventDefault()
				setIndex((i) => Math.min(slides.length - 1, i + 1))
			} else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
				e.preventDefault()
				setIndex((i) => Math.max(0, i - 1))
			}
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [slides.length, onExit])

	const current = slides[index]

	return (
		<div className="board-present-hud" role="region" aria-label="Presentation controls">
			<button
				type="button"
				disabled={index <= 0}
				onClick={() => setIndex((i) => Math.max(0, i - 1))}
				aria-label="Previous slide"
			>
				<ChevronLeft size={18} />
			</button>
			<div className="board-present-label">
				<strong>{current?.title ?? 'Board'}</strong>
				<span>{index + 1} / {Math.max(slides.length, 1)}</span>
			</div>
			<button
				type="button"
				disabled={index >= slides.length - 1}
				onClick={() => setIndex((i) => Math.min(slides.length - 1, i + 1))}
				aria-label="Next slide"
			>
				<ChevronRight size={18} />
			</button>
			<button type="button" className="board-present-exit" onClick={onExit} aria-label="Exit present mode">
				<X size={16} /> Exit
			</button>
		</div>
	)
}
