import type { Page, Route } from '@playwright/test'

/**
 * A signed-in Anchor with a made-up account behind it: enough of Supabase,
 * in memory, for the pages that need one. No request leaves the browser.
 */
export const HOST = 'https://zowttsbqgvbgfhzydwjd.supabase.co'
const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'someone@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }

type Row = Record<string, unknown>

export interface Account {
  tables: Record<string, Row[]>
  /** Tables the database does not have, as before a migration. */
  missing: Set<string>
  /** Every request made, as "METHOD path". */
  log: string[]
  grants: Array<{ client: { id: string; name: string; uri: string; logo_uri: string }; scopes: string[]; granted_at: string }>
  asking: { name: string; client: string; redirect: string } | null
  /** What the database does when a change is undone from Settings: true when it was, false when it was refused. */
  undo: (id: string) => boolean
}

export async function signedIn(page: Page, over: Partial<Account> = {}, signedOut = false): Promise<Account> {
  const acc: Account = {
    tables: { settings: [{ user_id: USER.id, config: {} }], activities: [], days: [], journal_entries: [], connected_apps: [], reminders: [], push_devices: [], connector_changes: [], journal_tombstones: [] },
    missing: new Set(), log: [], grants: [], asking: null, undo: () => true, ...over,
  }
  if (!signedOut) {
    const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const exp = Math.floor(Date.now() / 1000) + 3600 * 24 * 365
    const session = { access_token: `${part({ alg: 'none' })}.${part({ sub: USER.id, exp })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: USER }
    await page.addInitScript((s) => localStorage.setItem('sb-zowttsbqgvbgfhzydwjd-auth-token', s), JSON.stringify(session))
  }
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  const say = (r: Route, status: number, body?: unknown) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) })

  await page.route(`${HOST}/**`, async (r) => {
    const req = r.request()
    const url = new URL(req.url())
    if (req.method() === 'OPTIONS') return say(r, 204)
    acc.log.push(`${req.method()} ${url.pathname}`)
    const body = req.postData() ? (JSON.parse(req.postData()!) as Row | Row[]) : null

    if (url.pathname.startsWith('/auth/v1/')) {
      const path = url.pathname.slice('/auth/v1/'.length)
      if (path === 'user') return say(r, 200, USER)
      if (path === 'user/oauth/grants') {
        if (req.method() === 'GET') return say(r, 200, acc.grants)
        acc.grants = acc.grants.filter((g) => g.client.id !== url.searchParams.get('client_id'))
        return say(r, 204)
      }
      if (path.endsWith('/consent') && acc.asking) {
        const yes = (body as Row).action === 'approve'
        return say(r, 200, { redirect_url: `${acc.asking.redirect}?${yes ? 'code=abc' : 'error=access_denied'}` })
      }
      if (path.startsWith('oauth/authorizations/')) {
        if (!acc.asking) return say(r, 404, { code: 'oauth_authorization_not_found', message: 'authorization not found' })
        const { client, name, redirect } = acc.asking
        if (acc.grants.some((g) => g.client.id === client)) return say(r, 200, { redirect_url: `${redirect}?code=again` })
        return say(r, 200, { authorization_id: path.split('/')[2], redirect_uri: redirect, client: { id: client, name, uri: '', logo_uri: '' }, user: { id: USER.id, email: USER.email }, scope: 'openid' })
      }
      return say(r, 200, {})
    }

    const table = url.pathname.split('/rest/v1/')[1] ?? ''
    if (table === 'rpc/undo_app_change') return acc.undo(String((body as Row).p_id)) ? say(r, 200, {}) : say(r, 409, { code: 'PT409', message: 'changed again since' })
    if (table.startsWith('rpc/')) return say(r, 200, true)
    if (acc.missing.has(table)) return say(r, 404, { code: 'PGRST205', message: `Could not find the table 'public.${table}'` })
    const rows = (acc.tables[table] ??= [])
    const match = (row: Row) => [...url.searchParams].every(([k, v]) => {
      if (['select', 'order', 'offset', 'limit', 'on_conflict', 'columns'].includes(k)) return true
      const [op, ...rest] = v.split('.')
      const want = rest.join('.')
      if (op === 'eq') return String(row[k] ?? (k === 'user_id' ? USER.id : '')) === want
      const list = (l: string) => l.slice(l.indexOf('(') + 1, -1).split(',').map((x) => x.replace(/"/g, ''))
      if (op === 'in') return list(want).includes(String(row[k]))
      if (op === 'not') return !list(want).includes(String(row[k]))
      if (op === 'is') return want === 'null' && row[k] == null
      if (op === 'gt') return Date.parse(String(row[k])) > Date.parse(want)
      return true
    })
    if (req.method() === 'GET') {
      const found = rows.filter(match)
      return say(r, 200, req.headers().accept?.includes('vnd.pgrst.object') ? (found[0] ?? null) : found)
    }
    const now = new Date().toISOString()
    if (req.method() === 'POST') {
      const keys: Record<string, string[]> = { days: ['date'], settings: [], push_devices: ['endpoint'], activities: ['id'], journal_entries: ['id'], reminders: [] }
      for (const row of [body].flat() as Row[]) {
        const k = keys[table]
        const at = k ? rows.findIndex((x) => k.every((c) => x[c] === row[c])) : -1
        const made = table === 'reminders' ? { enabled: true } : table === 'connected_apps' ? { id: crypto.randomUUID(), client_id: null, last_used_at: null, expires_at: null, created_at: now } : {}
        if (at >= 0) rows[at] = { ...rows[at], ...row, updated_at: now, changed_at: now }
        else rows.push({ ...made, ...row, updated_at: now, changed_at: now })
      }
      return say(r, 201)
    }
    if (req.method() === 'PATCH') {
      const hit = rows.filter(match)
      for (const row of hit) Object.assign(row, body)
      return say(r, 200, hit)
    }
    acc.tables[table] = rows.filter((x) => !match(x))
    return say(r, 204)
  })
  return acc
}
