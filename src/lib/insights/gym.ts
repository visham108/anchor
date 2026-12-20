import { addDays, fromKey } from '../date'
import type { Activity, Day } from '../types'

/** The gym box's id. */
export const GYM_ID = 'gym'

/** How far back a running streak is followed: ten years is plenty. */
const LOOK_BACK = 3660

/**
 * What a day was, for the gym:
 * - trained: any time in the gym box, on a rest day too;
 * - rest: marked a gym rest day, and not trained;
 * - missed: a planned day, past, with no time in the box;
 * - open: today, not trained yet, so not yet missed;
 * - before: earlier than the first day the gym was ever kept.
 */
export type GymMark = 'trained' | 'rest' | 'missed' | 'open' | 'before'

export interface GymDay {
  date: string
  minutes: number
  rest: boolean
  mark: GymMark
}

export interface GymWeek {
  /** The Monday the week starts on. */
  start: string
  sessions: number
  planned: number
  /** Planned days in it that were trained. */
  kept: number
}

export interface GymWeekday {
  /** 0 is Monday. */
  dow: number
  planned: number
  kept: number
}

export interface GymStats {
  days: GymDay[]
  /** Days that were not rest days and are settled (past, or trained today). */
  planned: number
  /** Planned days that were trained. */
  kept: number
  /** Kept of planned, 0–100, or null with nothing planned. */
  consistency: number | null
  /** Every day with gym time, rest days included. */
  sessions: number
  /** Sessions on days marked as rest. */
  onRest: number
  restDays: number
  /** Sessions in an average week of the counted days. */
  perWeek: number | null
  /** The middle session, in minutes. */
  usual: number | null
  totalMinutes: number
  /** Planned days trained in a row, up to now; rest days neither add nor break. */
  current: number
  longest: number
  /** The most planned days missed in a row. */
  longestBreak: number
  /** Planned days missed in a row, up to now. */
  breakNow: number
  lastTrained: string | null
  daysSince: number | null
  weeks: GymWeek[]
  weekdays: GymWeekday[]
}

/** The first day the gym was ever kept: time in the box, or a rest day marked. */
export function firstGymDay(days: Record<string, Day>): string | null {
  let first: string | null = null
  for (const [k, d] of Object.entries(days)) {
    if (((d.log?.[GYM_ID] ?? 0) > 0 || d.gymOff) && (!first || k < first)) first = k
  }
  return first
}

/** Monday of the week a day falls in. */
export function weekStart(date: string): string {
  const dow = (fromKey(date).getDay() + 6) % 7
  return addDays(date, -dow)
}

const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/**
 * How the gym went over some days. A day counts as planned unless it was
 * marked a gym rest day, so a rest day never counts against consistency, and
 * training on one is a session but not a planned day kept. Days before the gym
 * was first kept are left out rather than read as missed. Today is planned
 * only once it is trained: until then it is still open.
 *
 * Null when there is no gym box switched on.
 */
export function gymStats(
  activities: Activity[],
  dayFor: (date: string) => Day,
  dates: string[],
  today: string,
  firstGym: string | null,
): GymStats | null {
  const box = activities.find((a) => a.id === GYM_ID)
  if (!box || !box.enabled) return null
  const minutesOn = (d: Day) => Math.round((d.log[GYM_ID] ?? 0) / 60)

  const markOf = (date: string, d: Day): GymDay => {
    const minutes = minutesOn(d)
    const rest = !!d.gymOff
    const mark: GymMark = !firstGym || date < firstGym
      ? 'before'
      : minutes > 0 ? 'trained' : rest ? 'rest' : date >= today ? 'open' : 'missed'
    return { date, minutes, rest, mark }
  }
  const days = dates.filter((d) => d <= today).map((date) => markOf(date, dayFor(date)))

  const plannedDay = (g: GymDay) => (g.mark === 'trained' && !g.rest) || g.mark === 'missed'
  const planned = days.filter(plannedDay).length
  const kept = days.filter((g) => g.mark === 'trained' && !g.rest).length
  const trained = days.filter((g) => g.mark === 'trained')
  const counted = days.filter((g) => g.mark !== 'before' && g.mark !== 'open').length

  // Runs, walking forward: a kept day adds, a missed day breaks, a rest day
  // (trained or not) and an open today do neither.
  let run = 0
  let longest = 0
  let gap = 0
  let longestBreak = 0
  for (const g of days) {
    if (g.mark === 'trained' && !g.rest) {
      run++
      gap = 0
    } else if (g.mark === 'missed') {
      run = 0
      gap++
    }
    longest = Math.max(longest, run)
    longestBreak = Math.max(longestBreak, gap)
  }

  // The running streak and the running break look past the window's start,
  // so a 7-day window does not cut a longer run short.
  const back = (): GymDay[] => {
    const out: GymDay[] = []
    for (let at = today, i = 0; firstGym && at >= firstGym && i < LOOK_BACK; at = addDays(at, -1), i++) {
      out.push(markOf(at, dayFor(at)))
    }
    return out
  }
  const past = back()
  // The latest kept or missed day sets which is running; it runs until the other turns up.
  const decisive = past.filter((g) => (g.mark === 'trained' && !g.rest) || g.mark === 'missed')
  const kind = decisive[0]?.mark
  let running = 0
  for (const g of decisive) {
    if (g.mark !== kind) break
    running++
  }
  const current = kind === 'trained' ? running : 0
  const breakNow = kind === 'missed' ? running : 0
  const lastTrained = past.find((g) => g.mark === 'trained')?.date ?? null

  const weeks = new Map<string, GymWeek>()
  for (const g of days) {
    if (g.mark === 'before') continue
    const k = weekStart(g.date)
    const w = weeks.get(k) ?? { start: k, sessions: 0, planned: 0, kept: 0 }
    if (g.mark === 'trained') w.sessions++
    if (plannedDay(g)) w.planned++
    if (g.mark === 'trained' && !g.rest) w.kept++
    weeks.set(k, w)
  }

  const weekdays: GymWeekday[] = Array.from({ length: 7 }, (_, dow) => ({ dow, planned: 0, kept: 0 }))
  for (const g of days) {
    if (!plannedDay(g)) continue
    const w = weekdays[(fromKey(g.date).getDay() + 6) % 7]!
    w.planned++
    if (g.mark === 'trained') w.kept++
  }

  return {
    days,
    planned,
    kept,
    consistency: planned ? (kept / planned) * 100 : null,
    sessions: trained.length,
    onRest: trained.filter((g) => g.rest).length,
    restDays: days.filter((g) => g.rest).length,
    perWeek: counted ? (trained.length * 7) / counted : null,
    usual: median(trained.map((g) => g.minutes)),
    totalMinutes: trained.reduce((s, g) => s + g.minutes, 0),
    current,
    longest,
    longestBreak,
    breakNow,
    lastTrained,
    daysSince: lastTrained ? Math.round((fromKey(today).getTime() - fromKey(lastTrained).getTime()) / 86400000) : null,
    weeks: [...weeks.values()],
    weekdays,
  }
}
