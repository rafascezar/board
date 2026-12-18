const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function toUtf8Bytes(value: string): Uint8Array<ArrayBuffer> {
	return encoder.encode(value) as Uint8Array<ArrayBuffer>
}

export function fromUtf8Bytes(bytes: ArrayBuffer | Uint8Array): string {
	return decoder.decode(bytes)
}

export function base64UrlEncode(input: ArrayBuffer | Uint8Array): string {
	const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
	let binary = ''
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
	const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
	const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4))
	const binary = atob(normalized + padding)
	const buffer = new ArrayBuffer(binary.length)
	const bytes = new Uint8Array(buffer)
	for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
	return bytes
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
	const buffer = new ArrayBuffer(length)
	const bytes = new Uint8Array(buffer)
	crypto.getRandomValues(bytes)
	return bytes
}

export function randomToken(byteLength = 32): string {
	return base64UrlEncode(randomBytes(byteLength))
}

const USER_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function randomUserCode(): string {
	const bytes = randomBytes(8)
	let raw = ''
	for (let i = 0; i < 8; i += 1) {
		raw += USER_CODE_ALPHABET[bytes[i] % USER_CODE_ALPHABET.length]
	}
	return `${raw.slice(0, 4)}-${raw.slice(4)}`
}

export async function sha256Bytes(input: ArrayBuffer | Uint8Array | string): Promise<Uint8Array<ArrayBuffer>> {
	const data = typeof input === 'string' ? toUtf8Bytes(input) : input instanceof Uint8Array ? input : new Uint8Array(input)
	const digest = await crypto.subtle.digest('SHA-256', data as BufferSource)
	return new Uint8Array(digest)
}

export async function sha256Hex(input: ArrayBuffer | Uint8Array | string): Promise<string> {
	const digest = await sha256Bytes(input)
	return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Constant-time equality for secret strings or byte arrays by hashing both inputs
 * to fixed 32-byte digests and XORing every byte.
 */
export async function timingSafeEqualText(a: string, b: string): Promise<boolean> {
	const [hashA, hashB] = await Promise.all([sha256Bytes(a), sha256Bytes(b)])
	let diff = 0
	for (let i = 0; i < hashA.length; i += 1) {
		diff |= hashA[i] ^ hashB[i]
	}
	return diff === 0
}

const PBKDF2_ITERATIONS = 100_000

async function derivePbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array<ArrayBuffer>> {
	const keyMaterial = await crypto.subtle.importKey('raw', toUtf8Bytes(password), 'PBKDF2', false, ['deriveBits'])
	const bits = await crypto.subtle.deriveBits(
		{ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
		keyMaterial,
		256,
	)
	return new Uint8Array(bits)
}

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16)
	const derived = await derivePbkdf2(password, salt, PBKDF2_ITERATIONS)
	return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${base64UrlEncode(salt)}$${base64UrlEncode(derived)}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	const parts = stored.split('$')
	if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false
	const iterations = Number(parts[1])
	if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 500_000) return false
	const salt = base64UrlDecode(parts[2])
	const expected = base64UrlDecode(parts[3])
	const derived = await derivePbkdf2(password, salt, iterations)
	if (derived.length !== expected.length) return false
	let diff = 0
	for (let i = 0; i < derived.length; i += 1) {
		diff |= derived[i] ^ expected[i]
	}
	return diff === 0
}

async function importLicenseAesKey(keyBase64: string): Promise<CryptoKey> {
	const raw = Uint8Array.from(atob(keyBase64), (c) => c.charCodeAt(0))
	return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function encryptLicense(keyBase64: string, aad: string, plaintext: string): Promise<Uint8Array<ArrayBuffer>> {
	const iv = randomBytes(12)
	const key = await importLicenseAesKey(keyBase64)
	const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv, additionalData: toUtf8Bytes(aad) },
		key,
		toUtf8Bytes(plaintext),
	))
	const output = new Uint8Array(new ArrayBuffer(iv.length + ciphertext.length))
	output.set(iv, 0)
	output.set(ciphertext, iv.length)
	return output
}

export async function decryptLicense(keyBase64: string, aad: string, payload: ArrayBuffer): Promise<string> {
	const bytes = new Uint8Array(payload)
	if (bytes.length <= 12) throw new Error('Corrupt encrypted license payload.')
	const iv = bytes.slice(0, 12)
	const ciphertext = bytes.slice(12)
	const key = await importLicenseAesKey(keyBase64)
	const decrypted = await crypto.subtle.decrypt(
		{ name: 'AES-GCM', iv, additionalData: toUtf8Bytes(aad) },
		key,
		ciphertext,
	)
	return fromUtf8Bytes(decrypted)
}
