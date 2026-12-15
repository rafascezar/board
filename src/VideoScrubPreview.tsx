import { useEffect, useRef, useState, type ReactNode } from 'react'

const PREVIEW_W = 160

function formatTime(seconds: number) {
	const s = Math.max(0, Math.floor(seconds))
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Wraps a video's scrub bar: hovering shows the frame at that point in a small thumbnail above it.
// A hidden second <video> on the same source does the seeking, so the clip on the board doesn't move.
export function VideoScrubPreview({ src, duration, children }: { src: string | undefined; duration: number; children: ReactNode }) {
	const wrapRef = useRef<HTMLSpanElement>(null)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const probeRef = useRef<HTMLVideoElement | null>(null)
	const busyRef = useRef(false)
	const wantedRef = useRef<number | null>(null)
	const [hover, setHover] = useState<{ x: number; time: number } | null>(null)
	const [ready, setReady] = useState(false)

	useEffect(() => () => {
		const probe = probeRef.current
		if (probe) { probe.removeAttribute('src'); probe.load() }
		probeRef.current = null
		busyRef.current = false
		wantedRef.current = null
	}, [src])

	const draw = () => {
		const probe = probeRef.current
		const canvas = canvasRef.current
		if (!probe || !canvas || !probe.videoWidth) return
		const h = Math.round((PREVIEW_W * probe.videoHeight) / probe.videoWidth)
		if (canvas.width !== PREVIEW_W || canvas.height !== h) { canvas.width = PREVIEW_W; canvas.height = h }
		canvas.getContext('2d')?.drawImage(probe, 0, 0, PREVIEW_W, h)
		setReady(true)
	}

	// One seek at a time; while it runs only the latest hovered time is remembered.
	const seekProbe = (time: number) => {
		if (!src) return
		let probe = probeRef.current
		if (!probe) {
			probe = document.createElement('video')
			probe.muted = true
			probe.preload = 'auto'
			probe.playsInline = true
			probe.src = src
			probe.addEventListener('seeked', () => {
				if (probe !== probeRef.current) return
				draw()
				busyRef.current = false
				const next = wantedRef.current
				wantedRef.current = null
				if (next != null) seekProbe(next)
			})
			probe.addEventListener('loadeddata', () => {
				const next = wantedRef.current
				wantedRef.current = null
				busyRef.current = false
				if (next != null) seekProbe(next)
			}, { once: true })
			probeRef.current = probe
			busyRef.current = true
			wantedRef.current = time
			return
		}
		if (busyRef.current) { wantedRef.current = time; return }
		busyRef.current = true
		probe.currentTime = Math.min(Math.max(time, 0), Math.max((probe.duration || duration) - 0.05, 0))
	}

	const onMove = (event: React.PointerEvent) => {
		const wrap = wrapRef.current
		if (!wrap || !(duration > 0)) return
		const rect = wrap.getBoundingClientRect()
		const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(rect.width, 1)))
		const time = fraction * duration
		setHover({ x: fraction * rect.width, time })
		seekProbe(time)
	}

	return (
		<span ref={wrapRef} className="board-scrub-preview-wrap" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
			{children}
			{/* Kept mounted so the last frame stays drawn between hovers. */}
			<span className="board-scrub-preview" style={{ left: hover?.x ?? 0, display: hover ? undefined : 'none' }} aria-hidden="true">
				<canvas ref={canvasRef} style={{ visibility: ready ? 'visible' : 'hidden' }} />
				<span>{formatTime(hover?.time ?? 0)}</span>
			</span>
		</span>
	)
}
