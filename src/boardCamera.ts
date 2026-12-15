import { atom, Box, type Editor } from 'tldraw'

/** True while a smooth Board camera flight is active (lets overlays skip non-essential DOM work). */
export const boardCameraAnimatingAtom = atom('board camera animating', false)

let activeCancel: (() => void) | null = null

export function cancelSmoothCamera() {
	activeCancel?.()
	activeCancel = null
}

function clamp(value: number, min: number, max: number) {
	return Math.max(min, Math.min(max, value))
}

function getZoomLimits(editor: Editor) {
	const steps = editor.getCameraOptions().zoomSteps
	const baseZoom = editor.getBaseZoom()
	const min = (steps[0] ?? 0.005) * baseZoom
	const max = (steps[steps.length - 1] ?? 8) * baseZoom
	return { min, max, steps, baseZoom }
}

/**
 * Smooth, high-FPS camera flight using logarithmic zoom interpolation and a
 * snappy ease-out curve. Unlike linear viewport-width interpolation, log-zoom
 * distributes perceived scale evenly across every frame so large zoom jumps
 * (like Ctrl+0) stay silky and never feel steppy.
 */
export function smoothAnimateCamera(
	editor: Editor,
	targetCenter: { x: number; y: number },
	targetZoom: number,
	durationMs = 260,
) {
	cancelSmoothCamera()
	const { isLocked } = editor.getCameraOptions()
	if (isLocked) return

	const screen = editor.getViewportScreenBounds()
	if (screen.width <= 0 || screen.height <= 0) return

	const { min, max } = getZoomLimits(editor)
	const z1 = clamp(targetZoom, min, max)
	const startCam = editor.getCamera()
	const z0 = Math.max(startCam.z, 1e-4)
	const c0 = {
		x: -startCam.x + screen.width / (2 * z0),
		y: -startCam.y + screen.height / (2 * z0),
	}
	const c1 = targetCenter

	const zoomRatio = z1 / z0
	const sameZoom = Math.abs(zoomRatio - 1) < 1e-4
	const samePos = Math.hypot(c1.x - c0.x, c1.y - c0.y) * z1 < 0.5
	if (sameZoom && samePos) return

	const speed = editor.user.getAnimationSpeed()
	const duration = speed > 0 ? durationMs / speed : 0
	const applyAt = (cx: number, cy: number, z: number) => {
		const x = -cx + screen.width / (2 * z)
		const y = -cy + screen.height / (2 * z)
		editor.setCamera({ x, y, z }, { immediate: true, force: true })
	}

	if (duration <= 0) {
		applyAt(c1.x, c1.y, z1)
		return
	}

	editor.stopCameraAnimation()
	boardCameraAnimatingAtom.set(true)

	const container = editor.getContainer()
	let rafId = 0
	let stopped = false
	const startTime = performance.now()

	const cleanup = () => {
		if (stopped) return
		stopped = true
		if (rafId) cancelAnimationFrame(rafId)
		container.removeEventListener('wheel', cleanup)
		container.removeEventListener('pointerdown', cleanup)
		boardCameraAnimatingAtom.set(false)
		if (activeCancel === cleanup) activeCancel = null
	}

	activeCancel = cleanup
	container.addEventListener('wheel', cleanup, { passive: true, once: true })
	container.addEventListener('pointerdown', cleanup, { passive: true, once: true })

	const invZ0 = 1 / z0
	const invZ1 = 1 / z1
	const invSpan = invZ1 - invZ0

	const tick = (now: number) => {
		if (stopped) return
		const rawT = clamp((now - startTime) / duration, 0, 1)
		// Snappy quartic ease-out: immediate launch on frame 1, silky glide to rest
		const ease = 1 - Math.pow(1 - rawT, 4)

		const z = sameZoom ? z1 : z0 * Math.pow(zoomRatio, ease)
		// Match center interpolation to inverse-zoom so the target travels in a straight line on screen
		const u = sameZoom || Math.abs(invSpan) < 1e-7 ? ease : (1 / z - invZ0) / invSpan
		const cx = c0.x + (c1.x - c0.x) * u
		const cy = c0.y + (c1.y - c0.y) * u

		applyAt(cx, cy, z)

		if (rawT >= 1) {
			cleanup()
		} else {
			rafId = requestAnimationFrame(tick)
		}
	}

	rafId = requestAnimationFrame(tick)
}

export function smoothZoomToBounds(editor: Editor, bounds: Box, inset = 72, durationMs = 260) {
	const screen = editor.getViewportScreenBounds()
	if (screen.width <= 0 || screen.height <= 0 || bounds.w <= 0 || bounds.h <= 0) return
	const availW = Math.max(40, screen.width - inset * 2)
	const availH = Math.max(40, screen.height - inset * 2)
	const targetZoom = Math.min(availW / bounds.w, availH / bounds.h)
	smoothAnimateCamera(editor, { x: bounds.midX, y: bounds.midY }, targetZoom, durationMs)
}

export function smoothZoomToFit(editor: Editor, durationMs = 260) {
	const ids = [...editor.getCurrentPageShapeIds()].filter((id) => !editor.isShapeHidden(id))
	if (!ids.length) return
	const boxes: Box[] = []
	for (const id of ids) {
		const b = editor.getShapePageBounds(id)
		if (b) boxes.push(b)
	}
	if (!boxes.length) return
	smoothZoomToBounds(editor, Box.Common(boxes), 72, durationMs)
}

export function smoothResetZoom(editor: Editor, durationMs = 210) {
	const vp = editor.getViewportPageBounds()
	smoothAnimateCamera(editor, { x: vp.midX, y: vp.midY }, editor.getBaseZoom(), durationMs)
}

export function smoothStepZoom(editor: Editor, direction: 'in' | 'out', durationMs = 180) {
	const { steps, baseZoom } = getZoomLimits(editor)
	const current = editor.getZoomLevel() / baseZoom
	let nextStep = current
	if (direction === 'in') {
		nextStep = steps.find((s) => s > current * 1.02) ?? steps[steps.length - 1]
	} else {
		for (let i = steps.length - 1; i >= 0; i--) {
			if (steps[i] < current * 0.98) {
				nextStep = steps[i]
				break
			}
		}
	}
	const vp = editor.getViewportPageBounds()
	smoothAnimateCamera(editor, { x: vp.midX, y: vp.midY }, nextStep * baseZoom, durationMs)
}
