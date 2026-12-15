import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vitejs.dev/config/
// STRESS=1 adds the dev-only canvas stress page (stress.html) to a production build.
export default defineConfig({
	plugins: [react()],
	server: {
		watch: {
			ignored: ['**/src-tauri/**'],
		},
	},
	build: (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.STRESS ? { rollupOptions: { input: { main: 'index.html', stress: 'stress.html' } } } : undefined,
})
