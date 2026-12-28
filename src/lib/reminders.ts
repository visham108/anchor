import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * The daily reminder about days not marked as entered.
 *
 * The database does the looking, once a day at the chosen hour, so it works
 * with Anchor closed. This device's part is to let the browser receive
 * notifications and to tell the account where to send them.
 */

export interface Reminder {
  enabled: boolean
  hour: number
  timezone: string
  vapid_public: string
}

/** Why this device cannot be notified, or that it can. */
export type Can = 'yes' | 'blocked' | 'home-screen' | 'no'

export function canNotify(): Can {
  if (typeof Notification !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window) {
    return Notification.permission === 'denied' ? 'blocked' : 'yes'
  }
  // iPhone and iPad offer notifications only to an app on the Home Screen.
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return apple ? 'home-screen' : 'no'
}

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
function bytes(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
}

/** Null when none was set; undefined when this account's database has no reminders yet. */
export async function readReminder(c: SupabaseClient): Promise<Reminder | null | undefined> {
  const { data, error } = await c.from('reminders').select('enabled, hour, timezone, vapid_public').maybeSingle()
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') return undefined
    throw new Error(error.message)
  }
  return data as Reminder | null
}

/** This browser's own place to receive, if it has one. */
export async function thisDevice(): Promise<PushSubscription | null> {
  if (canNotify() !== 'yes') return null
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription()) ?? null
}

/** Whether the account knows this device. */
export async function isListed(c: SupabaseClient): Promise<boolean> {
  const sub = await thisDevice()
  if (!sub) return false
  const { data, error } = await c.from('push_devices').select('endpoint').eq('endpoint', sub.endpoint)
  if (error) throw new Error(error.message)
  return data.length > 0
}

/** Turns the reminder on for this device. Returns what to say when it could not. */
export async function remindHere(c: SupabaseClient): Promise<string | null> {
  if ((await Notification.requestPermission()) !== 'granted') {
    return 'Notifications were not allowed, so nothing was turned on. You can allow them for this site in the browser’s settings.'
  }
  let held = await readReminder(c)
  if (!held) {
    // The key that signs this account's notifications, made once. The private
    // half goes to the account and cannot be read back.
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const vapid_public = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
    const vapid_private = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d
    const { error } = await c.from('reminders').insert({
      hour: 9, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, vapid_public, vapid_private,
    })
    if (error) throw new Error(error.message)
    held = { enabled: true, hour: 9, timezone: '', vapid_public }
  }

  const reg = await navigator.serviceWorker.ready
  const old = await reg.pushManager.getSubscription()
  // One made for another account answers to another key, and is let go.
  const same = old?.options.applicationServerKey && b64url(new Uint8Array(old.options.applicationServerKey)) === held.vapid_public
  if (old && !same) await old.unsubscribe()
  const sub = old && same ? old : await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(held.vapid_public) })
  const { endpoint, keys } = sub.toJSON()
  const { error } = await c.from('push_devices').upsert({ endpoint, p256dh: keys?.p256dh, auth: keys?.auth }, { onConflict: 'user_id,endpoint' })
  if (error) {
    await sub.unsubscribe()
    return error.code === '23514'
      ? 'This browser’s notification service is not one Anchor can send to.'
      : 'The account could not be reached, so nothing was turned on.'
  }
  if (!held.enabled) await setReminder(c, { enabled: true })
  return null
}

export async function setReminder(c: SupabaseClient, change: Partial<Pick<Reminder, 'enabled' | 'hour'>>): Promise<void> {
  // The hour is meant by the clock where you are now.
  const { error } = await c.from('reminders')
    .update({ ...change, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })
    // Only ever your own row; the server wants a condition on every update.
    .gte('hour', 0)
  if (error) throw new Error(error.message)
}

/** Stops them on this device alone. */
export async function stopHere(c: SupabaseClient): Promise<void> {
  const sub = await thisDevice()
  if (!sub) return
  const { error } = await c.from('push_devices').delete().eq('endpoint', sub.endpoint)
  if (error) throw new Error(error.message)
  await sub.unsubscribe()
}

/**
 * On signing out: this device no longer hears about that account. It works
 * offline too; the sender takes the device off its list when it next finds
 * it gone.
 */
export async function goQuiet(): Promise<void> {
  try {
    await (await thisDevice())?.unsubscribe()
  } catch {
    /* no worker, or nothing to stop */
  }
}

/** False when one was sent less than a minute ago. */
export async function sendTest(c: SupabaseClient): Promise<boolean> {
  const { data, error } = await c.rpc('reminder_test')
  if (error) throw new Error(error.message)
  return data === true
}
