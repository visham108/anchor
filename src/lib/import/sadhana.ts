import type { Day, MorningProgram } from '../types'
import { DEFAULT_CONFIG, EMPTY_PROGRAM } from '../types'
import { blankDay } from '../day'
import { isDayKey, isTime } from '../date'
import { parseCsvRows } from './csv'
import { safeDay, safeRounds } from '../limits'

/** The rate the app itself uses to link rounds and the japa time box. */
const MINUTES_PER_ROUND = DEFAULT_CONFIG.minutesPerRound

/**
 * Reads the Sādhana tracker's CSV export.
 *
 * Header, as exported:
 *   date, wake_time, sleep_time, hearing_minutes, reading_minutes,
 *   seva_minutes, japa_rounds, mangala_arati, japa, guru_puja, bhagavatam,
 *   blooped, wake_score, sleep_score, hearing_score, reading_score,
 *   seva_score, japa_score, morning_program_score, overall_score,
 *   sadhana_immersion_pct
 *
 * Note `japa` is the morning *japa session* attendance, not rounds — rounds
 * live in `japa_rounds`. The `*_score` columns are not trusted as scores: they
 * were produced under the old rules where japa could reach 150. They are kept
 * verbatim in `legacyScores` and every score is recomputed from the raw inputs.
 */

export const SADHANA_COLUMNS = [
  'date', 'wake_time', 'sleep_time', 'hearing_minutes', 'reading_minutes',
  'seva_minutes', 'japa_rounds', 'mangala_arati', 'japa', 'guru_puja',
  'bhagavatam', 'blooped',
] as const

const LEGACY_COLUMNS = [
  'wake_score', 'sleep_score', 'hearing_score', 'reading_score', 'seva_score',
  'japa_score', 'morning_program_score', 'overall_score', 'sadhana_immersion_pct',
] as const

export interface SadhanaImportResult {
  days: Day[]
  skipped: Array<{ row: number; reason: string }>
}

function bool(v: string | undefined): boolean {
  const s = (v ?? '').trim().toLowerCase()
  return s === 'true' || s === 'yes' || s === 'y' || s === '1'
}

/** `yes`/`no`, or an `HH:MM` arrival time, which means attended. */
function section(v: string | undefined): boolean {
  const s = (v ?? '').trim()
  if (!s) return false
  if (isTime(s)) return true
  return bool(s)
}

function num(v: string | undefined): number | null {
  const s = (v ?? '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function time(v: string | undefined): string | null {
  const s = (v ?? '').trim()
  return isTime(s) ? s : null
}

/** The header line, however long, with any byte-order mark taken off. */
export function headerOf(text: string): string[] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const end = src.search(/\r?\n/)
  return (end === -1 ? src : src.slice(0, end)).toLowerCase().split(',').map((h) => h.trim().replace(/^"|"$/g, ''))
}

export function looksLikeSadhanaCsv(text: string): boolean {
  const head = headerOf(text)
  // Anchor's own day spreadsheet also has date and japa_rounds; day_type is its own.
  return head.includes('japa_rounds') && head.includes('date') && !head.includes('day_type')
}

export function importSadhanaCsv(text: string): SadhanaImportResult {
  const rows = parseCsvRows(text)
  const days: Day[] = []
  const skipped: Array<{ row: number; reason: string }> = []

  rows.forEach((r, idx) => {
    const date = (r.date ?? '').trim()
    if (!isDayKey(date)) {
      skipped.push({ row: idx + 2, reason: `"${date}" is not a date` })
      return
    }

    const program: MorningProgram = {
      ...EMPTY_PROGRAM,
      mangala: section(r.mangala_arati),
      japaSession: section(r.japa),
      guruPuja: section(r.guru_puja),
      bhagavatam: section(r.bhagavatam),
    }

    const legacy: Record<string, number> = {}
    for (const c of LEGACY_COLUMNS) {
      const n = num(r[c])
      if (n != null) legacy[c] = n
    }

    // Hearing, reading and sevā are time boxes in Anchor, so they go into the
    // day's log in seconds rather than living as separate sādhana fields.
    const log: Record<string, number> = {}
    const hear = num(r.hearing_minutes)
    const read = num(r.reading_minutes)
    const seva = num(r.seva_minutes)
    if (hear != null && hear > 0) log.hear = Math.round(hear) * 60
    if (read != null && read > 0) log.read = Math.round(read) * 60
    if (seva != null && seva > 0) log.seva = Math.round(seva) * 60

    // Japa is a time box here as well as a round count, and the old app
    // recorded only the rounds. The two exports agree to the minute on every
    // day they share, so the box's minutes are derived at the same rate the
    // app itself uses when you type a round count. Without this the whole
    // imported history would read as a japa box never filled.
    // Whole rounds from 0 to 200, as the database keeps them.
    const rounds = safeRounds(num(r.japa_rounds))
    if (rounds != null && rounds > 0) log.japa = Math.round(rounds * MINUTES_PER_ROUND) * 60

    const day: Day = {
      ...blankDay(date),
      log,
      wakeAt: time(r.wake_time),
      sleepAt: time(r.sleep_time),
      japaRounds: rounds,
      morningProgram: program,
      blooped: bool(r.blooped),
      legacyScores: Object.keys(legacy).length ? legacy : null,
    }
    // Fifteen hours a box at most, as the database keeps them.
    days.push(safeDay(day))
  })

  return { days, skipped }
}
