import type { Activity, CategoryKey, Day, JournalEntry, PhotoRef } from '../types'
import { readProgram } from '../types'
import { blankDay } from '../day'
import { safeDay, safeEntry, safeParallel } from '../limits'

/**
 * How the database's rows and the app's records become each other. Shared by
 * the app and the connector for AI apps, so both read a day the same way.
 */

export type DayRow = {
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

export type ActivityRow = {
  id: string
  name: string
  description: string | null
  category: string
  min_work: number
  min_off: number
  position: number
  enabled: boolean
}

export type EntryRow = {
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

export function toDay(row: DayRow): Day {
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

export function fromDay(raw: Day, userId: string) {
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

export function toActivity(row: ActivityRow): Activity {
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

export function fromActivity(a: Activity, userId: string) {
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

export function toEntry(row: EntryRow): JournalEntry {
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

export function fromEntry(raw: JournalEntry, userId: string) {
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
