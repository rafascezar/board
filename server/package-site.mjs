import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { extname, join, relative, sep } from 'node:path'

const types = {
	'.html': 'text/html; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.ico': 'image/x-icon',
	'.woff2': 'font/woff2',
	'.woff': 'font/woff',
	'.png': 'image/png',
	'.svg': 'image/svg+xml',
	'.json': 'application/json',
	'.webmanifest': 'application/manifest+json',
	'.wasm': 'application/wasm',
}
const entries = {}
const skipped = []
for (const file of await readdir('dist', { recursive: true, withFileTypes: true })) {
	if (!file.isFile()) continue
	const path = join(file.parentPath, file.name)
	// URL keys always use forward slashes, whatever the build OS uses.
	const key = '/' + relative('dist', path).split(sep).join('/')
	if (key.startsWith('/server/')) continue
	const type = types[extname(path).toLowerCase()]
	if (!type) {
		skipped.push(key)
		continue
	}
	entries[key] = [type, (await readFile(path)).toString('base64')]
}
if (skipped.length) {
	console.error('package-site: no content type for ' + skipped.join(', '))
	process.exit(1)
}
await mkdir('dist/server', { recursive: true })
const worker = await readFile('server/index.mjs', 'utf8')
const merge = await readFile('server/merge-board.mjs', 'utf8')
await writeFile('dist/server/index.js', 'const staticAssets = ' + JSON.stringify(entries) + '\n' + merge + '\n' + worker)
