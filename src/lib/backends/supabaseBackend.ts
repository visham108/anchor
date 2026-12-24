import type { SupabaseClient } from '@supabase/supabase-js'
import type { Activity, CategoryKey, Config, Day, JournalEntry, PhotoRef } from '../types'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, readProgram } from '../types'
import { blankDay, orderActivities } from '../day'
import { isDayKey } from '../date'
import type { Backend, PhotoBlob, Snapshot } from './types'
import { LocalBackend } from './localBackend'
import { openDb } from './idb'
import { Outbox, Permanent, overlay, type Pending, type Refused } from './outbox'
import { safeDay, safeEntry, safeParallel } from '../limits'

/**
 * The record in Postgres, with this device as its mirror.
 *
 * Four things happen on every change, in this order: the screen updates (the
 * store did that before calling here), this device is written, the change is
 * added to the outbox, and the outbox is sent. The change is safe on the
 * device before any request leaves, so a request lost in flight, a closed tab
 * or a dead connection costs nothing: the next send picks it up.
 *
 * Every row carries the time it was edited (`client_at`). The server keeps
 * the newer row when two devices write the same day, and remembers deleted
 * notes, so a late save from a phone that was offline cannot bring one back.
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
  /** Absent until the parallel-time migration has run. */
  parallel?: unknown
  /** Absent until the day-lock migration has run. */
  locked?: boolean | null
  /** Absent until the day-entered migration has run. */
  entered?: boolean | null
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
  /** Absent until the photos migration has run. */
  photos?: unknown
  place?: string | null
  weather?: string | null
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
    parallel: safeParallel(row.parallel),
    locked: row.locked === true,
    entered: row.entered === true,
    wakeAt: hhmm(row.wake_at),
    sleepAt: hhmm(row.sleep_at),
    japaRounds: row.japa_rounds,
    morningProgram: readProgram(row.morning_program),
    blooped: row.blooped,
    bloopNote: row.bloop_note ?? '',
    legacyScores: row.legacy_scores,
  }
}

function fromDay(raw: Day, userId: string) {
  const day = safeDay(raw)
  return {
    user_id: userId,
    date: day.date,
    day_type: day.type,
    is_off: day.off,
    gym_off: day.gymOff,
    log: day.log,
    parallel: day.parallel ?? {},
    locked: day.locked === true,
    entered: day.entered === true,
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

/** Where a picture lives in the account: the account's own folder, then its id. */
export const PHOTO_BUCKET = 'journal-photos'
export function photoPath(userId: string, id: string): string {
  return `${userId}/${id}`
}

function readPhotos(raw: unknown): PhotoRef[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined
  const out = raw
    .filter((p): p is { id: string; type?: unknown; name?: unknown; size?: unknown } => Boolean(p) && typeof p.id === 'string')
    .map((p) => {
      const ref: PhotoRef = { id: p.id, type: typeof p.type === 'string' ? p.type : 'image/jpeg' }
      if (typeof p.name === 'string' && p.name) ref.name = p.name
      if (typeof p.size === 'number' && Number.isFinite(p.size)) ref.size = p.size
      return ref
    })
  return out.length ? out : undefined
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
    photos: readPhotos(row.photos),
    place: row.place || undefined,
    weather: row.weather || undefined,
  }
}

function fromEntry(raw: JournalEntry, userId: string) {
  const e = safeEntry(raw)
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
    photos: e.photos ?? [],
    place: e.place ?? '',
    weather: e.weather ?? '',
  }
}

/**
 * What the photo store needs when a note goes from `before` to `after`: the
 * pictures it gained sent up, the ones it lost taken out. Either side may be
 * missing, for a new note or a note that is gone.
 */
function photoOps(after: JournalEntry | undefined, before: JournalEntry | undefined): Pending[] {
  const had = new Set((before?.photos ?? []).map((p) => p.id))
  const has = new Set((after?.photos ?? []).map((p) => p.id))
  const ops: Pending[] = (after?.photos ?? [])
    .filter((p) => !had.has(p.id))
    .map((p) => ({ op: 'photo', id: p.id, type: p.type }))
  const lost = [...had].filter((id) => !has.has(id))
  if (lost.length) ops.push({ op: 'dropPhotos', ids: lost })
  return ops
}

/** Rows come back a page at a time; this walks every page of one table. */
const PAGE = 1000
/** A year of days in one request is a request a proxy somewhere will refuse. */
const BATCH = 500

/** What PostgREST says when it refuses, kept whole so it can be sorted. */
type PgError = { message: string; code?: string; details?: string | null; hint?: string | null }

/**
 * Throws the refusal in the form the outbox understands: `Permanent` when no
 * retry can ever succeed, a plain error when waiting might help.
 *
 * Waiting helps when there is no network (status 0), the sign-in has lapsed
 * (401), the request timed out or was rate-limited (408, 429), the server is
 * struggling (5xx), or the database is mid-upgrade and a function is briefly
 * missing (PGRST202). A value past a limit (22xxx, 23xxx), a permission
 * refusal (42xxx) or any other request the server rejects is final.
 */
function check(error: PgError | null, status?: number): void {
  if (!error) return
  const code = error.code ?? ''
  const s = status ?? 0
  const transient =
    s === 0 || s === 401 || s === 408 || s === 429 || s >= 500 || code === 'PGRST202' || code.startsWith('PGRST3')
  const final = /^(22|23|42)/.test(code) || (s >= 400 && s < 500)
  const text = [error.message, error.details, error.hint].filter(Boolean).join(' — ')
  if (final && !transient) throw new Permanent(text, code)
  throw new Error(text)
}

/**
 * The photo store's refusals, sorted the same way. It reports an HTTP status
 * rather than a Postgres code: a picture too large or of a type the bucket
 * refuses will never go, a lapsed sign-in or a busy server may.
 */
function checkStorage(error: unknown): void {
  if (!error) return
  const e = error as { message?: string; statusCode?: string | number; status?: number }
  const s = Number(e.statusCode ?? e.status ?? 0)
  const text = e.message || 'The photo store refused the picture'
  const transient = !s || s === 401 || s === 408 || s === 429 || s >= 500
  if (!transient && s >= 400 && s < 500) throw new Permanent(text, String(s))
  throw new Error(text)
}

export class SupabaseBackend implements Backend {
  readonly kind = 'supabase' as const

  private readonly mirror: LocalBackend
  private outbox: Promise<Outbox> | null = null
  private waiting = 0
  private refusedCount = 0
  private note = 'Syncing…'
  private unwatch: (() => void) | null = null
  /** The send in progress, if any; there is only ever one. */
  private sending: Promise<number> | null = null
  /** Set when a change arrives while a send is running, so it goes round again. */
  private again = false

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
    const parts = [this.email]
    if (this.refusedCount > 0) {
      parts.push(`${this.refusedCount} ${this.refusedCount === 1 ? 'change' : 'changes'} not accepted — see Settings`)
    }
    parts.push(
      this.waiting > 0
        ? `${this.waiting} ${this.waiting === 1 ? 'change' : 'changes'} waiting to sync`
        : this.note,
    )
    return parts.join(' · ')
  }

  /** Opened once: two callers at the same moment share one database handle. */
  private queue(): Promise<Outbox> {
    this.outbox ??= openDb(`anchor-cloud-${this.userId}`).then((db) => new Outbox(db))
    return this.outbox
  }

  private async count(): Promise<void> {
    const q = await this.queue()
    this.waiting = await q.size()
    this.refusedCount = (await q.refused()).length
  }

  /**
   * Queues the change, then sends the queue. Nothing here throws on a failed
   * send: that is a normal part of using an app away from a signal, and the
   * caller has already shown the change on screen. Only failing to write the
   * change down on this device is reported.
   */
  private async send(item: Pending): Promise<void> {
    const q = await this.queue()
    await q.add({ ...item, at: item.at ?? new Date().toISOString() })
    await this.flush()
  }

  /** Sends one change, throwing if the server will not take it. */
  private async push(item: Pending): Promise<void> {
    const { client: c, userId: u } = this
    const at = item.at ?? new Date().toISOString()
    switch (item.op) {
      case 'config': {
        const r = await c.from('settings').upsert({ user_id: u, config: item.config, client_at: at })
        return check(r.error, r.status)
      }
      case 'activities': {
        const r = await c.from('activities').upsert(item.activities.map((a) => fromActivity(a, u)))
        check(r.error, r.status)
        // A box that is gone here is gone there. Done after the upsert so a
        // rename never leaves the list empty for an instant.
        const keep = item.activities.map((a) => a.id)
        const cut = await c.from('activities').delete().eq('user_id', u).not('id', 'in', `(${keep.map((k) => `"${k}"`).join(',')})`)
        return check(cut.error, cut.status)
      }
      case 'day': {
        const r = await c.from('days').upsert({ ...fromDay(item.day, u), client_at: at })
        return check(r.error, r.status)
      }
      case 'deleteDay': {
        const r = await c.from('days').delete().eq('user_id', u).eq('date', item.date)
        return check(r.error, r.status)
      }
      case 'entry': {
        const r = await c
          .from('journal_entries')
          .upsert({ ...fromEntry(item.entry, u), client_at: at }, { onConflict: 'user_id,id' })
        return check(r.error, r.status)
      }
      case 'deleteEntry': {
        const r = await c.from('journal_entries').delete().eq('user_id', u).eq('id', item.id)
        check(r.error, r.status)
        if (item.photos?.length) {
          // Removing a picture that is already gone is not an error here.
          const gone = await c.storage.from(PHOTO_BUCKET).remove(item.photos.map((id) => photoPath(u, id)))
          checkStorage(gone.error)
        }
        return
      }
      case 'photo': {
        const blob = await this.mirror.photo(item.id)
        // Gone from this device: its note was deleted before it could be sent.
        if (!blob) return
        const r = await c.storage.from(PHOTO_BUCKET).upload(photoPath(u, item.id), blob, {
          upsert: true,
          // The type the note gave it; an older queued picture may carry none.
          contentType: item.type || blob.type || 'application/octet-stream',
          cacheControl: '31536000',
        })
        return checkStorage(r.error)
      }
      case 'dropPhotos': {
        const r = await c.storage.from(PHOTO_BUCKET).remove(item.ids.map((id) => photoPath(u, id)))
        return checkStorage(r.error)
      }
      case 'many': {
        const days = item.days.map((d) => ({ ...fromDay(d, u), client_at: at }))
        for (let i = 0; i < days.length; i += BATCH) {
          const r = await c.from('days').upsert(days.slice(i, i + BATCH))
          check(r.error, r.status)
        }
        const notes = item.entries.map((e) => ({ ...fromEntry(e, u), client_at: at }))
        for (let i = 0; i < notes.length; i += BATCH) {
          const r = await c.from('journal_entries').upsert(notes.slice(i, i + BATCH), { onConflict: 'user_id,id' })
          check(r.error, r.status)
        }
        return
      }
      case 'replaceAll': {
        // One transaction on the server: either the whole record is replaced
        // or none of it is. Deleting first and inserting in batches once left
        // an account with no journal when a later batch was refused.
        const snap = item.snapshot
        const strip = <T extends { user_id: string }>({ user_id: _u, ...rest }: T) => rest
        const r = await c.rpc('replace_snapshot', {
          snap: {
            config: snap.config,
            activities: snap.activities.map((a) => strip(fromActivity(a, u))),
            days: Object.values(snap.days).map((d) => strip(fromDay(d, u))),
            journal: snap.journal.map((e) => strip(fromEntry(e, u))),
          },
        })
        return check(r.error, r.status)
      }
    }
  }

  /**
   * Sends everything the outbox holds, one change at a time and oldest first.
   * Only one send runs at once; a change added meanwhile is picked up by the
   * send already running. Quiet about failing: the change will keep.
   */
  flush(): Promise<number> {
    if (this.sending) {
      this.again = true
      return this.sending
    }
    const run = async (): Promise<number> => {
      const q = await this.queue()
      let sent = 0
      try {
        do {
          this.again = false
          sent += await q.drain((item) => this.push(item))
        } while (this.again)
      } catch {
        // Offline or the server is struggling; what is left waits.
      } finally {
        await this.count()
      }
      return sent
    }
    this.sending = run().finally(() => {
      this.sending = null
    })
    return this.sending
  }

  /** Changes the server would not take, with the reason, oldest first. */
  async refused(): Promise<Refused[]> {
    return (await this.queue()).refused()
  }

  /** Forgets the refused changes once they have been looked at or saved. */
  async forgetRefused(): Promise<void> {
    await (await this.queue()).forgetRefused()
    await this.count()
  }

  private async readAll<T>(table: string): Promise<T[]> {
    const out: T[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error, status } = await this.client
        .from(table)
        .select('*')
        .eq('user_id', this.userId)
        .range(from, from + PAGE - 1)
      check(error, status)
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
      check(settings.error, settings.status)

      const byDate: Record<string, Day> = {}
      for (const row of days) if (isDayKey(row.date)) byDate[row.date] = toDay(row)

      let snap: Snapshot = {
        config: { ...DEFAULT_CONFIG, ...((settings.data?.config as Partial<Config> | undefined) ?? {}) },
        activities: activities.length
          ? orderActivities(activities.map(toActivity))
          : DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
        days: byDate,
        journal: journal.map(toEntry),
      }

      // Anything still waiting was made on this device after what the server
      // holds, so it is laid over the top. Without this a change the server
      // has not taken yet would vanish from the screen on every reload.
      const left = await (await this.queue()).items()
      if (left.length) snap = overlay(snap, left)

      await this.mirror.replaceAll(snap)
      await this.mirror.prunePhotos(snap.journal).catch(() => undefined)
      this.note = 'Synced'
      await this.count()
      return snap
    } catch {
      // Offline, or the server is having a bad day. The mirror is what this
      // account last saw, with every change made here since, which is the
      // right thing to show.
      this.note = 'Offline — showing the copy on this device'
      const local = await this.mirror.load()
      await this.count()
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
    const before = await this.mirror.entry(entry.id)
    await this.mirror.saveEntry(entry)
    await this.sendAll([{ op: 'entry', entry }, ...photoOps(entry, before)])
  }

  async deleteEntry(id: string): Promise<void> {
    const before = await this.mirror.entry(id)
    await this.mirror.deleteEntry(id)
    const photos = (before?.photos ?? []).map((p) => p.id)
    await this.send(photos.length ? { op: 'deleteEntry', id, photos } : { op: 'deleteEntry', id })
  }

  async saveMany(days: Day[], entries: JournalEntry[]): Promise<void> {
    const before = new Map((await this.mirror.entries()).map((e) => [e.id, e]))
    await this.mirror.saveMany(days, entries)
    await this.sendAll([{ op: 'many', days, entries }, ...entries.flatMap((e) => photoOps(e, before.get(e.id)))])
  }

  async savePhotos(photos: PhotoBlob[]): Promise<void> {
    await this.mirror.savePhotos(photos)
  }

  /** From this device first; otherwise fetched from the account and kept here. */
  async photo(id: string): Promise<Blob | null> {
    const held = await this.mirror.photo(id)
    if (held) return held
    const { data, error } = await this.client.storage.from(PHOTO_BUCKET).download(photoPath(this.userId, id))
    if (error || !data) return null
    await this.mirror.savePhotos([{ id, blob: data }]).catch(() => undefined)
    return data
  }

  savedThumb(id: string): Promise<Blob | null> {
    return this.mirror.savedThumb(id)
  }

  saveThumb(id: string, blob: Blob): Promise<void> {
    return this.mirror.saveThumb(id, blob)
  }

  /** Queues several changes in order, then sends once. */
  private async sendAll(items: Pending[]): Promise<void> {
    const q = await this.queue()
    const at = new Date().toISOString()
    for (const item of items) await q.add({ ...item, at: item.at ?? at })
    await this.flush()
  }

  async replaceAll(snapshot: Snapshot): Promise<void> {
    const before = new Map((await this.mirror.entries()).map((e) => [e.id, e]))
    await this.mirror.replaceAll(snapshot)
    // A wholesale replace makes every queued change moot: they were edits to
    // a record that no longer exists. Replaying them afterwards would put
    // deleted days back. A send already running finishes its current change
    // first, so the replace still lands last. Pictures the replaced record
    // did not hold go up after it; those it did are already in the account.
    const q = await this.queue()
    const unsent = new Set((await q.items()).flatMap((i) => (i.op === 'photo' ? [i.id] : [])))
    await q.clear()
    // A picture still waiting to go was in the queue just cleared, so it
    // counts as one the account does not have yet.
    const sent = (e: JournalEntry | undefined) => e && { ...e, photos: e.photos?.filter((p) => !unsent.has(p.id)) }
    const kept = new Set(snapshot.journal.map((e) => e.id))
    await this.sendAll([
      { op: 'replaceAll', snapshot },
      ...snapshot.journal.flatMap((e) => photoOps(e, sent(before.get(e.id)))),
      ...[...before.values()].filter((e) => !kept.has(e.id)).flatMap((e) => photoOps(undefined, e)),
    ])
  }
}
