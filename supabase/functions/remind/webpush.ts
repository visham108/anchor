/**
 * Sending one notification to one browser: RFC 8291 (the message, sealed so
 * that only that browser can read it) and RFC 8292 (who is sending it).
 *
 * Written against Web Crypto alone, so it runs the same in the function and
 * in the tests, where it is held to the worked example in RFC 8291.
 */
export interface Device { endpoint: string; p256dh: string; auth: string }
export interface Signer { publicKey: string; privateKey: string }

type Bytes = Uint8Array<ArrayBuffer>
const text = new TextEncoder()

export function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function unb64url(s: string): Bytes {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
}
function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** A P-256 private key in the form Web Crypto reads, from its raw parts. */
function jwk(pub: Bytes, d: string): JsonWebKey {
  return { kty: 'EC', crv: 'P-256', x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)), d }
}

async function hkdf(salt: Bytes, secret: Bytes, info: Uint8Array, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: info as Bytes }, key, length * 8))
}

/** Seals a message for one browser. The sending key and salt are given only by the test. */
export async function seal(message: string, device: Device, fixed?: { signer: Signer; salt: Bytes }): Promise<Bytes> {
  const curve = { name: 'ECDH', namedCurve: 'P-256' }
  const theirs = unb64url(device.p256dh)
  let ours: Bytes
  let secretKey: CryptoKey
  if (fixed) {
    ours = unb64url(fixed.signer.publicKey)
    secretKey = await crypto.subtle.importKey('jwk', jwk(ours, fixed.signer.privateKey), curve, false, ['deriveBits'])
  } else {
    const pair = await crypto.subtle.generateKey(curve, false, ['deriveBits']) as CryptoKeyPair
    ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
    secretKey = pair.privateKey
  }
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, curve, false, []) }, secretKey, 256))
  const ikm = await hkdf(unb64url(device.auth), shared, join(text.encode('WebPush: info\0'), theirs, ours), 32)
  const key = await hkdf(salt, ikm, text.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, text.encode('Content-Encoding: nonce\0'), 12)
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt'])
  // 2 marks the last (here the only) record.
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, join(text.encode(message), new Uint8Array([2]))))
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body)
}

/** The signed line saying who sends this, for the notification service. */
export async function vapid(endpoint: string, signer: Signer, now = Date.now()): Promise<string> {
  const part = (o: unknown) => b64url(text.encode(JSON.stringify(o)))
  const claim = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://visham108.github.io/anchor/',
  })}`
  const key = await crypto.subtle.importKey('jwk', jwk(unb64url(signer.publicKey), signer.privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const mark = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text.encode(claim))
  return `vapid t=${claim}.${b64url(new Uint8Array(mark))}, k=${signer.publicKey}`
}

export async function push(device: Device, signer: Signer, message: string, send: typeof fetch = fetch): Promise<'sent' | 'gone' | 'failed'> {
  try {
    const res = await send(device.endpoint, {
      method: 'POST',
      // The address came from the database, which takes only the browsers' own
      // services; a redirect must not lead anywhere else.
      redirect: 'manual',
      headers: {
        Authorization: await vapid(device.endpoint, signer),
        'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        // Kept for half a day for a phone that is off. No Topic or Urgency:
        // Apple refuses the whole message over a value it does not like, and
        // the page's own tag already lets a new one replace the last.
        TTL: '43200',
      },
      body: await seal(message, device),
    })
    if (res.ok) {
      await res.body?.cancel()
      return 'sent'
    }
    // Which service and why, never which device.
    console.error(`Not sent: ${new URL(device.endpoint).hostname} ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`)
    return res.status === 404 || res.status === 410 ? 'gone' : 'failed'
  } catch (e) {
    console.error(`Not sent: ${(e as Error).name}`)
    return 'failed'
  }
}
