// Dev-only canvas stress test. Open /stress.html (optionally ?sizes=1000,5000&report=<url>).
// Builds boards of unique generated images on Board's real tldraw canvas, then times
// scripted camera moves with requestAnimationFrame.
import { createRoot } from 'react-dom/client'
import { AssetRecordType, Tldraw, createShapeId, type Editor, type TLAssetId, type TLAssetStore } from 'tldraw'
import 'tldraw/tldraw.css'
import { BoardImageShapeUtil } from './BoardImageShape'
import { GpuImageLayer } from './gpuImageLayer'

const params = new URLSearchParams(location.search)
const SIZES = (params.get('sizes') ?? '1000,5000,10000').split(',').map(Number).filter(Boolean)
const REPORT = params.get('report')
const GPU = params.get('gpu') === '1'
const IMG_W = 320
const IMG_H = 240
const GAP = 24
const COLS = 100
const PHASE_MS = 4000
const WARM_MS = 1200

type Phase = { name: string; fps: number; p95: number; worst: number; jank: number }
type Run = { images: number; generateMs: number; firstFrameMs: number; phases: Phase[]; heapMB?: number; atFit?: Record<string, number> }

const env = {
	gpuLayer: GPU,
	engine: '__TAURI_INTERNALS__' in window ? 'Desktop app (Tauri / WebKit)' : navigator.userAgent.includes('Chrome') ? 'Chrome' : 'Browser',
	userAgent: navigator.userAgent,
	screen: `${innerWidth}x${innerHeight} @${devicePixelRatio}x`,
	cores: navigator.hardwareConcurrency,
}

// Like Board's saved boards: assets carry a stable address and are resolved to in-memory
// image data only when drawn. tldraw rejects blob: URLs as stored sources.
const blobs = new Map<string, string>()
const assetStore: TLAssetStore = {
	upload: async () => { throw new Error('Uploads are disabled in the stress test') },
	resolve: (asset) => (asset.props.src ? blobs.get(asset.props.src) ?? asset.props.src : null),
}

const overlay = document.getElementById('stress-overlay')!
const log = (text: string) => { overlay.textContent = text }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r))

function send(payload: unknown) {
	if (!REPORT) return
	// text/plain keeps this a simple request (no CORS preflight).
	fetch(REPORT, { method: 'POST', body: JSON.stringify(payload), headers: { 'Content-Type': 'text/plain' } }).catch(() => {})
}

async function makeImage(i: number): Promise<{ url: string; size: number }> {
	const canvas = new OffscreenCanvas(IMG_W, IMG_H)
	const ctx = canvas.getContext('2d')!
	const hue = (i * 47) % 360
	const g = ctx.createLinearGradient(0, 0, IMG_W, IMG_H)
	g.addColorStop(0, `hsl(${hue} 70% 55%)`)
	g.addColorStop(1, `hsl(${(hue + 80) % 360} 60% 35%)`)
	ctx.fillStyle = g
	ctx.fillRect(0, 0, IMG_W, IMG_H)
	// Noise-ish detail so JPEGs are realistic in size and decode cost.
	for (let k = 0; k < 40; k++) {
		ctx.fillStyle = `hsla(${(hue + k * 13) % 360} 80% ${30 + (k * 7) % 50}% / .5)`
		const s = 10 + ((i * 31 + k * 17) % 60)
		ctx.fillRect((i * 13 + k * 37) % IMG_W, (i * 7 + k * 29) % IMG_H, s, s)
	}
	ctx.fillStyle = '#fff'
	ctx.font = 'bold 40px system-ui'
	ctx.fillText(`#${i + 1}`, 16, 56)
	const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
	return { url: URL.createObjectURL(blob), size: blob.size }
}

async function measure(name: string, step: (t: number) => void): Promise<Phase> {
	const warmEnd = performance.now() + WARM_MS
	while (performance.now() < warmEnd) step(0), await nextFrame()
	const deltas: number[] = []
	const start = performance.now()
	let last = await nextFrame()
	while (last - start < PHASE_MS) {
		step((last - start) / PHASE_MS)
		const now = await nextFrame()
		deltas.push(now - last)
		last = now
	}
	const sorted = [...deltas].sort((a, b) => a - b)
	const total = deltas.reduce((a, b) => a + b, 0)
	return {
		name,
		fps: Math.round((deltas.length / total) * 1000 * 10) / 10,
		p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10,
		worst: Math.round(sorted[sorted.length - 1]),
		jank: Math.round((deltas.filter((d) => d > 33.4).length / deltas.length) * 1000) / 10,
	}
}

async function runSize(editor: Editor, n: number): Promise<Run> {
	log(`Generating ${n} images…`)
	const t0 = performance.now()
	const made: { url: string; size: number }[] = []
	for (let i = 0; i < n; i += 100) {
		made.push(...await Promise.all(Array.from({ length: Math.min(100, n - i) }, (_, k) => makeImage(i + k))))
		log(`Generating ${n} images… ${made.length}`)
	}
	const urls = made.map((m) => m.url)
	const generateMs = Math.round(performance.now() - t0)

	log(`Placing ${n} images…`)
	const assetIds: TLAssetId[] = urls.map(() => AssetRecordType.createId())
	const t1 = performance.now()
	editor.run(() => {
		editor.createAssets(urls.map((blob, i) => {
			const src = `https://stress.board.local/${n}/${i}.jpg`
			blobs.set(src, blob)
			return {
				id: assetIds[i], typeName: 'asset', type: 'image', meta: {},
				props: { name: `stress-${i}.jpg`, src, w: IMG_W, h: IMG_H, mimeType: 'image/jpeg', isAnimated: false, fileSize: made[i].size },
			} as const
		}))
		editor.createShapes(urls.map((_, i) => ({
			id: createShapeId(), type: 'image',
			x: (i % COLS) * (IMG_W + GAP), y: Math.floor(i / COLS) * (IMG_H + GAP),
			props: { assetId: assetIds[i], w: IMG_W, h: IMG_H },
		})))
	}, { history: 'ignore' })
	await nextFrame(); await nextFrame()
	const firstFrameMs = Math.round(performance.now() - t1)

	// The grid is known, so derive its bounds rather than asking the editor.
	const cols = Math.min(n, COLS), rows = Math.ceil(n / COLS)
	const bw = cols * (IMG_W + GAP) - GAP, bh = rows * (IMG_H + GAP) - GAP
	const bounds = { minX: 0, minY: 0, w: bw, h: bh, midX: bw / 2, midY: bh / 2 }
	const vp = editor.getViewportScreenBounds()
	const phases: Phase[] = []

	// 1. Whole board in view (worst case: every image on screen).
	editor.zoomToFit({ animation: { duration: 0 } })
	const fit = editor.getCamera()
	log(`${n}: whole board in view`)
	await sleep(2500)
	const imgs = [...document.querySelectorAll<HTMLImageElement>('.tl-shape img')]
	const atFit = {
		zoomPercent: Math.round(fit.z * 1000) / 10,
		shapesInDom: document.querySelectorAll('.tl-shape').length,
		shapesShown: [...document.querySelectorAll<HTMLElement>('.tl-shape')].filter((el) => el.style.display !== 'none').length,
		imgElements: imgs.length,
		imgsDecoded: imgs.filter((im) => im.complete && im.naturalWidth > 0).length,
	}
	phases.push(await measure('Whole board in view, slow drift', (t) => editor.setCamera({ ...fit, x: fit.x + Math.sin(t * Math.PI * 2) * 40 })))

	// 2. Pan at 100% across the middle of the board.
	const cy = -(bounds.midY) + vp.h / 2
	log(`${n}: pan at 100%`)
	phases.push(await measure('Pan at 100%', (t) => editor.setCamera({ x: -bounds.minX - t * Math.min(bounds.w, 6000), y: cy, z: 1 })))

	// 3. Pan at 20% (hundreds of images visible).
	log(`${n}: pan at 20%`)
	phases.push(await measure('Pan at 20%', (t) => {
		const z = 0.2
		editor.setCamera({ x: -bounds.minX - t * Math.min(bounds.w, 20000), y: -bounds.midY + vp.h / 2 / z, z })
	}))

	// 4. Zoom from 100% out to fit and back, around the board centre.
	log(`${n}: zoom in and out`)
	const zMin = fit.z
	phases.push(await measure('Zoom 100% → fit → 100%', (t) => {
		const z = Math.exp(Math.log(1) + (Math.log(zMin) - Math.log(1)) * (1 - Math.abs(1 - 2 * t)))
		editor.setCamera({ x: -bounds.midX + vp.w / 2 / z, y: -bounds.midY + vp.h / 2 / z, z })
	}))

	const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
	const run: Run = { images: n, generateMs, firstFrameMs, phases, atFit, heapMB: heap ? Math.round(heap.usedJSHeapSize / 1048576) : undefined }

	// Clean up before the next size.
	editor.run(() => {
		editor.deleteShapes([...editor.getCurrentPageShapeIds()])
		editor.deleteAssets(assetIds)
	}, { history: 'ignore' })
	urls.forEach((u) => URL.revokeObjectURL(u))
	blobs.clear()
	await sleep(1500)
	return run
}

async function start(editor: Editor) {
	await sleep(1000)
	const runs: Run[] = []
	for (const n of SIZES) {
		runs.push(await runSize(editor, n))
		send({ env, runs, done: false })
	}
	const summary = runs.map((r) => `${r.images} images · ` + r.phases.map((p) => `${p.name}: ${p.fps}fps`).join(' · ')).join('\n')
	log(`Done${GPU ? ' (GPU layer)' : ''}\n${summary}`)
	;(window as unknown as { __stress: unknown }).__stress = { env, runs }
	send({ env, runs, done: true })
}

createRoot(document.getElementById('root')!).render(
	<div style={{ position: 'fixed', inset: 0 }}>
		<Tldraw shapeUtils={[BoardImageShapeUtil]} assets={assetStore} options={{ maxShapesPerPage: 50000 }} components={GPU ? { Background: GpuImageLayer } : undefined} hideUi onMount={(editor) => { start(editor).catch((e: unknown) => { const msg = e instanceof Error ? e.message + '\n' + (e.stack ?? '').split('\n').slice(0, 4).join('\n') : String(e); log('Error: ' + msg); send({ env, error: msg }) }) }} />
	</div>,
)
