// Runs preview generation off the main thread. Canvas work on the page is effectively serial, so a
// few of these workers in parallel is what lets big imports keep up with real camera photos.
import { buildPreviewTiers } from './previewTiers'

self.onmessage = async (event: MessageEvent<{ id: number; file: Blob }>) => {
	const { id, file } = event.data
	try {
		self.postMessage({ id, result: await buildPreviewTiers(file) })
	} catch (error) {
		self.postMessage({ id, error: String(error) })
	}
}
