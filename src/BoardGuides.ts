import { DefaultFontStyle, resolveThemes, SnapIndicatorOverlayUtil, type TLSnapIndicatorOverlay } from 'tldraw'
import dmSans from '@fontsource-variable/dm-sans/files/dm-sans-latin-standard-normal.woff2?url'

const theme = resolveThemes().default
const pink = '#e92784'
const studyStyle = import.meta.env.DEV && document.documentElement.dataset.boardStudy
	? getComputedStyle(document.documentElement)
	: null
const studyLightStroke = studyStyle?.getPropertyValue('--study-selection').trim() || '#343430'
const studyDarkStroke = studyStyle?.getPropertyValue('--study-dark-selection').trim() || '#eeeeea'

// Canvas text uses the interface typeface (DM Sans) instead of tldraw's handwriting font.
// Existing shapes keep the font they were made with; new text, notes and labels default to sans.
DefaultFontStyle.setDefaultValue('sans')

export const boardThemes = {
	default: {
		...theme,
		fonts: {
			...theme.fonts,
			sans: {
				fontFamily: "'DM Sans Variable', 'Helvetica Neue', Helvetica, Arial, sans-serif",
				faces: [{ family: 'DM Sans Variable', src: { url: dmSans, format: 'woff2' }, weight: '100 1000' }],
			},
		},
		colors: {
			...theme.colors,
			// Explo_04: selection is ink, never tldraw blue. Outline and handle rings are ink, handles
			// are surface-filled squares, the marquee is a faint ink wash with an ink hairline.
			light: {
				...theme.colors.light,
				snap: pink,
				selectionStroke: '#111111',
				selectionFill: '#ffffff',
				selectedContrast: '#ffffff',
				brushFill: 'rgb(17 17 17 / 4%)',
				brushStroke: 'rgb(17 17 17 / 45%)',
				...(studyStyle && { selectionStroke: studyLightStroke, selectionFill: 'rgb(29 29 26 / 12%)' }),
			},
			dark: {
				...theme.colors.dark,
				snap: '#ff70b5',
				selectionStroke: '#f3f3f1',
				selectionFill: '#1a1a1c',
				selectedContrast: '#1a1a1c',
				brushFill: 'rgb(255 255 255 / 5%)',
				brushStroke: 'rgb(255 255 255 / 45%)',
				...(studyStyle && { selectionStroke: studyDarkStroke, selectionFill: 'rgb(248 248 241 / 12%)' }),
			},
		},
	},
}

class BoardGuides extends SnapIndicatorOverlayUtil {
	override render(ctx: CanvasRenderingContext2D, overlays: TLSnapIndicatorOverlay[]) {
		super.render(ctx, overlays)
		const zoom = this.editor.getZoomLevel()
		const placed: { x: number; y: number; width: number }[] = []
		ctx.save()
		ctx.scale(1 / zoom, 1 / zoom)
		ctx.font = '600 11px system-ui'
		ctx.textAlign = 'center'
		ctx.textBaseline = 'middle'
		for (const { props: { line } } of overlays) {
			if (line.type !== 'gaps') continue
			const horizontal = line.direction === 'horizontal'
			const axis = horizontal ? 'x' : 'y'
			const cross = horizontal ? 'y' : 'x'
			const edges = line.gaps.flatMap(gap => [gap.startEdge, gap.endEdge])
			const low = Math.max(...edges.map(edge => edge[0][cross]))
			const high = Math.min(...edges.map(edge => edge[1][cross]))
			const center = (low + high) * zoom / 2
			for (const { startEdge, endEdge } of line.gaps) {
				const from = startEdge[0][axis]
				const to = endEdge[0][axis]
				const distance = Math.round(Math.abs(to - from) * 10) / 10
				if (!distance) continue
				const label = distance + ' px'
				const width = Math.ceil(ctx.measureText(label).width) + 12
				const middle = (from + to) * zoom / 2
				const x = horizontal ? middle : center + width / 2 + 8
				const y = horizontal ? center - 17 : middle
				if (placed.some(p => Math.abs(p.x - x) < (p.width + width) / 2 + 3 && Math.abs(p.y - y) < 22)) continue
				placed.push({ x, y, width })
				ctx.beginPath()
				ctx.roundRect(x - width / 2, y - 9, width, 18, 5)
				ctx.fillStyle = '#bd125f'
				ctx.fill()
				ctx.fillStyle = '#fff'
				ctx.fillText(label, x, y)
			}
		}
		ctx.restore()
	}
}

export const boardOverlays = [BoardGuides]
