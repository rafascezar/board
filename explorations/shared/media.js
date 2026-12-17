// Design explorations: fill mock screens with the real board media and a small icon set.
//   [data-img="N"]        background image: the Nth large preview from this browser's Board cache
//   [data-img-tier="md"]  use the 384px tier instead (thumbnails)
//   [data-swatches="N"]   fill child elements with the dominant colours of image N
//   [data-i="name"]       inline icon
// Previews are read from IndexedDB `board.previews.v1` (same origin as the app), so nothing
// leaves the machine. Without a cache the CSS gradient fallbacks show instead.

const ICONS = {
	search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	'arrow-left': '<path d="M19 12H5M12 19l-7-7 7-7"/>',
	'arrow-right': '<path d="M5 12h14M12 5l7 7-7 7"/>',
	'chevron-down': '<path d="m6 9 6 6 6-6"/>',
	'chevron-right': '<path d="m9 6 6 6-6 6"/>',
	'chevron-left': '<path d="m15 6-6 6 6 6"/>',
	layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
	moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
	sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
	grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
	share: '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/>',
	cursor: '<path d="m4 4 7 17 2.5-7.5L21 11z"/>',
	hand: '<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-3a2 2 0 0 0-4 0"/>',
	pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
	note: '<path d="M15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9z"/><path d="M15 3v6h6"/>',
	type: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
	square: '<rect x="3" y="3" width="18" height="18" rx="2"/>',
	arrow: '<path d="M7 17 17 7M7 7h10v10"/>',
	frame: '<path d="M22 6H2M22 18H2M6 2v20M18 2v20"/>',
	eraser: '<path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4l9.6-9.6a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L13 21"/><path d="M22 21H7M5 11l9 9"/>',
	image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
	folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
	link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
	undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
	redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
	play: '<path d="m7 4 12 8-12 8z"/>',
	pause: '<path d="M8 4v16M16 4v16"/>',
	map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>',
	minus: '<path d="M5 12h14"/>',
	maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
	more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
	download: '<path d="M12 15V3M7 10l5 5 5-5M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>',
	history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
	sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 3v4M17 5h4M5 17v4M3 19h4"/>',
	tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1"/>',
	palette: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2a10 10 0 0 0 0 20 2 2 0 0 0 2-2v-.5a2 2 0 0 1 2-2h1.5A4.5 4.5 0 0 0 22 13 10 10 0 0 0 12 2z"/>',
	wand: '<path d="m15 4-1 2M20 9l-2 1M3 21l12-12M17 3l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/>',
	command: '<path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3"/>',
	clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
	eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
	message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
	users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
	sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
	home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
	inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
	star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
	filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>',
	x: '<path d="M18 6 6 18M6 6l12 12"/>',
	check: '<path d="M20 6 9 17l-5-5"/>',
	lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
	copy: '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
	trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
	crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2"/>',
	focus: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/>',
	cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9z"/>',
	zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
	film: '<rect x="2" y="3" width="20" height="18" rx="2"/><path d="M7 3v18M17 3v18M2 8h5M2 16h5M17 8h5M17 16h5"/>',
	list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
	columns: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/>',
	send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
	pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
	book: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
	globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
	heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
	mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10a7 7 0 0 1-14 0M12 17v5"/>',
	scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10"/>',
	shuffle: '<path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.8-1.1 2-1.7 3.3-1.7H22"/><path d="m18 2 4 4-4 4"/><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8"/><path d="m18 14 4 4-4 4"/>',
	diff: '<circle cx="6" cy="6" r="3"/><circle cx="18" cy="18" r="3"/><path d="M6 9v12M18 3v12M13 6h3a2 2 0 0 1 2 2M11 18H8a2 2 0 0 1-2-2"/>',
	compass: '<circle cx="12" cy="12" r="10"/><path d="m16.2 7.8-2.1 6.3-6.3 2.1 2.1-6.3z"/>',
	quote: '<path d="M3 21c3 0 7-1 7-8V5c0-1.2-.8-2-2-2H4c-1.2 0-2 .8-2 2v6c0 1.2.8 2 2 2h3c0 3-1.5 5-4 5zM15 21c3 0 7-1 7-8V5c0-1.2-.8-2-2-2h-4c-1.2 0-2 .8-2 2v6c0 1.2.8 2 2 2h3c0 3-1.5 5-4 5z"/>',
}

function fillIcons(root = document) {
	for (const el of root.querySelectorAll('[data-i]')) {
		const paths = ICONS[el.dataset.i]
		if (!paths || el.querySelector('svg')) continue
		el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${el.dataset.sw || 1.75}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
	}
}

function openDb(name) {
	return new Promise((resolve) => {
		if (typeof indexedDB === 'undefined') return resolve(null)
		const req = indexedDB.open(name)
		req.onsuccess = () => resolve(req.result)
		req.onerror = () => resolve(null)
		req.onupgradeneeded = () => { req.transaction?.abort(); resolve(null) }
	})
}

function getAll(db, store, method, query) {
	return new Promise((resolve) => {
		try {
			const req = db.transaction(store).objectStore(store)[method](query)
			req.onsuccess = () => resolve(req.result)
			req.onerror = () => resolve(null)
		} catch { resolve(null) }
	})
}

const urlCache = new Map()
async function previewUrl(db, hash, tier) {
	const key = `${hash}:${tier}`
	if (!urlCache.has(key)) {
		urlCache.set(key, getAll(db, 'tiers', 'get', key).then((blob) => (blob instanceof Blob ? URL.createObjectURL(blob) : null)))
	}
	return urlCache.get(key)
}

/** Up to five dominant colours from an image, by coarse colour buckets. */
async function dominantColors(url, count) {
	const img = new Image()
	img.src = url
	await img.decode()
	const size = 40
	const canvas = document.createElement('canvas')
	canvas.width = canvas.height = size
	const ctx = canvas.getContext('2d', { willReadFrequently: true })
	ctx.drawImage(img, 0, 0, size, size)
	const data = ctx.getImageData(0, 0, size, size).data
	const buckets = new Map()
	for (let i = 0; i < data.length; i += 4) {
		const key = (data[i] >> 5) << 6 | (data[i + 1] >> 5) << 3 | (data[i + 2] >> 5)
		const b = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
		b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2]
		buckets.set(key, b)
	}
	const sorted = [...buckets.values()].sort((a, b) => b.n - a.n)
	const picked = []
	// Prefer clearly different colours; relax for near-monochrome images.
	for (const minDistance of [48, 24, 8]) {
		for (const b of sorted) {
			if (picked.length >= count) break
			const c = [b.r / b.n, b.g / b.n, b.b / b.n]
			if (picked.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > minDistance)) picked.push(c)
		}
	}
	// Still short: add lighter tints of the main colour.
	for (let i = 1; picked.length < count && picked.length; i++) {
		const [r, g, b] = picked[0]
		const t = Math.min(0.85, 0.3 * i)
		picked.push([r + (255 - r) * t, g + (255 - g) * t, b + (255 - b) * t])
	}
	return picked.map(([r, g, b]) => `rgb(${r | 0} ${g | 0} ${b | 0})`)
}

async function fillMedia() {
	const db = await openDb('board.previews.v1')
	if (!db) return
	const keys = (await getAll(db, 'tiers', 'getAllKeys')) ?? []
	const hashes = [...new Set(keys.filter((k) => String(k).endsWith(':lg')).map((k) => String(k).slice(0, -3)))].sort()
	if (!hashes.length) return
	document.documentElement.dataset.media = 'live'
	const jobs = [...document.querySelectorAll('[data-img]')].map(async (el) => {
		const hash = hashes[Number(el.dataset.img) % hashes.length]
		const url = await previewUrl(db, hash, el.dataset.imgTier || 'lg')
		if (!url) return
		el.style.backgroundImage = `url("${url}")`
		el.classList.add('has-img')
	})
	const swatchJobs = [...document.querySelectorAll('[data-swatches]')].map(async (el) => {
		const hash = hashes[Number(el.dataset.swatches) % hashes.length]
		const url = await previewUrl(db, hash, 'md')
		if (!url) return
		const slots = [...el.children]
		const colors = await dominantColors(url, slots.length).catch(() => [])
		slots.forEach((slot, i) => {
			if (!colors[i]) return
			slot.style.setProperty('--swatch', colors[i])
			const label = slot.querySelector('[data-hex]')
			if (label) {
				const [r, g, b] = colors[i].match(/\d+/g).map(Number)
				label.textContent = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()
			}
		})
	})
	await Promise.all([...jobs, ...swatchJobs])
}

fillIcons()
fillMedia()
