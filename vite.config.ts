import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// tldraw 5.6 generates hatch-fill pattern tiles for zoom levels up to (max zoom ÷ min zoom), but only uses
// tiles up to the effective camera zoom. With Board's 0.5%–800% range that ratio is 1,600, so every page
// load allocated and PNG-encoded 16,384px (and attempted 32,768px) tiles: ~14 s of blocked main thread and
// gigabytes of canvas memory before a board opened. Capping the ratio at 64 keeps tiles at or under
// 1,024px on Retina while still covering scaled shapes up to 64× effective zoom.
// Remove when tldraw sizes pattern levels from the maximum camera zoom.
const TLDRAW_PATTERN_FILE = /tldraw[\\/]dist-esm[\\/]lib[\\/]shapes[\\/]shared[\\/]defaultStyleDefs\.mjs$/
const TLDRAW_PATTERN_RATIO = 'return last(steps) / steps[0];'
function capTldrawPatternZoom(): Plugin {
	return {
		name: 'board-cap-tldraw-pattern-zoom',
		transform(code, id) {
			if (!TLDRAW_PATTERN_FILE.test(id)) return null
			if (!code.includes(TLDRAW_PATTERN_RATIO)) {
				console.warn('[board] tldraw pattern zoom code changed; re-check the cap in vite.config.ts')
				return null
			}
			return { code: code.replace(TLDRAW_PATTERN_RATIO, 'return Math.min(last(steps) / steps[0], 64);'), map: null }
		},
	}
}

// https://vitejs.dev/config/
// STRESS=1 adds the dev-only canvas stress page (stress.html) to a production build.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env
const ENABLE_CLOUDFLARE = Boolean(env?.CF_WORKER)

export default defineConfig({
	plugins: ENABLE_CLOUDFLARE ? [react(), capTldrawPatternZoom(), cloudflare()] : [react(), capTldrawPatternZoom()],
	// The dev server pre-bundles tldraw, so the same rewrite has to run there too.
	optimizeDeps: { rolldownOptions: { plugins: [capTldrawPatternZoom()] } },
	server: {
		watch: {
			ignored: ['**/src-tauri/**'],
		},
	},
	build: env?.STRESS ? { rollupOptions: { input: { main: 'index.html', stress: 'stress.html' } } } : undefined,
})
