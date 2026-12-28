/**
 * An AI app asking to be let in.
 *
 * The app sends the person to Supabase, and Supabase sends them here with
 * `?authorization_id=…` on the address. Signing in to Anchor may take them to
 * Google and back in between, which loses the address, so the request is kept
 * for this tab, for a few minutes, until it is answered.
 */
const KEY = 'anchor-connect'
const LASTS = 10 * 60_000

/** Takes the request off the address, if there is one, before anything is drawn. */
export function takeConnectRequest(): void {
  const { search, pathname, hash } = window.location
  const params = new URLSearchParams(search)
  const id = params.get('authorization_id')
  if (!id) return
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ id, at: Date.now() }))
  } catch {
    // Nowhere to keep it: leave it on the address, where it still works
    // for someone already signed in.
    return
  }
  params.delete('authorization_id')
  const rest = params.toString()
  // The app itself lives one level up from /connect.
  window.history.replaceState(null, '', `${pathname.replace(/connect(\.html)?$/, '')}${rest ? `?${rest}` : ''}${hash}`)
}

export function connectRequest(): string | null {
  try {
    const held = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { id?: unknown; at?: unknown } | null
    if (held && typeof held.id === 'string' && Date.now() - Number(held.at) < LASTS) return held.id
  } catch {
    /* unreadable, or no storage */
  }
  return new URLSearchParams(window.location.search).get('authorization_id')
}

export function forgetConnectRequest(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* nothing was kept */
  }
}

/** An app names itself, so its name is shown, never trusted: one short plain line. */
export function plainName(raw: string | null | undefined): string {
  const s = (raw ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim()
  return ([...s].slice(0, 60).join('') || 'An app')
}

/** Where the person goes once they have answered, in words they can check. */
export function returnsTo(uri: string): string {
  try {
    const u = new URL(uri)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return `an app on this device (${u.protocol.slice(0, 40)})`
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) return 'a program on this computer'
    return u.host
  } catch {
    return 'an address Anchor cannot read'
  }
}

/** Whether it is an address to go to, and not a script dressed as one. */
export function safeReturn(url: string): boolean {
  try {
    return !/^(javascript|data|blob|vbscript|file|about):$/.test(new URL(url).protocol)
  } catch {
    return false
  }
}
