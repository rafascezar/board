// GPU image layer (prototype, v2).
//
// When zoomed out, tldraw's per-image DOM elements are the bottleneck: thousands of <img>
// nodes to lay out, decode and composite, plus per-shape culling work on every camera move.
// Below GPU_ZOOM_THRESHOLD this layer:
//   1. draws every image shape as a small preview in one instanced WebGL2 draw call;
//   2. streams medium-size previews for the images actually on screen and draws them on top;
//   3. tells tldraw that all images are culled (a fixed set), so tldraw stops re-checking
//      every shape on each frame and its DOM images stay hidden.
// Close up, tldraw renders full-quality images as before. Selection, hit-testing, editing and
// saving are always tldraw's.
//
// Prototype limits: ignores rotation, crop and parent transforms; previews are generated in
// the browser (the desktop app would get them from the Rust pipeline).
import { BoardGridPattern } from './BoardCanvasGrid'
import { useEffect, useRef } from 'react'
import { atom, computed, react, useEditor, useValue, type Editor, type TLAssetId, type TLImageShape, type TLShapeId } from 'tldraw'
import { getAssetMediaHash, getCachedPreviewBlob, type PreviewTier } from './desktopMedia'
import './gpuImageLayer.css'

/** Below this zoom level the GPU layer takes over from DOM images. */
export const GPU_ZOOM_THRESHOLD = 0.5
/** From this zoom level up, on-screen images also get medium-size previews. */
const MEDIUM_FROM_ZOOM = 0.08
/** From this zoom level up, on-screen images stream large crisp previews. */
const LARGE_FROM_ZOOM = 0.24
const ATLAS = 2048
const MAX_TEXTURE_LAYERS = 16

type Tier = { name: PreviewTier; w: number; h: number; cols: number; perLayer: number; layers: number }
const SMALL: Tier = tier('sm', 64, 48, MAX_TEXTURE_LAYERS) // ~21k previews, up to 256MB GPU
const MEDIUM: Tier = tier('md', 192, 144, 4) // 560 previews for what's on screen, 64MB GPU
const LARGE: Tier = tier('lg', 384, 288, 3) // 105 crisp previews for closer zoom, 48MB GPU
function tier(name: PreviewTier, w: number, h: number, layers: number): Tier {
	const cols = Math.floor(ATLAS / w)
	const perLayer = cols * Math.floor(ATLAS / h)
	return { name, w, h, cols, perLayer, layers }
}
const SMALL_CONCURRENCY = 12
const MEDIUM_CONCURRENCY = 6
const LARGE_CONCURRENCY = 4
const FLOATS = 8 // x, y, w, h, u, v, layer, loaded

const VERT = `#version 300 es
in vec2 corner;
in vec4 rect;      // page x, y, w, h
in vec4 tex;       // u, v (top-left in atlas, 0..1), layer, loaded
uniform vec3 camera;   // x, y, zoom
uniform vec2 viewport; // css px
uniform vec2 cell;     // preview size in atlas units
out vec3 vUv;
out float vLoaded;
void main() {
  vec2 page = rect.xy + corner * rect.zw;
  vec2 screen = (page + camera.xy) * camera.z;
  vec2 clip = screen / viewport * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vUv = vec3(tex.xy + corner * cell, tex.z);
  vLoaded = tex.w;
}`

const FRAG = `#version 300 es
precision mediump float;
precision mediump sampler2DArray;
uniform sampler2DArray atlas;
in vec3 vUv;
in float vLoaded;
out vec4 color;
void main() {
  if (vLoaded < 0.5) { color = vec4(0.86, 0.85, 0.82, 1.0); return; }
  color = texture(atlas, vUv);
}`

/** A texture array of fixed-size previews, filled asynchronously. */
class Atlas {
	texture: WebGLTexture
	slots = new Map<TLAssetId, { index: number; loaded: boolean; lastSeen: number }>()
	free: number[] = []
	queue: TLAssetId[] = []
	queued = new Set<TLAssetId>()
	loading = 0

	constructor(private gl: WebGL2RenderingContext, public t: Tier) {
		this.texture = gl.createTexture()!
		gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture)
		gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, ATLAS, ATLAS, t.layers)
		gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		for (let i = t.perLayer * t.layers - 1; i >= 0; i--) this.free.push(i)
	}

	get capacity() { return this.t.perLayer * this.t.layers }

	uv(index: number): [number, number, number] {
		const within = index % this.t.perLayer
		return [((within % this.t.cols) * this.t.w) / ATLAS, (Math.floor(within / this.t.cols) * this.t.h) / ATLAS, Math.floor(index / this.t.perLayer)]
	}

	/** Reserve a slot; when full, evict the least recently seen slot not seen this frame. */
	claim(assetId: TLAssetId, frame: number) {
		let slot = this.slots.get(assetId)
		if (slot) { slot.lastSeen = frame; return slot }
		if (!this.free.length) {
			let oldest: TLAssetId | undefined
			let oldestSeen = frame
			for (const [id, s] of this.slots) if (s.lastSeen < oldestSeen) { oldest = id; oldestSeen = s.lastSeen }
			if (!oldest) return undefined
			this.free.push(this.slots.get(oldest)!.index)
			this.slots.delete(oldest)
		}
		slot = { index: this.free.pop()!, loaded: false, lastSeen: frame }
		this.slots.set(assetId, slot)
		if (!this.queued.has(assetId)) { this.queued.add(assetId); this.queue.push(assetId) }
		return slot
	}

	upload(index: number, bitmap: ImageBitmap) {
		const gl = this.gl
		const [u, v, layer] = this.uv(index)
		gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture)
		gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, Math.round(u * ATLAS), Math.round(v * ATLAS), layer, this.t.w, this.t.h, 1, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
	}
}

type Instance = { assetId: TLAssetId; x: number; y: number; w: number; h: number }

class GpuImageRenderer {
	private gl: WebGL2RenderingContext
	private program: WebGLProgram
	private u: Record<'camera' | 'viewport' | 'cell', WebGLUniformLocation>
	private small: Atlas
	private medium: Atlas
	private large: Atlas
	private smallPass: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer }
	private mediumPass: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer }
	private largePass: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer }
	private instances: Instance[] = []
	private smallData = new Float32Array(0)
	private mediumData = new Float32Array(MEDIUM.perLayer * MEDIUM.layers * FLOATS)
	private largeData = new Float32Array(LARGE.perLayer * LARGE.layers * FLOATS)
	private smallDirty = true
	private disposed = false
	private raf = 0
	private frame = 0

	constructor(private editor: Editor, private canvas: HTMLCanvasElement, private fallback: () => void) {
		const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true })
		if (!gl) throw new Error('WebGL2 is not available')
		this.gl = gl
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
		this.program = link(gl, VERT, FRAG)
		this.u = {
			camera: gl.getUniformLocation(this.program, 'camera')!,
			viewport: gl.getUniformLocation(this.program, 'viewport')!,
			cell: gl.getUniformLocation(this.program, 'cell')!,
		}
		const corners = gl.createBuffer()!
		gl.bindBuffer(gl.ARRAY_BUFFER, corners)
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
		this.smallPass = this.makePass(corners)
		this.mediumPass = this.makePass(corners)
		this.largePass = this.makePass(corners)
		this.small = new Atlas(gl, SMALL)
		this.medium = new Atlas(gl, MEDIUM)
		this.large = new Atlas(gl, LARGE)
		if (gl.getError() !== gl.NO_ERROR) throw new Error('Preview allocation failed')
	}

	private makePass(corners: WebGLBuffer) {
		const gl = this.gl
		const vao = gl.createVertexArray()!
		gl.bindVertexArray(vao)
		gl.bindBuffer(gl.ARRAY_BUFFER, corners)
		const cornerLoc = gl.getAttribLocation(this.program, 'corner')
		gl.enableVertexAttribArray(cornerLoc)
		gl.vertexAttribPointer(cornerLoc, 2, gl.FLOAT, false, 0, 0)
		const buffer = gl.createBuffer()!
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
		for (const [name, offset] of [['rect', 0], ['tex', 16]] as const) {
			const loc = gl.getAttribLocation(this.program, name)
			gl.enableVertexAttribArray(loc)
			gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, FLOATS * 4, offset)
			gl.vertexAttribDivisor(loc, 1)
		}
		gl.bindVertexArray(null)
		return { vao, buffer }
	}

	/** Rebuild the instance list from the current page's image shapes. */
	rebuild() {
		this.instances = []
		for (const s of this.editor.getCurrentPageShapesSorted()) {
			if (s.type !== 'image') continue
			const shape = s as TLImageShape
			if (!shape.props.assetId) continue
			this.instances.push({ assetId: shape.props.assetId, x: shape.x, y: shape.y, w: shape.props.w, h: shape.props.h })
		}
		if (this.smallData.length < this.instances.length * FLOATS) this.smallData = new Float32Array(Math.ceil(this.instances.length * 1.5) * FLOATS)
		const active = new Set(this.instances.map(inst => inst.assetId))
		for (const [id, slot] of this.small.slots) {
			if (active.has(id)) continue
			this.small.slots.delete(id)
			this.small.free.push(slot.index)
		}
		this.instances.forEach((inst) => this.small.claim(inst.assetId, 0))
		this.writeSmall()
		this.pump()
	}

	private writeSmall() {
		let i = 0
		for (const inst of this.instances) {
			const slot = this.small.slots.get(inst.assetId)
			if (!slot) continue
			this.writeInstance(this.smallData, i++, inst, this.small.uv(slot.index), slot.loaded)
		}
		this.smallCount = i
		this.smallDirty = true
	}
	private smallCount = 0

	private writeInstance(data: Float32Array, i: number, inst: Instance, [u, v, layer]: [number, number, number], loaded: boolean) {
		const o = i * FLOATS
		data[o] = inst.x; data[o + 1] = inst.y; data[o + 2] = inst.w; data[o + 3] = inst.h
		data[o + 4] = u; data[o + 5] = v; data[o + 6] = layer; data[o + 7] = loaded ? 1 : 0
	}

	/** Make previews in the background; large/medium (on-screen) first, then small. */
	private pump() {
		for (const [atlas, limit] of [
			[this.large, LARGE_CONCURRENCY],
			[this.medium, MEDIUM_CONCURRENCY],
			[this.small, SMALL_CONCURRENCY],
		] as const) {
			while (!this.disposed && atlas.loading < limit && atlas.queue.length) {
				const assetId = atlas.queue.shift()!
				atlas.queued.delete(assetId)
				if (!atlas.slots.has(assetId)) continue
				atlas.loading++
				void this.load(atlas, assetId).finally(() => { atlas.loading--; this.pump() })
			}
		}
	}

	private async load(atlas: Atlas, assetId: TLAssetId) {
		try {
			let blob: Blob | null = null
			const asset = this.editor.getAsset(assetId)
			const mediaHash = (asset?.meta?.boardMediaHash as string | undefined) || getAssetMediaHash(assetId)
			if (mediaHash) {
				blob = await getCachedPreviewBlob(mediaHash, atlas.t.name)
			}
			if (!blob) {
				const scale = atlas === this.large ? 0.85 : atlas === this.medium ? 0.5 : 0.1
				const url = await this.editor.resolveAssetUrl(assetId, { screenScale: scale })
				if (this.disposed) return
				if (!url) throw new Error('Missing image')
				blob = await (await fetch(url)).blob()
			}
			if (this.disposed) return
			const bitmap = await createImageBitmap(blob, { resizeWidth: atlas.t.w, resizeHeight: atlas.t.h, resizeQuality: 'medium' })
			const slot = atlas.slots.get(assetId)
			if (this.disposed || !slot) return bitmap.close()
			atlas.upload(slot.index, bitmap)
			bitmap.close()
			slot.loaded = true
			if (atlas === this.small) this.smallLoadedSinceWrite = true
			this.schedule()
		} catch {
			if (!this.disposed && atlas === this.small && atlas.slots.has(assetId)) this.fallback()
		}
	}
	private smallLoadedSinceWrite = false

	schedule() {
		if (this.raf || this.disposed) return
		this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw() })
	}

	draw() {
		const gl = this.gl
		this.frame++
		const { w, h } = this.editor.getViewportScreenBounds()
		const dpr = window.devicePixelRatio || 1
		const width = Math.round(w * dpr), height = Math.round(h * dpr)
		if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height }
		gl.viewport(0, 0, width, height)
		gl.clearColor(0, 0, 0, 0)
		gl.clear(gl.COLOR_BUFFER_BIT)
		const camera = this.editor.getCamera()
		if (camera.z >= GPU_ZOOM_THRESHOLD || !this.instances.length) return

		// Small previews: refresh "loaded" flags at most once per frame.
		if (this.smallLoadedSinceWrite) { this.smallLoadedSinceWrite = false; this.writeSmall() }

		gl.useProgram(this.program)
		gl.uniform3f(this.u.camera, camera.x, camera.y, camera.z)
		gl.uniform2f(this.u.viewport, w, h)

		gl.bindVertexArray(this.smallPass.vao)
		if (this.smallDirty) {
			gl.bindBuffer(gl.ARRAY_BUFFER, this.smallPass.buffer)
			gl.bufferData(gl.ARRAY_BUFFER, this.smallData.subarray(0, this.smallCount * FLOATS), gl.DYNAMIC_DRAW)
			this.smallDirty = false
		}
		gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.small.texture)
		gl.uniform2f(this.u.cell, SMALL.w / ATLAS, SMALL.h / ATLAS)
		gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.smallCount)

		// Medium previews for what's on screen, drawn on top once loaded.
		if (camera.z < MEDIUM_FROM_ZOOM) return
		const vp = this.editor.getViewportPageBounds()
		let m = 0
		let wanted = false
		for (const inst of this.instances) {
			if (inst.x > vp.maxX || inst.y > vp.maxY || inst.x + inst.w < vp.minX || inst.y + inst.h < vp.minY) continue
			if (m >= this.medium.capacity) break
			const slot = this.medium.claim(inst.assetId, this.frame)
			if (!slot) continue
			if (!slot.loaded) { wanted = true; continue }
			this.writeInstance(this.mediumData, m++, inst, this.medium.uv(slot.index), true)
		}
		if (m > 0) {
			gl.bindVertexArray(this.mediumPass.vao)
			gl.bindBuffer(gl.ARRAY_BUFFER, this.mediumPass.buffer)
			gl.bufferData(gl.ARRAY_BUFFER, this.mediumData.subarray(0, m * FLOATS), gl.STREAM_DRAW)
			gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.medium.texture)
			gl.uniform2f(this.u.cell, MEDIUM.w / ATLAS, MEDIUM.h / ATLAS)
			gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m)
		}

		// Large crisp previews for closer zoom levels (24%–50%).
		if (camera.z >= LARGE_FROM_ZOOM) {
			let l = 0
			for (const inst of this.instances) {
				if (inst.x > vp.maxX || inst.y > vp.maxY || inst.x + inst.w < vp.minX || inst.y + inst.h < vp.minY) continue
				if (l >= this.large.capacity) break
				const slot = this.large.claim(inst.assetId, this.frame)
				if (!slot) continue
				if (!slot.loaded) { wanted = true; continue }
				this.writeInstance(this.largeData, l++, inst, this.large.uv(slot.index), true)
			}
			if (l > 0) {
				gl.bindVertexArray(this.largePass.vao)
				gl.bindBuffer(gl.ARRAY_BUFFER, this.largePass.buffer)
				gl.bufferData(gl.ARRAY_BUFFER, this.largeData.subarray(0, l * FLOATS), gl.STREAM_DRAW)
				gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.large.texture)
				gl.uniform2f(this.u.cell, LARGE.w / ATLAS, LARGE.h / ATLAS)
				gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, l)
			}
		}
		if (wanted) this.pump()
	}

	dispose() {
		this.disposed = true
		cancelAnimationFrame(this.raf)
		this.gl.getExtension('WEBGL_lose_context')?.loseContext()
	}
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string) {
	const program = gl.createProgram()!
	for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
		const shader = gl.createShader(type)!
		gl.shaderSource(shader, src)
		gl.compileShader(shader)
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader error')
		gl.attachShader(program, shader)
	}
	gl.linkProgram(program)
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Link error')
	return program
}

/**
 * While the GPU layer is drawing, report every image shape as culled. The set only changes
 * when shapes change (not when the camera moves), so tldraw stops re-checking every shape
 * on each frame, and its DOM images stay hidden. Returns an uninstall function.
 */
function installGpuCulling(editor: Editor, gpuOn: { get(): boolean }) {
	const original = editor.getCulledShapes
	const imageIds = computed('gpu image ids', () => {
		const ids = new Set<TLShapeId>()
		for (const id of editor.getCurrentPageShapeIds()) if (editor.getShape(id)?.type === 'image') ids.add(id)
		return ids
	})
	const culled = computed('gpu culled shapes', () => (gpuOn.get() ? imageIds.get() : original.call(editor)))
	editor.getCulledShapes = () => culled.get()
	return () => { editor.getCulledShapes = original }
}

/**
 * Render as tldraw's `Background` component. It sits under the shapes, fills the viewport
 * and toggles `data-gpu-images` on the editor container.
 */
export function BoardBackground() {
	const editor = useEditor()
	const page = useValue('preview page', () => editor.getCurrentPageId(), [editor])
	const eligible = useValue('preview compatibility', () => {
		if (editor.getCurrentPageShapeIds().size < 500) return false
		let images = 0
		let foreground = false
		for (const shape of editor.getCurrentPageShapesSorted()) {
			if (!editor.isShapeOfType<TLImageShape>(shape, 'image')) {
				foreground = true
				continue
			}
			// A background pass cannot draw above other shapes or clip to frames.
			const { assetId, crop, flipX, flipY } = shape.props
			if (foreground || shape.parentId !== page || shape.rotation || shape.opacity !== 1 ||
				crop || flipX || flipY || !assetId) return false
			const asset = editor.getAsset(assetId)
			const mime = asset?.type === 'image' ? asset.props.mimeType : ''
			const supportedRaster = mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp'
			if (asset?.type !== 'image' || asset.props.isAnimated || !supportedRaster) return false
			images++
		}
		return images >= 500 && images <= SMALL.perLayer * SMALL.layers
	}, [editor, page])
	return eligible ? <GpuImageLayer key={page} /> : <><div className="tl-background" /><BoardGridPattern /></>
}

export function GpuImageLayer() {
	const editor = useEditor()
	const host = useRef<HTMLDivElement>(null)

	useEffect(() => {
		if (!host.current) return
		const canvas = document.createElement('canvas')
		canvas.className = 'board-gpu-images'
		host.current.append(canvas)
		let failed = false
		const fallback = () => {
			failed = true
			gpuOn.set(false)
			delete container.dataset.gpuImages
			canvas.hidden = true
		}
		let renderer: GpuImageRenderer
		try {
			renderer = new GpuImageRenderer(editor, canvas, fallback)
		} catch (error) {
			canvas.remove()
			console.warn('GPU image layer disabled:', error)
			return
		}
		const container = editor.getContainer()
		const gpuOn = atom('gpu images on', editor.getCamera().z < GPU_ZOOM_THRESHOLD)
		canvas.addEventListener('webglcontextlost', fallback)
		const uninstallCulling = installGpuCulling(editor, gpuOn)
		let rebuildTimer: ReturnType<typeof setTimeout> | undefined
		renderer.rebuild()

		// Image shapes added, moved or resized: rebuild the instance list (debounced).
		const stopListening = editor.store.listen(() => {
			clearTimeout(rebuildTimer)
			rebuildTimer = setTimeout(() => { renderer.rebuild(); renderer.schedule() }, 0)
		}, { scope: 'document', source: 'all' })

		// Camera moves: one draw. Crossing the threshold flips tldraw's culling once.
		let current = gpuOn.__unsafe__getWithoutCapture()
		const stopCamera = react('gpu image layer camera', () => {
			const on = !failed && editor.getCamera().z < GPU_ZOOM_THRESHOLD
			editor.getViewportScreenBounds()
			if (current !== on) { current = on; gpuOn.set(on) }
			if ((container.dataset.gpuImages === 'on') !== on) container.dataset.gpuImages = on ? 'on' : 'off'
			renderer.schedule()
		})

		return () => {
			clearTimeout(rebuildTimer)
			stopListening()
			stopCamera()
			gpuOn.set(false)
			uninstallCulling()
			delete container.dataset.gpuImages
			canvas.removeEventListener('webglcontextlost', fallback)
			canvas.remove()
			renderer.dispose()
		}
	}, [editor])

	return <><div className="tl-background" /><BoardGridPattern /><div ref={host} style={{ display: 'contents' }} /></>
}
