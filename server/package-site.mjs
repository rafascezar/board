import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { extname } from 'node:path'

const types = {
	'.html': 'text/html; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.ico': 'image/x-icon',
	'.woff2': 'font/woff2',
	'.woff': 'font/woff',
}
const entries = {}
for (const file of await readdir('dist', { recursive: true, withFileTypes: true })) {
	if (!file.isFile()) continue
	const path = file.parentPath + '/' + file.name
	const type = types[extname(path)]
	if (type) entries[path.slice(4)] = [type, (await readFile(path)).toString('base64')]
}
await mkdir('dist/server', { recursive: true })
const worker = await readFile('server/index.mjs', 'utf8')
const merge = await readFile('server/merge-board.mjs', 'utf8')
await writeFile('dist/server/index.js', 'const staticAssets = ' + JSON.stringify(entries) + '\n' + merge + '\n' + worker)
