// Pure-JavaScript GIF decoder for engines without WebCodecs ImageDecoder
// (Safari/WebKit, which the Mac desktop app uses). Produces fully composited frames,
// honouring transparency, interlacing and disposal, so frame stepping and scrubbing match Chrome.

export type JsGifFrame = { image: ImageData; durationMs: number }

export function decodeGifFrames(buffer: ArrayBuffer, maxFrames = 240): JsGifFrame[] | null {
	const bytes = new Uint8Array(buffer)
	if (bytes.length < 13 || String.fromCharCode(...bytes.subarray(0, 3)) !== 'GIF') return null
	let p = 6
	const u16 = () => { const v = bytes[p] | (bytes[p + 1] << 8); p += 2; return v }
	const width = u16()
	const height = u16()
	if (!width || !height || width * height > 40_000_000) return null
	const lsdFlags = bytes[p++]
	p += 2 // background colour index, pixel aspect ratio
	const readTable = (flags: number) => {
		const size = 3 * (1 << ((flags & 7) + 1))
		const table = bytes.subarray(p, p + size)
		p += size
		return table
	}
	const globalTable = lsdFlags & 0x80 ? readTable(lsdFlags) : null

	const canvas = new Uint8ClampedArray(width * height * 4)
	const frames: JsGifFrame[] = []
	let delay = 0
	let disposal = 0
	let transparent = -1

	const skipSubBlocks = () => { while (p < bytes.length) { const n = bytes[p++]; if (!n) break; p += n } }

	while (p < bytes.length && frames.length < maxFrames) {
		const block = bytes[p++]
		if (block === 0x3b) break
		if (block === 0x21) {
			const label = bytes[p++]
			if (label === 0xf9 && bytes[p] >= 4) {
				const flags = bytes[p + 1]
				disposal = (flags >> 2) & 7
				delay = bytes[p + 2] | (bytes[p + 3] << 8)
				transparent = flags & 1 ? bytes[p + 4] : -1
				p += bytes[p] + 1
				skipSubBlocks()
			} else {
				skipSubBlocks()
			}
			continue
		}
		if (block !== 0x2c) break // unknown block: stop with what we have

		const left = u16()
		const top = u16()
		const fw = u16()
		const fh = u16()
		const flags = bytes[p++]
		const table = flags & 0x80 ? readTable(flags) : globalTable
		const interlaced = Boolean(flags & 0x40)
		const minCodeSize = bytes[p++]
		// Gather the image's data sub-blocks.
		let total = 0
		const start = p
		while (p < bytes.length) { const n = bytes[p++]; if (!n) break; total += n; p += n }
		const data = new Uint8Array(total)
		for (let q = start, o = 0; q < p;) { const n = bytes[q++]; if (!n) break; data.set(bytes.subarray(q, q + n), o); o += n; q += n }
		if (!table || !fw || !fh) continue

		const indices = lzwDecode(minCodeSize, data, fw * fh)
		const previous = disposal === 3 ? canvas.slice() : null
		const rowOrder = interlaced ? interlaceRows(fh) : null
		for (let row = 0; row < fh; row++) {
			const y = top + (rowOrder ? rowOrder[row] : row)
			if (y >= height) continue
			for (let col = 0; col < fw; col++) {
				const x = left + col
				if (x >= width) continue
				const index = indices[row * fw + col]
				if (index === transparent) continue
				const o = (y * width + x) * 4
				const c = index * 3
				canvas[o] = table[c]
				canvas[o + 1] = table[c + 1]
				canvas[o + 2] = table[c + 2]
				canvas[o + 3] = 255
			}
		}
		frames.push({ image: new ImageData(canvas.slice(), width, height), durationMs: delay <= 1 ? 100 : delay * 10 })

		if (disposal === 2) {
			for (let y = top; y < Math.min(height, top + fh); y++) {
				canvas.fill(0, (y * width + left) * 4, (y * width + Math.min(width, left + fw)) * 4)
			}
		} else if (disposal === 3 && previous) {
			canvas.set(previous)
		}
		delay = 0
		disposal = 0
		transparent = -1
	}
	return frames.length ? frames : null
}

function interlaceRows(height: number): number[] {
	const rows: number[] = []
	for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) {
		for (let y = start; y < height; y += step) rows.push(y)
	}
	return rows
}

function lzwDecode(minCodeSize: number, data: Uint8Array, pixelCount: number): Uint8Array {
	const out = new Uint8Array(pixelCount)
	const clear = 1 << minCodeSize
	const eoi = clear + 1
	const prefix = new Int16Array(4096)
	const suffix = new Uint8Array(4096)
	const stack = new Uint8Array(4097)
	for (let i = 0; i < clear; i++) { prefix[i] = -1; suffix[i] = i }
	let codeSize = minCodeSize + 1
	let next = eoi + 1
	let old = -1
	let first = 0
	let bits = 0
	let datum = 0
	let pos = 0
	let op = 0
	while (op < pixelCount) {
		while (bits < codeSize) {
			if (pos >= data.length) return out
			datum |= data[pos++] << bits
			bits += 8
		}
		let code = datum & ((1 << codeSize) - 1)
		datum >>>= codeSize
		bits -= codeSize
		if (code === clear) { codeSize = minCodeSize + 1; next = eoi + 1; old = -1; continue }
		if (code === eoi) break
		if (old === -1) {
			if (code >= clear) continue // malformed: no literal after clear
			out[op++] = suffix[code]
			old = code
			first = code
			continue
		}
		const incoming = code
		let sp = 0
		if (code >= next) { stack[sp++] = first; code = old }
		while (code > eoi) { stack[sp++] = suffix[code]; code = prefix[code] }
		first = suffix[code]
		stack[sp++] = first
		if (next < 4096) {
			prefix[next] = old
			suffix[next] = first
			next++
			if (next === 1 << codeSize && codeSize < 12) codeSize++
		}
		old = incoming
		while (sp > 0 && op < pixelCount) out[op++] = stack[--sp]
	}
	return out
}
