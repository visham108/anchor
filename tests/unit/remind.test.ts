import { describe, expect, it, vi } from 'vitest'
import { b64url, push, seal, unb64url, vapid } from '../../supabase/functions/remind/webpush'
import { createRemind, messageFor } from '../../supabase/functions/remind/remind'

async function pair(use: 'ECDH' | 'ECDSA') {
  const k = await crypto.subtle.generateKey({ name: use, namedCurve: 'P-256' }, true, use === 'ECDH' ? ['deriveBits'] : ['sign', 'verify']) as CryptoKeyPair
  return {
    keys: k,
    publicKey: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))),
    privateKey: (await crypto.subtle.exportKey('jwk', k.privateKey)).d!,
  }
}

describe('a notification', () => {
  it('is sealed exactly as the worked example in RFC 8291', async () => {
    const out = await seal('When I grow up, I want to be a watermelon', {
      endpoint: 'https://push.example.net/',
      p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    }, {
      signer: {
        publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
        privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
      },
      salt: unb64url('DGv6ra1nlYgDCS1FRnbzlw'),
    })
    expect(b64url(out)).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
  })

  it('is signed for the service it goes to', async () => {
    const s = await pair('ECDSA')
    const line = await vapid('https://web.push.apple.com/abc', s)
    const [, head, body, mark] = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=/.exec(line)!
    expect(JSON.parse(atob(body!.replace(/-/g, '+').replace(/_/g, '/')))).toMatchObject({ aud: 'https://web.push.apple.com' })
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, s.keys.publicKey, unb64url(mark!), new TextEncoder().encode(`${head}.${body}`))).toBe(true)
  })

  it('names the days in plain words and opens the right page', () => {
    expect(messageFor({ days: ['2026-12-27'], test: false })).toEqual({
      title: '1 day is not marked as entered', body: 'Sunday 27 December', url: 'https://visham108.github.io/anchor/#/day/2026-12-27',
    })
    expect(messageFor({ days: ['2026-12-26', '2026-12-27'], test: false }).body).toBe('Saturday 26 December and Sunday 27 December')
    expect(messageFor({ days: ['2026-12-20', '2026-12-26', '2026-12-27'], test: false }).title).toBe('3 days are not marked as entered')
    expect(messageFor({ days: [], test: true }).title).toBe('Reminders are working')
  })
})

describe('the sender', () => {
  it('trades the ticket once, sends, and reports devices that are gone', async () => {
    const [s, d] = [await pair('ECDSA'), await pair('ECDH')]
    const device = (n: string) => ({ endpoint: `https://fcm.googleapis.com/${n}`, p256dh: d.publicKey, auth: b64url(crypto.getRandomValues(new Uint8Array(16))) })
    const seen: Array<[string, unknown]> = []
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const net = (async (url: string, init: RequestInit) => {
      if (url.includes('/rpc/')) {
        const fn = url.split('/rpc/')[1]!
        const args = JSON.parse(String(init.body)) as { p_ticket: string }
        seen.push([fn, args])
        if (fn === 'reminders_claim' && args.p_ticket !== 'good') return new Response('{}', { status: 403 })
        return new Response(fn === 'reminders_claim'
          ? JSON.stringify([{ days: ['2026-12-27'], test: false, vapid_public: s.publicKey, vapid_private: s.privateKey, devices: [device('a'), device('old'), device('slow')] }])
          : null, { status: fn === 'reminders_claim' ? 200 : 204 })
      }
      if (url.endsWith('slow')) throw new TypeError('network')
      return new Response(null, { status: url.endsWith('old') ? 410 : 201 })
    }) as typeof fetch
    const run = createRemind({ url: 'https://p.example', apikey: 'pk', fetch: net })
    const post = (body: unknown) => run(new Request('https://p.example/remind', { method: 'POST', body: JSON.stringify(body) }))
    expect((await post({})).status).toBe(404)
    expect((await post({ ticket: 'bad' })).status).toBe(404)
    expect(await (await post({ ticket: 'good' })).json()).toEqual({ sent: 1, gone: 1, failed: 1 })
    expect(seen.at(-1)).toEqual(['reminders_gone', { p_ticket: 'good', p_endpoints: ['https://fcm.googleapis.com/old'] }])
    expect(said).toHaveBeenCalledTimes(2)
    said.mockRestore()
  })

  it('sends only what every service takes, and says why one refused, but not for which device', async () => {
    const [s, d] = [await pair('ECDSA'), await pair('ECDH')]
    const device = { endpoint: 'https://web.push.apple.com/secret-device', p256dh: d.publicKey, auth: b64url(crypto.getRandomValues(new Uint8Array(16))) }
    let sent = new Headers()
    const answer = (status: number, body: string | null) => (async (_: string, init: RequestInit) => {
      sent = new Headers(init.headers)
      return new Response(body, { status })
    }) as unknown as typeof fetch
    expect(await push(device, s, 'hello', answer(201, null))).toBe('sent')
    expect([...sent.keys()].sort()).toEqual(['authorization', 'content-encoding', 'content-type', 'ttl'])

    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await push(device, s, 'hello', answer(400, '{"reason":"BadWebPushTopic"}'))).toBe('failed')
    expect(said).toHaveBeenCalledWith('Not sent: web.push.apple.com 400 {"reason":"BadWebPushTopic"}')
    said.mockRestore()
  })
})
