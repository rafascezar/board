import { base64UrlDecode, base64UrlEncode, fromUtf8Bytes, sha256Bytes } from './crypto'

type CborValue = number | string | Uint8Array | CborValue[] | Map<number | string, CborValue> | boolean | null

class CborReader {
	private offset = 0
	private readonly view: DataView

	constructor(private readonly bytes: Uint8Array) {
		this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	}

	private readLength(additional: number): number {
		if (additional < 24) return additional
		if (additional === 24) {
			const v = this.bytes[this.offset]
			this.offset += 1
			return v
		}
		if (additional === 25) {
			const v = this.view.getUint16(this.offset)
			this.offset += 2
			return v
		}
		if (additional === 26) {
			const v = this.view.getUint32(this.offset)
			this.offset += 4
			return v
		}
		throw new Error('Unsupported CBOR integer length.')
	}

	read(): CborValue {
		if (this.offset >= this.bytes.length) throw new Error('Unexpected end of CBOR data.')
		const head = this.bytes[this.offset++]
		const major = head >> 5
		const additional = head & 0x1f

		if (major === 0) return this.readLength(additional)
		if (major === 1) return -1 - this.readLength(additional)
		if (major === 2) {
			const len = this.readLength(additional)
			const slice = this.bytes.slice(this.offset, this.offset + len)
			this.offset += len
			return slice
		}
		if (major === 3) {
			const len = this.readLength(additional)
			const slice = this.bytes.slice(this.offset, this.offset + len)
			this.offset += len
			return fromUtf8Bytes(slice)
		}
		if (major === 4) {
			const len = this.readLength(additional)
			const arr: CborValue[] = []
			for (let i = 0; i < len; i += 1) arr.push(this.read())
			return arr
		}
		if (major === 5) {
			const len = this.readLength(additional)
			const map = new Map<number | string, CborValue>()
			for (let i = 0; i < len; i += 1) {
				const key = this.read()
				const val = this.read()
				if (typeof key === 'number' || typeof key === 'string') map.set(key, val)
			}
			return map
		}
		if (major === 6) {
			this.readLength(additional)
			return this.read()
		}
		if (major === 7) {
			if (additional === 20) return false
			if (additional === 21) return true
			if (additional === 22) return null
		}
		throw new Error(`Unsupported CBOR major type ${major}.`)
	}
}

function decodeCbor(bytes: Uint8Array): CborValue {
	return new CborReader(bytes).read()
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false
	let diff = 0
	for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i]
	return diff === 0
}

function coseKeyToJwk(coseMap: Map<number | string, CborValue>): { jwk: JsonWebKey; alg: number } {
	const kty = coseMap.get(1)
	const alg = coseMap.get(3)

	// ES256: kty=2 (EC2), alg=-7, crv=1 (P-256)
	if (kty === 2 && alg === -7) {
		const crv = coseMap.get(-1)
		const x = coseMap.get(-2)
		const y = coseMap.get(-3)
		if (crv !== 1 || !(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) {
			throw new Error('Unsupported EC passkey curve or coordinates.')
		}
		return {
			alg: -7,
			jwk: {
				kty: 'EC',
				crv: 'P-256',
				x: base64UrlEncode(x),
				y: base64UrlEncode(y),
				ext: true,
			},
		}
	}

	// RS256: kty=3 (RSA), alg=-257
	if (kty === 3 && alg === -257) {
		const n = coseMap.get(-1)
		const e = coseMap.get(-2)
		if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array)) {
			throw new Error('Invalid RSA passkey parameters.')
		}
		return {
			alg: -257,
			jwk: {
				kty: 'RSA',
				n: base64UrlEncode(n),
				e: base64UrlEncode(e),
				ext: true,
			},
		}
	}

	throw new Error(`Unsupported passkey algorithm (${String(alg)}). Use ES256 or RS256.`)
}

function derEcdsaToRaw(der: Uint8Array): Uint8Array<ArrayBuffer> {
	if (der.length < 8 || der[0] !== 0x30) throw new Error('Invalid DER ECDSA signature.')
	let offset = 1
	let seqLen = der[offset++]
	if (seqLen & 0x80) {
		const lenBytes = seqLen & 0x7f
		seqLen = 0
		for (let i = 0; i < lenBytes; i += 1) seqLen = (seqLen << 8) | der[offset++]
	}
	if (der[offset++] !== 0x02) throw new Error('Invalid DER signature (missing r).')
	const rLen = der[offset++]
	const r = der.slice(offset, offset + rLen)
	offset += rLen
	if (der[offset++] !== 0x02) throw new Error('Invalid DER signature (missing s).')
	const sLen = der[offset++]
	const s = der.slice(offset, offset + sLen)

	const raw = new Uint8Array(new ArrayBuffer(64))
	const copyCoord = (coord: Uint8Array, destOffset: number) => {
		let start = 0
		while (start < coord.length && coord[start] === 0 && coord.length - start > 32) start += 1
		const trimmed = coord.slice(start)
		if (trimmed.length > 32) throw new Error('ECDSA coordinate exceeds 32 bytes.')
		raw.set(trimmed, destOffset + (32 - trimmed.length))
	}
	copyCoord(r, 0)
	copyCoord(s, 32)
	return raw
}

interface ParsedClientData {
	type?: string
	challenge?: string
	origin?: string
}

function verifyClientData(
	clientDataBytes: Uint8Array,
	expectedType: 'webauthn.create' | 'webauthn.get',
	expectedChallenge: string,
	expectedOrigin: string,
) {
	const parsed = JSON.parse(fromUtf8Bytes(clientDataBytes)) as ParsedClientData
	if (parsed.type !== expectedType) throw new Error('Passkey response type mismatch.')
	if (parsed.challenge !== expectedChallenge) throw new Error('Passkey challenge mismatch or expired.')
	if (parsed.origin !== expectedOrigin) throw new Error(`Passkey origin mismatch (${parsed.origin ?? 'unknown'}).`)
}

export interface VerifiedRegistration {
	credentialId: string
	publicKeyJwk: string
	alg: number
	counter: number
}

export async function verifyPasskeyRegistration(params: {
	attestationObjectB64: string
	clientDataJSONB64: string
	expectedChallenge: string
	expectedOrigin: string
	expectedRpId: string
}): Promise<VerifiedRegistration> {
	const clientDataBytes = base64UrlDecode(params.clientDataJSONB64)
	verifyClientData(clientDataBytes, 'webauthn.create', params.expectedChallenge, params.expectedOrigin)

	const attestationBytes = base64UrlDecode(params.attestationObjectB64)
	const decoded = decodeCbor(attestationBytes)
	if (!(decoded instanceof Map)) throw new Error('Invalid attestation object.')
	const authData = decoded.get('authData')
	if (!(authData instanceof Uint8Array) || authData.length < 55) {
		throw new Error('Incomplete authenticator data.')
	}

	const rpIdHash = authData.slice(0, 32)
	const expectedRpHash = await sha256Bytes(params.expectedRpId)
	if (!bytesEqual(rpIdHash, expectedRpHash)) throw new Error('Passkey domain (RP ID) mismatch.')

	const flags = authData[32]
	if ((flags & 0x01) === 0) throw new Error('Passkey user presence flag not set.')
	if ((flags & 0x40) === 0) throw new Error('Attested credential data missing.')

	const view = new DataView(authData.buffer, authData.byteOffset, authData.byteLength)
	const counter = view.getUint32(33, false)
	// Skip 16-byte AAGUID at offset 37..53
	const credIdLength = view.getUint16(53, false)
	const credIdStart = 55
	const credIdEnd = credIdStart + credIdLength
	if (credIdEnd >= authData.length) throw new Error('Invalid credential ID length.')
	const credentialId = base64UrlEncode(authData.slice(credIdStart, credIdEnd))

	const coseKey = decodeCbor(authData.slice(credIdEnd))
	if (!(coseKey instanceof Map)) throw new Error('Invalid COSE public key.')
	const { jwk, alg } = coseKeyToJwk(coseKey)

	return {
		credentialId,
		publicKeyJwk: JSON.stringify(jwk),
		alg,
		counter,
	}
}

export async function verifyPasskeyAssertion(params: {
	authenticatorDataB64: string
	clientDataJSONB64: string
	signatureB64: string
	expectedChallenge: string
	expectedOrigin: string
	expectedRpId: string
	publicKeyJwk: string
	alg: number
	previousCounter: number
}): Promise<{ newCounter: number }> {
	const clientDataBytes = base64UrlDecode(params.clientDataJSONB64)
	verifyClientData(clientDataBytes, 'webauthn.get', params.expectedChallenge, params.expectedOrigin)

	const authData = base64UrlDecode(params.authenticatorDataB64)
	if (authData.length < 37) throw new Error('Invalid authenticator data.')

	const rpIdHash = authData.slice(0, 32)
	const expectedRpHash = await sha256Bytes(params.expectedRpId)
	if (!bytesEqual(rpIdHash, expectedRpHash)) throw new Error('Passkey domain (RP ID) mismatch.')

	const flags = authData[32]
	if ((flags & 0x01) === 0) throw new Error('Passkey user presence flag not set.')

	const view = new DataView(authData.buffer, authData.byteOffset, authData.byteLength)
	const newCounter = view.getUint32(33, false)
	if ((newCounter > 0 || params.previousCounter > 0) && newCounter <= params.previousCounter) {
		throw new Error('Passkey signature counter did not advance.')
	}

	const clientDataHash = await sha256Bytes(clientDataBytes)
	const signedData = new Uint8Array(new ArrayBuffer(authData.length + clientDataHash.length))
	signedData.set(authData, 0)
	signedData.set(clientDataHash, authData.length)

	const jwk = JSON.parse(params.publicKeyJwk) as JsonWebKey
	const signatureBytes = base64UrlDecode(params.signatureB64)
	let valid = false

	if (params.alg === -7) {
		const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
		const rawSig = derEcdsaToRaw(signatureBytes)
		valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, rawSig, signedData)
	} else if (params.alg === -257) {
		const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
		valid = await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, signatureBytes, signedData)
	} else {
		throw new Error(`Unsupported passkey algorithm ${params.alg}.`)
	}

	if (!valid) throw new Error('Passkey signature verification failed.')
	return { newCounter }
}
