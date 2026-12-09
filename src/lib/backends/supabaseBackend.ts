import type { SupabaseClient } from '@supabase/supabase-js'
import type { Activity, CategoryKey, Config, Day, JournalEntry } from '../types'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, readProgram } from '../types'
import { blankDay, orderActivities } from '../day'
import { isDayKey } from '../date'
import type { Backend, Snapshot } from './types'
import { LocalBackend } from './localBackend'
import { openDb } from './idb'
import { Outbox, type Pending } from './outbox'

/**
 * The record in Postgres, with this device as its mirror.
 *
 * Three things happen on every change, in this order: the screen updates (the
 * store did that before calling here), this device is written, and the server
 * is told. Only the last of the three can fail, and when it does the change
 * waits in the outbox rather than being lost or silently rolled back.
 *
 * The mirror is what makes a signed-in Anchor work on a plane. It is kept in
 * its own database, named for the account, so that signing in never writes
 * over the on-device record you had before — that one is still there, and
 * moving it up is an offer you accept, not something that happens to you.
 */

type DayRow = {
  date: string
  day_type: string
  is_off: boolean | null
  gym_off: boolean
  log: Record<string, number> | null
  wake_at: string | null
  sleep_at: string | null
  japa_rounds: number | null
  morning_program: Record<string, unknown> | null
  blooped: boolean
  bloop_note: string | null
  legacy_scores: Record<string, number> | null
}

type ActivityRow = {
  id: string
  name: string
  description: string | null
  category: string
  min_work: number
  min_off: number
  position: number
  enabled: boolean
}

type EntryRow = {
  id: string
  at: string
  date: string
  title: string | null
  body: string | null
  tags: string[] | null
  mood: number | null
  pinned: boolean
  created_at: string
  updated_at: string
}

/** Postgres returns a `time` as HH:MM:SS; Anchor reads and writes HH:MM. */
function hhmm(t: string | null): string | null {
  return t ? t.slice(0, 5) : null
}

function toDay(row: DayRow): Day {
  const base = blankDay(row.date)
  return {
    ...base,
    type: row.day_type === 'ek' ? 'ek' : 'reg',
    off: row.is_off,
    gymOff: row.gym_off,
    log: row.log ?? {},
    wakeAt: hhmm(row.wake_at),
    sleepAt: hhmm(row.sleep_at),
    japaRounds: row.japa_rounds,
    morningProgram: readProgram(row.morning_program),
    blooped: row.blooped,
    bloopNote: row.bloop_note ?? '',
    legacyScores: row.legacy_scores,
  }
}

function fromDay(day: Day, userId: string) {
  return {
    user_id: userId,
    date: day.date,
    day_type: day.type,
    is_off: day.off,
    gym_off: day.gymOff,
    log: day.log,
    wake_at: day.wakeAt,
    sleep_at: day.sleepAt,
    japa_rounds: day.japaRounds,
    morning_program: day.morningProgram,
    blooped: day.blooped,
    bloop_note: day.bloopNote,
    legacy_scores: day.legacyScores,
  }
}

function toActivity(row: ActivityRow): Activity {
  // Every key the database accepts. Leaving one out once read Project work
  // back as Spiritual, and so counted building time as sādhana.
  const category: CategoryKey = (['s', 'm', 'f', 'b', 'p'] as const).find((k) => k === row.category) ?? 's'
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    category,
    minWork: row.min_work,
    minOff: row.min_off,
    position: row.position,
    enabled: row.enabled,
  }
}

function fromActivity(a: Activity, userId: string) {
  return {
    user_id: userId,
    id: a.id,
    name: a.name,
    description: a.description,
    category: a.category,
    min_work: a.minWork,
    min_off: a.minOff,
    position: a.position,
    enabled: a.enabled,
  }
}

function toEntry(row: EntryRow): JournalEntry {
  return {
    id: row.id,
    at: row.at,
    date: row.date,
    title: row.title ?? '',
    body: row.body ?? '',
    tags: row.tags ?? [],
    mood: row.mood,
    pinned: row.pinned,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function fromEntry(e: JournalEntry, userId: string) {
  return {
    user_id: userId,
    id: e.id,
    at: e.at,
    date: e.date,
    title: e.title,
    body: e.body,
    tags: e.tags,
    mood: e.mood,
    pinned: e.pinned,
    created_at: e.createdAt,
    updated_at: e.updatedAt,
  }
}

/** Rows come back a page at a time; this walks every page of one table. */
const PAGE = 1000

export class SupabaseBackend implements Backend {
  readonly kind = 'supabase' as const

  private readonly mirror: LocalBackend
  private outbox: Outbox | null = null
  private waiting = 0
  private note = 'Syncing…'
  private unwatch: (() => void) | null = null

  constructor(
    private readonly client: SupabaseClient,
    private readonly userId: string,
    private readonly email: string,
  ) {
    // Named for the account, so two people on one browser never meet, and so
    // the on-device-only record keeps its own database untouched.
    this.mirror = new LocalBackend(`anchor-cloud-${userId}`)

    // Coming back into signal is when the queue should empty, and it can be
    // the only chance: someone who edits on a plane and then puts the phone
    // away makes no further write to carry the backlog out behind it.
    const host = typeof window === 'undefined' ? null : window
    if (host) {
      const onBack = () => void this.flush()
      host.addEventListener('online', onBack)
      this.unwatch = () => host.removeEventListener('online', onBack)
    }
  }

  /** Lets go of the reconnect listener; called when the account changes. */
  dispose(): void {
    this.unwatch?.()
    this.unwatch = null
  }

  describe(): string {
    return this.waiting > 0
      ? `${this.email} · ${this.waiting} ${this.waiting === 1 ? 'change' : 'changes'} waiting to sync`
      : `${this.email} · ${this.note}`
  }

  private async queue(): Promise<Outbox> {
    if (!this.outbox) this.outbox = new Outbox(await openDb(`anchor-cloud-${this.userId}`))
    return this.outbox
  }

  /**
   * Does the write, or remembers it. Nothing here throws: a failed send is a
   * normal part of using an app away from a signal, and the caller has
   * already shown the change on screen.
   */
  private async send(item: Pending): Promise<void> {
    const q = await this.queue()

    // If anything is already waiting, this change joins the back of the queue
    // instead of going straight out. Sending it first would put it on the
    // server ahead of writes that were made before it, and draining would
    // then lay those older writes back over the top of it — clear a day on a
    // plane, fill it in again after landing, and the day would end up empty.
    if ((await q.size()) > 0) {
      await q.add(item)
      this.waiting = await q.size()
      await this.flush()
      return
    }

    try {
      await this.push(item)
    } catch {
      await q.add(item)
      this.waiting = await q.size()
    }
  }

  /** Sends one change, throwing if the server will not take it. */
  private async push(item: Pending): Promise<void> {
    const { client: c, userId: u } = this
    switch (item.op) {
      case 'config': {
        const { error } = await c.from('settings').upsert({ user_id: u, config: item.config })
        if (error) throw new Error(error.message)
        return
      }
      case 'activities': {
        const { error } = await c.from('activities').upsert(item.activities.map((a) => fromActivity(a, u)))
        if (error) throw new Error(error.message)
        // A box that is gone here is gone there. Done after the upsert so a
        // rename never leaves the list empty for an instant.
        const keep = item.activities.map((a) => a.id)
        const { error: cut } = await c.from('activities').delete().eq('user_id', u).not('id', 'in', `(${keep.map((k) => `"${k}"`).join(',')})`)
        if (cut) throw new Error(cut.message)
        return
      }
      case 'day': {
        const { error } = await c.from('days').upsert(fromDay(item.day, u))
        if (error) throw new Error(error.message)
        return
      }
      case 'deleteDay': {
        const { error } = await c.from('days').delete().eq('user_id', u).eq('date', item.date)
        if (error) throw new Error(error.message)
        return
      }
      case 'entry': {
        const { error } = await c.from('journal_entries').upsert(fromEntry(item.entry, u))
        if (error) throw new Error(error.message)
        return
      }
      case 'deleteEntry': {
        const { error } = await c.from('journal_entries').delete().eq('user_id', u).eq('id', item.id)
        if (error) throw new Error(error.message)
        return
      }
      case 'many': {
        await this.pushMany(item.days, item.entries)
        return
      }
      case 'replaceAll': {
        await this.pushEverything(item.snapshot)
        return
      }
    }
  }

  /** Many days and notes at once, added to what the server holds. */
  private async pushMany(days: Day[], entries: JournalEntry[]): Promise<void> {
    const { client: c, userId: u } = this
    // In batches, because a year of days in one request is a request a proxy
    // somewhere will decide is too large.
    const rows = days.map((d) => fromDay(d, u))
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await c.from('days').upsert(rows.slice(i, i + 500))
      if (error) throw new Error(error.message)
    }
    const notes = entries.map((e) => fromEntry(e, u))
    for (let i = 0; i < notes.length; i += 500) {
      const { error } = await c.from('journal_entries').upsert(notes.slice(i, i + 500))
      if (error) throw new Error(error.message)
    }
  }

  /** A restore or an import: the server ends up holding exactly this. */
  private async pushEverything(snap: Snapshot): Promise<void> {
    const { client: c, userId: u } = this
    const settings = await c.from('settings').upsert({ user_id: u, config: snap.config })
    if (settings.error) throw new Error(settings.error.message)

    const wipeDays = await c.from('days').delete().eq('user_id', u)
    if (wipeDays.error) throw new Error(wipeDays.error.message)
    const wipeJournal = await c.from('journal_entries').delete().eq('user_id', u)
    if (wipeJournal.error) throw new Error(wipeJournal.error.message)

    const acts = await c.from('activities').upsert(snap.activities.map((a) => fromActivity(a, u)))
    if (acts.error) throw new Error(acts.error.message)

    // In batches, because a year of days in one request is a request a proxy
    // somewhere will decide is too large.
    const days = Object.values(snap.days).map((d) => fromDay(d, u))
    for (let i = 0; i < days.length; i += 500) {
      const { error } = await c.from('days').upsert(days.slice(i, i + 500))
      if (error) throw new Error(error.message)
    }
    const entries = snap.journal.map((e) => fromEntry(e, u))
    for (let i = 0; i < entries.length; i += 500) {
      const { error } = await c.from('journal_entries').upsert(entries.slice(i, i + 500))
      if (error) throw new Error(error.message)
    }
  }

  /** Sends anything the outbox is holding. Quiet about failing: it will keep. */
  async flush(): Promise<number> {
    const q = await this.queue()
    if ((await q.size()) === 0) {
      this.waiting = 0
      return 0
    }
    try {
      const sent = await q.drain((item) => this.push(item))
      this.waiting = await q.size()
      return sent
    } catch {
      this.waiting = await q.size()
      return 0
    }
  }

  private async readAll<T>(table: string): Promise<T[]> {
    const out: T[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.client
        .from(table)
        .select('*')
        .eq('user_id', this.userId)
        .range(from, from + PAGE - 1)
      if (error) throw new Error(error.message)
      const rows = (data ?? []) as T[]
      out.push(...rows)
      if (rows.length < PAGE) return out
    }
  }

  async load(): Promise<Snapshot> {
    try {
      await this.flush()
      const [settings, activities, days, journal] = await Promise.all([
        this.client.from('settings').select('config').eq('user_id', this.userId).maybeSingle(),
        this.readAll<ActivityRow>('activities'),
        this.readAll<DayRow>('days'),
        this.readAll<EntryRow>('journal_entries'),
      ])
      if (settings.error) throw new Error(settings.error.message)

      const byDate: Record<string, Day> = {}
      for (const row of days) if (isDayKey(row.date)) byDate[row.date] = toDay(row)

      const snap: Snapshot = {
        config: { ...DEFAULT_CONFIG, ...((settings.data?.config as Partial<Config> | undefined) ?? {}) },
        activities: activities.length
          ? orderActivities(activities.map(toActivity))
          : DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
        days: byDate,
        journal: journal.map(toEntry),
      }

      // The mirror is only ever a copy of what the server holds, so it is
      // replaced outright rather than merged.
      await this.mirror.replaceAll(snap)
      this.note = 'Synced'
      return snap
    } catch {
      // Offline, or the server is having a bad day. The mirror is what this
      // account last saw, which is the right thing to show.
      this.note = 'Offline — showing the last synced copy'
      const local = await this.mirror.load()
      this.waiting = await (await this.queue()).size()
      return local
    }
  }

  async saveConfig(config: Config): Promise<void> {
    await this.mirror.saveConfig(config)
    await this.send({ op: 'config', config })
  }

  async saveActivities(activities: Activity[]): Promise<void> {
    await this.mirror.saveActivities(activities)
    await this.send({ op: 'activities', activities })
  }

  async saveDay(day: Day): Promise<void> {
    await this.mirror.saveDay(day)
    await this.send({ op: 'day', day })
  }

  async deleteDay(date: string): Promise<void> {
    await this.mirror.deleteDay(date)
    await this.send({ op: 'deleteDay', date })
  }

  async saveEntry(entry: JournalEntry): Promise<void> {
    await this.mirror.saveEntry(entry)
    await this.send({ op: 'entry', entry })
  }

  async deleteEntry(id: string): Promise<void> {
    await this.mirror.deleteEntry(id)
    await this.send({ op: 'deleteEntry', id })
  }

  async saveMany(days: Day[], entries: JournalEntry[]): Promise<void> {
    await this.mirror.saveMany(days, entries)
    await this.send({ op: 'many', days, entries })
  }

  async replaceAll(snapshot: Snapshot): Promise<void> {
    await this.mirror.replaceAll(snapshot)
    // A wholesale replace makes every queued change moot: they were edits to
    // a record that no longer exists. Replaying them afterwards would put
    // deleted days back.
    await (await this.queue()).clear()
    this.waiting = 0
    await this.send({ op: 'replaceAll', snapshot })
  }

  /** True when the account has nothing in it — the question sign-in asks. */
  async isEmpty(): Promise<boolean> {
    const { count, error } = await this.client
      .from('days')
      .select('date', { count: 'exact', head: true })
      .eq('user_id', this.userId)
    if (error) throw new Error(error.message)
    const notes = await this.client
      .from('journal_entries')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', this.userId)
    if (notes.error) throw new Error(notes.error.message)
    return (count ?? 0) === 0 && (notes.count ?? 0) === 0
  }
}
