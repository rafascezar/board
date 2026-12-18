export interface ParsedTldrawLicenseInfo {
	hosts: string[]
	expiryDate: Date | null
	isEvaluation: boolean
	isDomainValid: boolean
	isExpired: boolean
	issue: string | null
	shortIssue: string | null
}

const FLAG_EVALUATION = 1 << 4
const FLAG_NATIVE = 1 << 5

function isLoopbackHost(hostname: string): boolean {
	const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
	return host === 'localhost' || host === '::1' || /^127(?:\.\d{1,3}){3}$/.test(host)
}

function isDevHost(): boolean {
	if (typeof window === 'undefined') return true
	const { protocol, hostname } = window.location
	const host = hostname.toLowerCase()
	if (host.endsWith('.localhost')) return true
	return protocol === 'http:' || (protocol === 'https:' && isLoopbackHost(host))
}

function hostMatches(entry: string, currentHost: string, isNative: boolean): boolean {
	const normalized = entry.toLowerCase().trim()
	if (!normalized) return false
	if (normalized === '*') return true
	if (normalized === currentHost || `www.${normalized}` === currentHost || normalized === `www.${currentHost}`) {
		return true
	}
	if (isNative && typeof window !== 'undefined') {
		try {
			return new RegExp(normalized).test(window.location.href)
		} catch {
			return false
		}
	}
	if (normalized.includes('*')) {
		try {
			const regex = new RegExp(`${normalized.replace(/\./g, '\\.').replace(/\*/g, '.*?')}$`)
			return regex.test(currentHost) || regex.test(`www.${currentHost}`)
		} catch {
			return false
		}
	}
	return false
}

/**
 * Inspects a tldraw license key's public payload purely to surface clear,
 * user-friendly diagnostics (domain mismatch, expiration, malformed key)
 * when tldraw's own LicenseProvider silently hides the canvas.
 */
export function inspectTldrawLicense(licenseKey: string): ParsedTldrawLicenseInfo | null {
	const cleaned = licenseKey.replace(/[\u200B-\u200D\uFEFF\r\n]/g, '').trim()
	if (!cleaned || cleaned === 'local-dev') return null

	const currentHost = typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : ''
	const dev = isDevHost()

	try {
		const [data, signature] = cleaned.split('.')
		const [prefix, encodedData] = (data ?? '').split('/')
		if (!prefix?.startsWith('tldraw-') || !encodedData || !signature) {
			return {
				hosts: [],
				expiryDate: null,
				isEvaluation: false,
				isDomainValid: false,
				isExpired: false,
				issue: 'The saved tldraw license key format is invalid.',
				shortIssue: 'Invalid tldraw license key',
			}
		}

		const decoded = JSON.parse(atob(encodedData)) as unknown[]
		const hosts = Array.isArray(decoded[1])
			? decoded[1].filter((h): h is string => typeof h === 'string')
			: []
		const flags = typeof decoded[2] === 'number' ? decoded[2] : 0
		const rawExpiry = decoded[3]
		const expiryDate = typeof rawExpiry === 'string' || typeof rawExpiry === 'number'
			? new Date(rawExpiry)
			: null
		const validExpiry = expiryDate && !Number.isNaN(expiryDate.getTime()) ? expiryDate : null

		const isEvaluation = (flags & FLAG_EVALUATION) === FLAG_EVALUATION
		const isNative = (flags & FLAG_NATIVE) === FLAG_NATIVE
		const isDomainValid = dev || hosts.some((h) => hostMatches(h, currentHost, isNative))

		let isExpired = false
		if (validExpiry) {
			const cutoff = new Date(Date.UTC(
				validExpiry.getUTCFullYear(),
				validExpiry.getUTCMonth(),
				validExpiry.getUTCDate() + (isEvaluation ? 1 : 31),
			))
			isExpired = Date.now() >= cutoff.getTime()
		}

		let issue: string | null = null
		let shortIssue: string | null = null
		if (!dev && !isDomainValid) {
			const hostSummary = hosts.length ? hosts.join(', ') : 'no domains'
			issue = `Your tldraw license covers ${hostSummary}, not ${currentHost}. Update your key to include ${currentHost} so the canvas and uploads stay active.`
			shortIssue = `tldraw license doesn’t cover ${currentHost}`
		} else if (!dev && isExpired && validExpiry) {
			const dateStr = validExpiry.toISOString().slice(0, 10)
			issue = `Your tldraw ${isEvaluation ? 'evaluation ' : ''}license expired on ${dateStr}. Paste an updated key to keep editing and uploading.`
			shortIssue = `tldraw license expired (${dateStr})`
		}

		return {
			hosts,
			expiryDate: validExpiry,
			isEvaluation,
			isDomainValid,
			isExpired,
			issue,
			shortIssue,
		}
	} catch {
		return {
			hosts: [],
			expiryDate: null,
			isEvaluation: false,
			isDomainValid: false,
			isExpired: false,
			issue: 'Could not read the saved tldraw license key. Paste a fresh key to continue.',
			shortIssue: 'Invalid tldraw license key',
		}
	}
}
