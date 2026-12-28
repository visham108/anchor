import type { SupabaseClient } from '@supabase/supabase-js'

/** The AI apps let into this account, and what each may do. */

export interface Allowed {
  see_figures: boolean
  can_log: boolean
  read_journal: boolean
  can_set: boolean
}

export interface ConnectedApp extends Allowed {
  id: string
  kind: 'app' | 'key'
  name: string
  client_id: string | null
  created_at: string
  last_used_at: string | null
  expires_at: string | null
}

const COLUMNS = 'id, kind, name, client_id, see_figures, can_log, read_journal, can_set, created_at, last_used_at, expires_at'

/** The journal starts shut: it is the one part that is only words. */
export const FIRST_ALLOWED: Allowed = { see_figures: true, can_log: true, read_journal: false, can_set: true }

/** The address an AI app is given. */
export function connectorAddress(): string {
  return `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mcp`
}

/** Just the switches, out of anything that carries them. */
export function allowedOf(a: Allowed): Allowed {
  return { see_figures: a.see_figures, can_log: a.can_log, read_journal: a.read_journal, can_set: a.can_set }
}

/** Turning one switch: changing a thing needs seeing it, so those move together. */
export function withAllowed(a: Allowed, key: keyof Allowed, on: boolean): Allowed {
  const next = { ...allowedOf(a), [key]: on }
  if ((key === 'can_log' || key === 'can_set') && on) next.see_figures = true
  if (key === 'see_figures' && !on) next.can_log = next.can_set = false
  return next
}

/** Null when this account's database has no such list yet. */
export async function listApps(c: SupabaseClient): Promise<ConnectedApp[] | null> {
  const { data, error } = await c.from('connected_apps').select(COLUMNS).order('created_at')
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') return null
    throw new Error(error.message)
  }
  return data as ConnectedApp[]
}

/** Keeps what was allowed, before the app is let in. True when it was not known before. */
export async function allowApp(c: SupabaseClient, app: { client_id: string; name: string }, allowed: Allowed): Promise<boolean> {
  const held = await c.from('connected_apps').update({ name: app.name, ...allowed }).eq('client_id', app.client_id).select('id')
  if (held.error) throw new Error(held.error.message)
  if (held.data.length) return false
  const { error } = await c.from('connected_apps').insert({ kind: 'app', name: app.name, client_id: app.client_id, ...allowed })
  if (error) throw new Error(error.message)
  return true
}

export async function changeAllowed(c: SupabaseClient, id: string, allowed: Allowed): Promise<void> {
  const { error } = await c.from('connected_apps').update(allowed).eq('id', id)
  if (error) throw new Error(error.message)
}

/** Something an app changed, as the list in Settings tells it. */
export interface AppChange {
  id: string
  app: string
  at: string
  what: 'day' | 'note' | 'boxes' | 'settings'
  key: string
  added: boolean
  deleted: boolean
}

/** What apps changed lately, newest first. Kept for 30 days. */
export async function listChanges(c: SupabaseClient, limit = 20): Promise<AppChange[]> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data, error } = await c.from('connector_changes').select('id, app, at, what, key, added, now_stamp')
    .gt('at', since).order('at', { ascending: false }).limit(limit)
  if (error) throw new Error(error.message)
  return (data as Array<AppChange & { now_stamp: string | null }>).map(({ now_stamp, ...r }) => ({ ...r, deleted: now_stamp == null }))
}

/** Puts back what one change replaced. False when it has been changed again since. */
export async function undoAppChange(c: SupabaseClient, id: string): Promise<boolean> {
  const { error } = await c.rpc('undo_app_change', { p_id: id })
  if (error?.code === 'PT409') return false
  if (error) throw new Error(error.message)
  return true
}

/**
 * Shuts an app or a key out. Taking it off the list is what does it, at once;
 * ending its sign-in as well is tidiness, and is tried again by
 * `dropStrayGrants` if it does not go through now.
 */
export async function disconnect(c: SupabaseClient, app: Pick<ConnectedApp, 'id' | 'client_id'>): Promise<void> {
  const { error } = await c.from('connected_apps').delete().eq('id', app.id)
  if (error) throw new Error(error.message)
  if (app.client_id) await c.auth.oauth.revokeGrant({ clientId: app.client_id }).catch(() => undefined)
}

/**
 * Ends the sign-in of any app no longer on the list. Without this, an app that
 * was disconnected and is being added again would be waved through on its old
 * sign-in, with no page to say what it may do.
 */
export async function dropStrayGrants(c: SupabaseClient): Promise<void> {
  const [apps, grants] = await Promise.all([listApps(c), c.auth.oauth.listGrants()])
  if (!apps || grants.error) return
  const known = new Set(apps.map((a) => a.client_id))
  for (const g of grants.data) if (!known.has(g.client.id)) await c.auth.oauth.revokeGrant({ clientId: g.client.id })
}

/**
 * Makes a personal key, for an app that cannot open a browser to sign in. It
 * is made here and shown once; the account keeps only its fingerprint.
 */
export async function makeKey(c: SupabaseClient, name: string, allowed: Allowed): Promise<string> {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const key = 'anchor_' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))
  const expires = new Date()
  expires.setFullYear(expires.getFullYear() + 1)
  const { error } = await c.from('connected_apps').insert({
    kind: 'key', name, key_hash: [...digest].map((b) => b.toString(16).padStart(2, '0')).join(''),
    expires_at: expires.toISOString(), ...allowed,
  })
  if (error) throw new Error(error.message)
  return key
}
