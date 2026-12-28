import { push, type Device } from './webpush.ts'

/**
 * Sends the daily reminder. It is called by the database with a one-time
 * ticket and can do nothing without one: the ticket is traded, once, for the
 * messages to send (supabase/migrations/20261228061000_reminders.sql).
 */
export interface Due {
  days: string[]
  test: boolean
  vapid_public: string
  vapid_private: string
  devices: Device[]
}

const APP = 'https://visham108.github.io/anchor/'

function spoken(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
}

/** The words on the notification, and where it opens. */
export function messageFor(due: Pick<Due, 'days' | 'test'>): { title: string; body: string; url: string } {
  const { days, test } = due
  if (!days.length) {
    return { title: test ? 'Reminders are working' : 'Anchor', body: 'Every past day is marked as entered.', url: APP }
  }
  const last = days[days.length - 1]!
  const title = days.length === 1 ? '1 day is not marked as entered' : `${days.length} days are not marked as entered`
  const body = days.length === 1 ? spoken(last)
    : days.length === 2 ? `${spoken(days[0]!)} and ${spoken(last)}`
      : `The latest is ${spoken(last)}, the earliest ${spoken(days[0]!)}`
  return { title, body, url: days.length === 1 ? `${APP}#/day/${last}` : APP }
}

export function createRemind(env: { url: string; apikey: string; fetch?: typeof fetch }) {
  const go = env.fetch ?? fetch
  const rpc = (fn: string, args: unknown) => go(`${env.url}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.apikey }, body: JSON.stringify(args),
  })
  return async (req: Request): Promise<Response> => {
    const { ticket } = (await req.json().catch(() => ({}))) as { ticket?: unknown }
    if (req.method !== 'POST' || typeof ticket !== 'string') return new Response('Not found', { status: 404 })
    const claimed = await rpc('reminders_claim', { p_ticket: ticket })
    if (!claimed.ok) return new Response('Not found', { status: 404 })
    const due = (await claimed.json()) as Due[]

    const gone: string[] = []
    let sent = 0
    let failed = 0
    await Promise.all(due.flatMap((d) => {
      const message = JSON.stringify(messageFor(d))
      return d.devices.map(async (device) => {
        const how = await push(device, { publicKey: d.vapid_public, privateKey: d.vapid_private }, message, go)
        if (how === 'sent') sent++
        if (how === 'gone') gone.push(device.endpoint)
        if (how === 'failed') failed++
      })
    }))
    if (gone.length) await rpc('reminders_gone', { p_ticket: ticket, p_endpoints: gone })
    return new Response(JSON.stringify({ sent, gone: gone.length, failed }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
}
