/**
 * Reading Anchor's own backup back in.
 *
 * A backup is the whole record, so restoring it is a replacement, not a merge:
 * the file already holds the answer to every question a merge would ask. What
 * this module does instead is check the file is what it claims to be, and
 * repair the gaps rather than trust a hand-edited JSON — a missing field in a
 * day would otherwise crash a chart three screens away.
 */

import { blankDay } from '../day'
import { safeParallel } from '../limits'
import { toKey } from '../date'
import type { Snapshot } from '../backends/types'
import {
  DEFAULT_ACTIVITIES, DEFAULT_CONFIG, EMPTY_PROGRAM, PROGRAM_MINUTES_MAX,
  type Activity, type CategoryKey, type Config, type Day, type JournalEntry,
} from '../types'

export interface AnchorImportResult {
  snapshot: Snapshot
  /** What was dropped on the way in, so nothing is silently lost. */
  skipped: Array<{ what: string; reason: string }>
  /** The version the file declared. */
  version: number
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function looksLikeAnchorBackup(text: string): boolean {
  const head = text.slice(0, 200)
  return head.includes('"anchor"') && head.includes('"version"')
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function time(v: unknown): string | null {
  return typeof v === 'string' && TIME.test(v) ? v : null
}

/** Attended, from either `true` or an arrival time written before times were dropped. */
function section(v: unknown): boolean {
  return v === true || (typeof v === 'string' && TIME.test(v))
}

function count(v: unknown, max: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null
  return Math.min(Math.max(Math.round(v), 0), max)
}

function readDay(raw: unknown): Day | null {
  if (!isRecord(raw) || !DAY_KEY.test(str(raw.date))) return null
  const base = blankDay(str(raw.date))
  const log: Record<string, number> = {}
  if (isRecord(raw.log)) {
    for (const [id, secs] of Object.entries(raw.log)) {
      // 900 minutes is the per-box ceiling the entry field enforces; a backup
      // is not a way around it.
      const s = count(secs, 900 * 60)
      if (s != null && s > 0) log[id] = s
    }
  }
  const program = isRecord(raw.morningProgram) ? raw.morningProgram : {}
  return {
    ...base,
    type: raw.type === 'ek' ? 'ek' : 'reg',
    off: typeof raw.off === 'boolean' ? raw.off : null,
    gymOff: raw.gymOff === true,
    log,
    parallel: safeParallel(raw.parallel),
    locked: raw.locked === true,
    entered: raw.entered === true,
    wakeAt: time(raw.wakeAt),
    sleepAt: time(raw.sleepAt),
    japaRounds: count(raw.japaRounds, 200),
    morningProgram: {
      ...EMPTY_PROGRAM,
      mangala: section(program.mangala),
      japaSession: section(program.japaSession),
      guruPuja: section(program.guruPuja),
      bhagavatam: section(program.bhagavatam),
      minutes: count(program.minutes, PROGRAM_MINUTES_MAX) || null,
    },
    blooped: raw.blooped === true,
    bloopNote: str(raw.bloopNote),
    legacyScores: isRecord(raw.legacyScores)
      ? Object.fromEntries(
        Object.entries(raw.legacyScores).filter((e): e is [string, number] => typeof e[1] === 'number'),
      )
      : null,
  }
}

function readEntry(raw: unknown): JournalEntry | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id)
  const at = str(raw.at)
  if (!id || Number.isNaN(Date.parse(at))) return null
  // With no date of its own, a note goes on the local day it was written.
  const date = DAY_KEY.test(str(raw.date)) ? str(raw.date) : toKey(new Date(at))
  return {
    id,
    at,
    date,
    title: str(raw.title),
    body: str(raw.body),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [],
    mood: count(raw.mood, 5),
    pinned: raw.pinned === true,
    createdAt: str(raw.createdAt) || at,
    updatedAt: str(raw.updatedAt) || at,
    ...(Array.isArray(raw.photos) && raw.photos.length
      ? {
          photos: raw.photos
            .filter(isRecord)
            .filter((p) => typeof p.id === 'string')
            .map((p) => ({ id: str(p.id), type: str(p.type) || 'image/jpeg' })),
        }
      : {}),
    ...(str(raw.place) ? { place: str(raw.place) } : {}),
    ...(str(raw.weather) ? { weather: str(raw.weather) } : {}),
  }
}

function readActivity(raw: unknown, position: number): Activity | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id)
  if (!id) return null
  const category = str(raw.category)
  return {
    id,
    name: str(raw.name) || id,
    description: str(raw.description),
    category: (['s', 'm', 'f', 'b', 'p'].includes(category) ? category : 's') as CategoryKey,
    minWork: count(raw.minWork, 900) ?? 0,
    minOff: count(raw.minOff, 900) ?? 0,
    position: count(raw.position, 999) ?? position,
    enabled: raw.enabled !== false,
  }
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback
}

/**
 * Every field named and checked. A loop over the keys would be shorter and
 * would happily accept `theme: "chartreuse"`, which is the sort of thing a
 * hand-edited backup contains.
 */
function readConfig(raw: unknown): Config {
  if (!isRecord(raw)) return { ...DEFAULT_CONFIG }
  const d = DEFAULT_CONFIG
  return {
    devoteeType: oneOf(raw.devoteeType, ['temple', 'grhastha'] as const, d.devoteeType),
    japaRoundsTarget: count(raw.japaRoundsTarget, 200) || d.japaRoundsTarget,
    japaEkadasiRounds: count(raw.japaEkadasiRounds, 200) || d.japaEkadasiRounds,
    minutesPerRound: typeof raw.minutesPerRound === 'number' && raw.minutesPerRound > 0 && raw.minutesPerRound <= 60
      ? raw.minutesPerRound
      : d.minutesPerRound,
    aratiMinutes: count(raw.aratiMinutes, 900) ?? d.aratiMinutes,
    offDays: Array.isArray(raw.offDays)
      ? [...new Set(raw.offDays.filter((n): n is number => typeof n === 'number' && n >= 0 && n <= 6))].sort()
      : d.offDays,
    immersionBasis: oneOf(raw.immersionBasis, ['day', 'waking'] as const, d.immersionBasis),
    calendarPlace: str(raw.calendarPlace) || d.calendarPlace,
    autoEkadasi: typeof raw.autoEkadasi === 'boolean' ? raw.autoEkadasi : d.autoEkadasi,
    theme: oneOf(raw.theme, ['system', 'light', 'dark'] as const, d.theme),
    timezone: str(raw.timezone) || d.timezone,
  }
}

export function importAnchorBackup(text: string): AnchorImportResult {
  const parsed: unknown = JSON.parse(text)
  if (!isRecord(parsed) || parsed.app !== 'anchor') {
    throw new Error('This is not an Anchor backup.')
  }
  const version = typeof parsed.version === 'number' ? parsed.version : 0
  const snap = isRecord(parsed.snapshot) ? parsed.snapshot : {}
  const skipped: Array<{ what: string; reason: string }> = []

  const days: Record<string, Day> = {}
  const rawDays = isRecord(snap.days) ? Object.values(snap.days) : []
  for (const raw of rawDays) {
    const day = readDay(raw)
    if (!day) {
      skipped.push({ what: 'a day', reason: 'no usable date' })
      continue
    }
    days[day.date] = day
  }

  const journal: JournalEntry[] = []
  for (const raw of Array.isArray(snap.journal) ? snap.journal : []) {
    const entry = readEntry(raw)
    if (!entry) {
      skipped.push({ what: 'a note', reason: 'no id or time' })
      continue
    }
    journal.push(entry)
  }

  const rawActs = Array.isArray(snap.activities) ? snap.activities : []
  const activities = rawActs
    .map((a, i) => readActivity(a, i + 1))
    .filter((a): a is Activity => a != null)

  return {
    version,
    skipped,
    snapshot: {
      config: readConfig(snap.config),
      activities: activities.length > 0 ? activities : DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
      days,
      journal,
    },
  }
}
