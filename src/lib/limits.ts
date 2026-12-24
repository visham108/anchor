import type { Activity, Day, JournalEntry, Parallel, PhotoRef } from './types'
import { isDayKey, toKey } from './date'

/**
 * The database's limits, kept on the device too.
 *
 * Every one of these is a check constraint in supabase/migrations. A value
 * past one is refused by the server for ever, so it has to be stopped here,
 * where a person can still see and correct it, and not discovered in a
 * queue. Each function returns its input untouched when it is already in
 * range, so applying them is free for the ordinary case.
 */
export const LIMITS = {
  /** Fifteen hours in one box, in seconds. */
  boxSeconds: 900 * 60,
  /** Minutes asked of one box. */
  boxMinutes: 900,
  rounds: 200,
  tags: 50,
  body: 100_000,
  title: 300,
  place: 300,
  weather: 120,
  photos: 50,
  /** An attachment's file name, as kept on the note. */
  fileName: 200,
} as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(s: unknown): s is string {
  return typeof s === 'string' && UUID.test(s)
}

/** Whole rounds from 0 to 200, or null for "not recorded". */
export function safeRounds(n: unknown): number | null {
  if (n == null || n === '') return null
  const v = Number(n)
  if (!Number.isFinite(v)) return null
  return Math.min(LIMITS.rounds, Math.max(0, Math.round(v)))
}

/** Seconds in one box: a whole number from 0 to fifteen hours. */
export function safeSeconds(n: unknown): number {
  const v = Number(n)
  if (!Number.isFinite(v)) return 0
  return Math.min(LIMITS.boxSeconds, Math.max(0, Math.round(v)))
}

/**
 * Parallel time as the database keeps it: 'all', or whole seconds from 1 to
 * fifteen hours. Anything else, and a zero, is dropped.
 */
export function safeParallel(p: unknown): Record<string, Parallel> {
  const out: Record<string, Parallel> = {}
  if (!p || typeof p !== 'object' || Array.isArray(p)) return out
  for (const [k, v] of Object.entries(p as Record<string, unknown>)) {
    if (v === 'all') out[k] = 'all'
    else if (typeof v === 'number' && Number.isFinite(v)) {
      const s = safeSeconds(v)
      if (s > 0) out[k] = s
    }
  }
  return out
}

export function safeDay(day: Day): Day {
  let log = day.log
  for (const [k, v] of Object.entries(day.log ?? {})) {
    const s = safeSeconds(v)
    if (s !== v) {
      if (log === day.log) log = { ...day.log }
      log[k] = s
    }
  }
  const rounds = safeRounds(day.japaRounds)
  const type = day.type === 'ek' ? 'ek' : 'reg'
  const parallel = safeParallel(day.parallel)
  const parallelSame = JSON.stringify(parallel) === JSON.stringify(day.parallel ?? {})
  const locked = day.locked === true
  const entered = day.entered === true
  if (log === day.log && rounds === day.japaRounds && type === day.type && parallelSame && locked === (day.locked ?? false) && entered === (day.entered ?? false)) return day
  return { ...day, log: log ?? {}, japaRounds: rounds, type, parallel, locked, entered }
}

/** Tags as the database keeps them: unique, at most fifty. */
export function safeTags(tags: string[]): string[] {
  const seen: string[] = []
  for (const t of tags) if (t && !seen.includes(t)) seen.push(t)
  return seen.length > LIMITS.tags ? seen.slice(0, LIMITS.tags) : seen.length === tags.length ? tags : seen
}

/** One attachment's name and size, kept only when they are what they say. */
function safeRef(p: PhotoRef): PhotoRef {
  const nameOk = p.name === undefined || (typeof p.name === 'string' && p.name.length <= LIMITS.fileName)
  const sizeOk = p.size === undefined || (typeof p.size === 'number' && Number.isFinite(p.size) && p.size >= 0)
  if (nameOk && sizeOk) return p
  const out: PhotoRef = { id: p.id, type: p.type }
  if (typeof p.name === 'string' && p.name) out.name = nameOk ? p.name : p.name.slice(0, LIMITS.fileName)
  if (sizeOk && p.size !== undefined) out.size = p.size
  return out
}

/** Attachments as the database keeps them: real ids, no repeats, at most fifty. */
export function safePhotos(photos: PhotoRef[] | undefined): PhotoRef[] | undefined {
  if (!photos) return photos
  const seen = new Set<string>()
  let changed = false
  const out: PhotoRef[] = []
  for (const p of photos) {
    if (!p || !isUuid(p.id) || typeof p.type !== 'string' || seen.has(p.id)) {
      changed = true
      continue
    }
    seen.add(p.id)
    const kept = safeRef(p)
    if (kept !== p) changed = true
    out.push(kept)
  }
  if (out.length > LIMITS.photos) {
    out.length = LIMITS.photos
    changed = true
  }
  return changed ? out : photos
}

function cut(s: string | undefined, max: number): string | undefined {
  return s != null && s.length > max ? s.slice(0, max) : s
}

export function safeEntry(e: JournalEntry): JournalEntry {
  const mood = e.mood != null && e.mood >= 1 && e.mood <= 5 ? Math.round(e.mood) : null
  const title = cut(e.title, LIMITS.title) ?? ''
  const body = cut(e.body, LIMITS.body) ?? ''
  const tags = safeTags(e.tags)
  const date = isDayKey(e.date) ? e.date : toKey(new Date(e.at))
  const photos = safePhotos(e.photos)
  const place = cut(e.place, LIMITS.place)
  const weather = cut(e.weather, LIMITS.weather)
  if (
    mood === e.mood && title === e.title && body === e.body && tags === e.tags && date === e.date
    && photos === e.photos && place === e.place && weather === e.weather
  ) return e
  return { ...e, mood, title, body, tags, date, photos, place, weather }
}

export function safeActivity(a: Activity): Activity {
  const clampMin = (n: number) => Math.min(LIMITS.boxMinutes, Math.max(0, Math.round(Number(n) || 0)))
  const minWork = clampMin(a.minWork)
  const minOff = clampMin(a.minOff)
  if (minWork === a.minWork && minOff === a.minOff) return a
  return { ...a, minWork, minOff }
}
