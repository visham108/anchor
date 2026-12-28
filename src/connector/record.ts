import type { Activity, Config, Day } from '../lib/types'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG } from '../lib/types'
import { blankDay, orderActivities } from '../lib/day'
import { isDayKey } from '../lib/date'
import { fromDay, toActivity, toDay, type ActivityRow, type DayRow } from '../lib/backends/rows'
import type { VaisnavaCalendar } from '../lib/calendar'

/**
 * The record as the connector reads and changes it.
 *
 * It holds no key of its own. Every call goes to the database as whoever is
 * asking (their app's sign-in, or their personal key), and the database's
 * `connector_*` functions decide what that caller may have.
 */

export interface Env {
  /** The Supabase project, e.g. https://….supabase.co */
  url: string
  /** The publishable key. Not a secret: it only says which project. */
  apikey: string
  fetch?: typeof fetch
}

/** How a request proved who it is from. */
export type Credential = { token: string } | { key: string }

export class Refused extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export interface Access {
  name: string
  see_figures: boolean
  can_log: boolean
  read_journal: boolean
}

export interface Note {
  id: string
  at: string
  date: string
  title: string
  body: string
  tags: string[]
  mood: number | null
  place: string
  weather: string
  attachments: number
}

export class Database {
  constructor(private readonly env: Env, private readonly who: Credential) {}

  private async call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: this.env.apikey }
    if ('token' in this.who) headers.Authorization = `Bearer ${this.who.token}`
    else args = { ...args, p_key: this.who.key }
    const res = await (this.env.fetch ?? fetch)(`${this.env.url}/rest/v1/rpc/${fn}`, {
      method: 'POST', headers, body: JSON.stringify(args),
    })
    if (res.ok) return (await res.json()) as T
    const said = (await res.json().catch(() => ({}))) as { message?: string }
    throw new Refused(res.status, said.message ?? 'The database did not answer')
  }

  open(): Promise<Access> {
    return this.call('connector_open')
  }

  record(): Promise<{ config: Partial<Config> | null; activities: ActivityRow[]; days: Array<DayRow & { updated_at: string }> }> {
    return this.call('connector_record')
  }

  saveDay(date: string, change: Record<string, unknown>, seen: string | null): Promise<string> {
    return this.call('connector_save_day', { p_date: date, p_change: change, p_seen: seen })
  }

  notes(ask: { query?: string; from?: string; to?: string; tag?: string; id?: string; limit?: number }): Promise<Note[]> {
    return this.call('connector_notes', {
      p_query: ask.query ?? null, p_from: ask.from ?? null, p_to: ask.to ?? null,
      p_tag: ask.tag ?? null, p_id: ask.id ?? null, p_limit: ask.limit ?? 20,
    })
  }

  addNote(n: { id: string; date: string; title: string; body: string; tags: string[]; mood: number | null }): Promise<string> {
    return this.call('connector_add_note', {
      p_id: n.id, p_date: n.date, p_title: n.title, p_body: n.body, p_tags: n.tags, p_mood: n.mood,
    })
  }
}

/** The date where the person is, not where the server is. */
export function todayIn(timezone: string, now = new Date()): string {
  const read = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  try {
    return read(timezone)
  } catch {
    return read(DEFAULT_CONFIG.timezone)
  }
}

export interface RecordView {
  config: Config
  activities: Activity[]
  days: Record<string, Day>
  calendar: VaisnavaCalendar | null
  today: string
  /** The stored day, or a blank one with the calendar's Ekādaśī applied: as the app reads it. */
  dayFor: (date: string) => Day
  /** When a stored day was last changed; null for one not kept yet. */
  seen: (date: string) => string | null
}

export async function readRecord(
  db: Database,
  calendarFor: (place: string) => Promise<VaisnavaCalendar | null>,
  now = new Date(),
): Promise<RecordView> {
  const raw = await db.record()
  const config: Config = { ...DEFAULT_CONFIG, ...(raw.config ?? {}) }
  const days: Record<string, Day> = {}
  const changed = new Map<string, string>()
  for (const row of raw.days) {
    if (!isDayKey(row.date)) continue
    days[row.date] = toDay(row)
    changed.set(row.date, row.updated_at)
  }
  const calendar = await calendarFor(config.calendarPlace).catch(() => null)
  return {
    config,
    activities: orderActivities(raw.activities.length ? raw.activities.map(toActivity) : DEFAULT_ACTIVITIES),
    days,
    calendar,
    today: todayIn(config.timezone, now),
    dayFor: (date) => {
      const held = days[date]
      if (held) return held
      const fresh = blankDay(date)
      if (config.autoEkadasi && calendar?.isEkadasi(date)) fresh.type = 'ek'
      return fresh
    },
    seen: (date) => changed.get(date) ?? null,
  }
}

/** The fields that differ, as the database names them. */
export function dayChange(before: Day, after: Day, isNew: boolean): Record<string, unknown> {
  const a = fromDay(before, '') as Record<string, unknown>
  const b = fromDay(after, '') as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const k of ['day_type', 'is_off', 'gym_off', 'log', 'parallel', 'entered', 'wake_at', 'sleep_at',
    'japa_rounds', 'morning_program', 'blooped', 'bloop_note']) {
    // A day not kept yet also takes the Ekādaśī the calendar gave it.
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k]) || (isNew && k === 'day_type')) out[k] = b[k]
  }
  return out
}
