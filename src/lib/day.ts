import type { Activity, Config, Day, CategoryKey, MorningProgram, Parallel } from './types'
import { ASKS_SINCE, EMPTY_PROGRAM } from './types'
import { addDays, weekday } from './date'

/** A day with nothing recorded. */
export function blankDay(date: string): Day {
  return {
    date,
    type: 'reg',
    off: null,
    gymOff: false,
    log: {},
    parallel: {},
    locked: false,
    entered: false,
    wakeAt: null,
    sleepAt: null,
    japaRounds: null,
    morningProgram: { ...EMPTY_PROGRAM },
    blooped: false,
    bloopNote: '',
    legacyScores: null,
  }
}

/** Whether this date counts as a non-work day: explicit choice wins. */
export function isOffDay(day: Day, config: Config): boolean {
  if (typeof day.off === 'boolean') return day.off
  return config.offDays.includes(weekday(day.date))
}

/** The japa time box's minimum on Ekādaśī, derived from the round target. */
export function ekadasiJapaMinutes(config: Config): number {
  return Math.round(config.japaEkadasiRounds * config.minutesPerRound)
}

/** The rounds that score full marks on this day. */
export function japaRoundTarget(day: Day, config: Config): number {
  return day.type === 'ek' ? config.japaEkadasiRounds : config.japaRoundsTarget
}

/** The japa box's minimum on this day: the day's rounds at the configured pace. */
export function japaMinutes(day: Day, config: Config): number {
  return Math.round(japaRoundTarget(day, config) * config.minutesPerRound)
}

/**
 * Daily minimum in minutes for an activity on a given day. 0 means "off".
 *
 * The japa box asks for the rounds that score full marks, at the configured
 * pace, on every day: filling the box and meeting the round target are the
 * same act, whatever the settings.
 */
export function target(activity: Activity, day: Day, config: Config): number {
  if (!activity.enabled) return 0
  if (activity.id === 'gym' && day.gymOff) return 0
  if (day.date < (ASKS_SINCE[activity.id] ?? '')) return 0
  if (activity.id === 'japa') return japaMinutes(day, config)
  return isOffDay(day, config) ? activity.minOff : activity.minWork
}

/** Minutes logged against an activity, rounded as the app displays them. */
export function mins(activity: Activity, day: Day): number {
  return Math.round((day.log[activity.id] ?? 0) / 60)
}

/**
 * Minutes in a box by its id, for scoring. A box that is switched off counts
 * for nothing, whatever it holds, so Today, Insights and the seals all read a
 * day the same way.
 */
export function minutesReader(activities: Activity[], day: Day): (id: string) => number {
  return (id) => {
    const a = activities.find((x) => x.id === id)
    return a && a.enabled ? mins(a, day) : 0
  }
}

/** Progress toward the minimum, capped at 1. */
export function prog(activity: Activity, day: Day, config: Config): number {
  const t = target(activity, day, config)
  return t ? Math.min(1, mins(activity, day) / t) : 0
}

export function met(activity: Activity, day: Day, config: Config): boolean {
  const t = target(activity, day, config)
  return t > 0 && mins(activity, day) >= t
}

/** Sum of every active minimum: the day's budget. */
export function budget(activities: Activity[], day: Day, config: Config): number {
  return activities.reduce((s, a) => s + target(a, day, config), 0)
}

/** Minutes beyond the minimums, summed across boxes. */
export function extra(activities: Activity[], day: Day, config: Config): number {
  return activities.reduce((s, a) => {
    const t = target(a, day, config)
    return s + (t ? Math.max(0, mins(a, day) - t) : 0)
  }, 0)
}

/** Total minutes engaged across enabled boxes, minimums or not. */
export function logged(activities: Activity[], day: Day): number {
  return activities.reduce((s, a) => s + (a.enabled ? mins(a, day) : 0), 0)
}

/** Minutes that counted toward a minimum (engaged, less the overflow). */
export function toward(activities: Activity[], day: Day, config: Config): number {
  return activities.reduce((s, a) => s + Math.min(mins(a, day), target(a, day, config)), 0)
}

/** Minutes still open across all minimums. */
export function openMinutes(activities: Activity[], day: Day, config: Config): number {
  return activities.reduce((s, a) => s + Math.max(0, target(a, day, config) - mins(a, day)), 0)
}

/** A day is tracked once anything at all has been logged against it. */
export function isTracked(day: Day | undefined): boolean {
  if (!day) return false
  if (Object.values(day.log).some((v) => v > 0)) return true
  // Sādhana-only entries count too: a day may carry a wake time and rounds
  // without a single time box filled in.
  // So does a bloop on its own: owning up to a slip is a record of the day.
  return (
    day.japaRounds != null || day.wakeAt != null || day.sleepAt != null || anyProgram(day.morningProgram) ||
    day.blooped || day.bloopNote !== ''
  )
}

export function anyProgram(p: MorningProgram): boolean {
  return Boolean(p.mangala || p.japaSession || p.guruPuja || p.bhagavatam || (p.minutes ?? 0) > 0)
}

export function allMet(activities: Activity[], day: Day, config: Config): boolean {
  const live = activities.filter((a) => target(a, day, config) > 0)
  return live.length > 0 && live.every((a) => met(a, day, config))
}

/** Minutes engaged per category. */
export function byCategory(activities: Activity[], day: Day): Record<CategoryKey, number> {
  const out: Record<CategoryKey, number> = { s: 0, m: 0, f: 0, b: 0, p: 0 }
  for (const a of activities) if (a.enabled) out[a.category] += mins(a, day)
  return out
}

/** Sorted, enabled-first view of the activity list. */
export function orderActivities(activities: Activity[]): Activity[] {
  return [...activities].sort((a, b) => a.position - b.position)
}

/** Writes minutes to a day's log, clamped to the input's own limits. */
export function withMinutes(day: Day, activityId: string, minutes: number): Day {
  const v = Math.max(0, Math.min(BOX_MAX_MINUTES, Math.round(minutes)))
  return { ...day, log: { ...day.log, [activityId]: v * 60 } }
}

/**
 * Marks a box as done alongside another: all of it, so many minutes of it, or
 * (null) none. Minutes are kept as seconds, like the log.
 */
export function withParallel(day: Day, activityId: string, value: 'all' | number | null): Day {
  const { [activityId]: _gone, ...rest } = day.parallel ?? {}
  if (value == null) return { ...day, parallel: rest }
  const v: Parallel = value === 'all' ? 'all' : Math.max(1, Math.min(BOX_MAX_MINUTES, Math.round(value))) * 60
  return { ...day, parallel: { ...rest, [activityId]: v } }
}

/** The japa box: its minutes and the round count are one answer, kept in step. */
export const JAPA_ID = 'japa'

/** The most a single box holds, in minutes: fifteen hours, as the database allows. */
export const BOX_MAX_MINUTES = 900

/** Whole rounds for a span of japa minutes, at the configured pace. */
export function roundsForMinutes(minutes: number, config: Config): number {
  if (!(config.minutesPerRound > 0)) return 0
  return Math.max(0, Math.round(Math.max(0, minutes) / config.minutesPerRound))
}

/**
 * Sets the rounds, and the japa box to exactly that many rounds' time.
 *
 * The box is stored in seconds, so 17 rounds at 7.5 minutes is 127.5 minutes
 * to the second rather than a figure rounded on the way in. Null clears the
 * count and leaves the box as it was.
 */
export function withJapaRounds(day: Day, rounds: number | null, config: Config): Day {
  if (rounds == null) return { ...day, japaRounds: null }
  const n = Math.max(0, Math.min(200, Math.round(rounds)))
  const seconds = Math.min(BOX_MAX_MINUTES * 60, Math.round(n * Math.max(0, config.minutesPerRound) * 60))
  return { ...day, japaRounds: n, log: { ...day.log, [JAPA_ID]: seconds } }
}

/**
 * Japa time, as given in the time boxes, becomes rounds: the minutes are
 * brought to the nearest whole round, and the round count follows them.
 */
export function withJapaMinutes(day: Day, minutes: number, config: Config): Day {
  if (!(config.minutesPerRound > 0)) return withMinutes(day, JAPA_ID, minutes)
  return withJapaRounds(day, roundsForMinutes(minutes, config), config)
}

/** Minutes held in a box, unrounded: the japa box keeps half minutes. */
export function exactMinutes(activityId: string, day: Day): number {
  return (day.log[activityId] ?? 0) / 60
}

/** The box the morning program's ārati fills. */
const ARATI_ID = 'arati'

/**
 * Changes the morning program, and lets Maṅgala Ārati fill the Ārati box.
 *
 * Attending is the time: being at ārati and then typing how long you were
 * there is the same answer asked twice. So ticking it writes the configured
 * length, and un-ticking takes back exactly that length and nothing else.
 *
 * What you typed always wins. A box already holding more than the ārati's
 * length is left alone — a kīrtana that ran on is yours, not the toggle's —
 * and un-ticking only clears a figure the toggle itself put there.
 */
export function withProgram(day: Day, next: MorningProgram, config: Config): Day {
  const was = Boolean(day.morningProgram.mangala)
  const now = Boolean(next.mangala)
  const withProgramSet: Day = { ...day, morningProgram: next }
  if (was === now) return withProgramSet

  const length = Math.max(0, Math.round(config.aratiMinutes))
  if (length === 0) return withProgramSet

  const have = Math.round((day.log[ARATI_ID] ?? 0) / 60)
  if (now) return have >= length ? withProgramSet : withMinutes(withProgramSet, ARATI_ID, length)
  return have === length ? withMinutes(withProgramSet, ARATI_ID, 0) : withProgramSet
}

/**
 * Whether a day's record is closed to edits. Every day locks at the midnight
 * that ends it, and today locks when it is locked by hand. A locked day can
 * be opened for one visit (see Today); nothing here remembers that.
 */
export function isLocked(day: Day, today: string): boolean {
  return day.date < today || day.locked === true
}

/**
 * Days before today not yet marked as entered, the latest first. Counted from
 * the first day ever marked, so a record that never uses the mark is not
 * asked about it.
 */
export function unmarkedDays(days: Record<string, Day>, today: string): string[] {
  let first = today
  for (const d of Object.values(days)) if (d.entered && d.date < first) first = d.date
  const out: string[] = []
  for (let d = addDays(today, -1); d > first; d = addDays(d, -1)) if (!days[d]?.entered) out.push(d)
  return out
}
