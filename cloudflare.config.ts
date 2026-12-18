import { bindings, defineConfig, exports } from 'cf/config'
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' }

export default defineConfig({
	worker: {
		name: 'board',
		entrypoint,
		compatibilityDate: '2026-12-18',
		workersDev: true,
		observability: {
			enabled: true,
			logs: {
				enabled: true,
				headSamplingRate: 1,
				persist: true,
			},
			traces: {
				enabled: true,
				headSamplingRate: 1,
				persist: true,
			},
		},
		assets: {
			runWorkerFirst: ['/api/*'],
			notFoundHandling: 'single-page-application',
		},
		exports: {
			WorkspaceDO: exports.durableObject({ storage: 'sqlite' }),
		},
		env: {
			BUCKET: bindings.r2({ name: 'board-workspace' }),
			ASSETS: bindings.assets(),
			BOARD_SYNC_ENCRYPTION_KEY: bindings.secret(),
			BOARD_BOOTSTRAP_SECRET: bindings.secret(),
		},
	},
})
