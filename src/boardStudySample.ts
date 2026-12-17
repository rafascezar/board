import { AssetRecordType, createShapeId, type Editor } from 'tldraw'

const references = [
	{ name: 'Brushed aluminium', x: 0, y: 0, w: 310, h: 440, dark: '#24292a', light: '#c9d0cf', type: 'ribbons' },
	{ name: 'Amber lens', x: 326, y: 0, w: 268, h: 248, dark: '#2c1b13', light: '#e6a755', type: 'lens' },
	{ name: 'Glass edge', x: 610, y: 0, w: 310, h: 248, dark: '#162222', light: '#a3c3b5', type: 'ribbons' },
	{ name: 'Red lacquer', x: 326, y: 264, w: 268, h: 336, dark: '#211214', light: '#d25341', type: 'lens' },
	{ name: 'Satin finish', x: 610, y: 264, w: 310, h: 336, dark: '#212332', light: '#a4aabd', type: 'ribbons' },
	{ name: 'Ceramic detail', x: 0, y: 456, w: 310, h: 144, dark: '#54483d', light: '#dfccb2', type: 'lens' },
] as const

// The fallback gives a clean browser the same editable reference sheet on every study.
function renderReference(reference: typeof references[number], index: number) {
	const canvas = document.createElement('canvas')
	canvas.width = reference.w * 2
	canvas.height = reference.h * 2
	const ctx = canvas.getContext('2d')!
	const { width: w, height: h } = canvas
	const ambient = ctx.createLinearGradient(0, 0, w, h)
	ambient.addColorStop(0, reference.dark)
	ambient.addColorStop(0.56, reference.light)
	ambient.addColorStop(1, reference.dark)
	ctx.fillStyle = ambient
	ctx.fillRect(0, 0, w, h)

	if (reference.type === 'ribbons') {
		ctx.save()
		ctx.translate(w * .48, h * .53)
		ctx.rotate(-.62 + index * .17)
		for (let band = -4; band <= 4; band++) {
			const y = band * h * .18
			const finish = ctx.createLinearGradient(0, y - h * .06, 0, y + h * .15)
			finish.addColorStop(0, reference.dark)
			finish.addColorStop(.4, reference.light)
			finish.addColorStop(.56, reference.light)
			finish.addColorStop(1, reference.dark)
			ctx.fillStyle = finish
			ctx.beginPath()
			ctx.moveTo(-w, y + h * .14)
			ctx.bezierCurveTo(-w * .52, y - h * .55, w * .28, y + h * .45, w, y - h * .17)
			ctx.lineTo(w, y - h * .03)
			ctx.bezierCurveTo(w * .28, y + h * .63, -w * .52, y - h * .4, -w, y + h * .29)
			ctx.fill()
		}
		ctx.restore()
	} else {
		const radius = Math.min(w, h) * .31
		const x = w * .52
		const y = h * .46
		ctx.fillStyle = reference.dark
		ctx.filter = 'blur(16px)'
		ctx.beginPath()
		ctx.ellipse(x + radius * .2, y + radius * 1.08, radius * 1.02, radius * .28, -.12, 0, Math.PI * 2)
		ctx.fill()
		ctx.filter = 'none'
		const finish = ctx.createRadialGradient(x - radius * .31, y - radius * .38, 0, x, y, radius * 1.06)
		finish.addColorStop(0, '#fff6e9')
		finish.addColorStop(.23, reference.light)
		finish.addColorStop(.78, reference.dark)
		finish.addColorStop(1, reference.light)
		ctx.fillStyle = finish
		ctx.beginPath()
		ctx.arc(x, y, radius, 0, Math.PI * 2)
		ctx.fill()
	}

	// A fine, deterministic grain keeps the drawn materials from reading as flat gradients.
	const pixels = ctx.getImageData(0, 0, w, h)
	let seed = index + 1
	for (let i = 0; i < pixels.data.length; i += 4) {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
		const grain = (seed >>> 28) - 7
		for (let channel = 0; channel < 3; channel++) pixels.data[i + channel] += grain
	}
	ctx.putImageData(pixels, 0, 0)
	return canvas.toDataURL('image/jpeg', .9)
}

export function seedStudyCanvas(editor: Editor) {
	if (editor.getCurrentPageShapes().length) return
	editor.run(() => {
		const frameId = createShapeId()
		editor.createShape({ id: frameId, type: 'frame', x: 0, y: 0, props: {
			name: 'Material studies', w: 984, h: 664,
		} })
		for (const [index, reference] of references.entries()) {
			const id = AssetRecordType.createId()
			editor.createAssets([{
				id, typeName: 'asset', type: 'image', meta: {},
				props: { name: reference.name, src: renderReference(reference, index), w: reference.w * 2,
					h: reference.h * 2, mimeType: 'image/jpeg', isAnimated: false },
			}])
			editor.createShape({ id: createShapeId(), parentId: frameId, type: 'image',
				x: reference.x + 32, y: reference.y + 32, props: { assetId: id, w: reference.w, h: reference.h },
			})
		}
	}, { history: 'ignore' })
}
