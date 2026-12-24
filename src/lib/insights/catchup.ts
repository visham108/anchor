import type { Activity, Config, Day } from '../types'
import { addDays, daysBetween } from '../date'
import { isOffDay, mins, target } from '../day'
import { GYM_ID } from './gym'
import { rangeDays, settledDays, type Range } from './range'
import { windowBefore } from './routine'

/**
 * What each box was asked for against the time it was given, and a week's
 * plan for making up the difference.
 *
 * The rules, in one place:
 * - A day asks a box for that day's own minimum. A resting day asks nothing.
 * - Only days that are over count, from the first day the box ever held time.
 *   A day with nothing recorded counts as nothing done, as in the Sādhana lens.
 * - The range is taken as a whole: all the time given, set against all that
 *   was asked. A long day covers a missed one in the same box.
 */

type DayLookup = (date: string) => Day

export interface BoxLedger {
  activity: Activity
  askedDays: number
  /** Days at the minimum, and days without any. */
  metDays: number
  missedDays: number
  /** Minutes over the whole range: what was asked, all that was given, and what is missing. */
  asked: number
  given: number
  short: number
  /** What is still to make up: short, less any extra given since a range that has ended. */
  owed: number
  /** The time given as a share of what was asked, and the same in the window before. */
  share: number | null
  shareBefore: number | null
  /** Days in a row without any, up to the last day counted; resting days pass by. */
  missedInARow: number
  /** Untouched for LAPSED_DAYS as today began. Starting again today does not bring extra time with it. */
  lapsed: boolean
}

/** Minutes in a box; japa from its rounds when they are known, as the other lenses read it. */
function given(a: Activity, day: Day, config: Config): number {
  return a.id === 'japa' && day.japaRounds != null ? day.japaRounds * config.minutesPerRound : mins(a, day)
}

/** A box over some days: its asks, and all the time in it. */
function total(a: Activity, dates: string[], dayFor: DayLookup, config: Config) {
  let asked = 0, sum = 0, askedDays = 0, metDays = 0, missedDays = 0, missedInARow = 0
  for (const date of dates) {
    const day = dayFor(date)
    const t = target(a, day, config)
    const m = given(a, day, config)
    asked += t
    sum += m
    if (m > 0) missedInARow = 0
    if (!t) continue
    askedDays++
    if (m >= t) metDays++
    if (m <= 0) {
      missedDays++
      missedInARow++
    }
  }
  return { asked, given: sum, askedDays, metDays, missedDays, missedInARow, share: asked ? (sum / asked) * 100 : null }
}

/**
 * Each box in use, the furthest behind first. A box that has never held time
 * is left out: it was never begun, so it has nothing to fall behind on.
 */
export function boxLedgers(
  activities: Activity[],
  stored: Record<string, Day>,
  dayFor: DayLookup,
  config: Config,
  range: Range,
  today: string,
): BoxLedger[] {
  const dates = settledDays(range, today).filter((d) => d < today)
  const before = range.preset === 'all' ? [] : windowBefore(rangeDays(range))
  const kept = Object.keys(stored).filter((d) => d <= today).sort()
  // A range that ended in the past may have been made up since.
  const after: string[] = []
  for (let d = addDays(range.to, 1); d < today; d = addDays(d, 1)) after.push(d)

  const out: BoxLedger[] = []
  for (const a of activities) {
    if (!a.enabled) continue
    const held = kept.filter((d) => given(a, stored[d]!, config) > 0)
    const since = held[0]
    if (!since) continue
    const now = total(a, dates.filter((d) => d >= since), dayFor, config)
    if (!now.askedDays && !now.given) continue
    const was = total(a, before.filter((d) => d >= since), dayFor, config)
    const short = Math.max(0, now.asked - now.given)
    const madeUp = after.reduce((s, d) => {
      const day = dayFor(d)
      return s + Math.max(0, given(a, day, config) - target(a, day, config))
    }, 0)
    out.push({
      activity: a,
      askedDays: now.askedDays,
      metDays: now.metDays,
      missedDays: now.missedDays,
      asked: now.asked,
      given: now.given,
      short,
      owed: Math.max(0, short - madeUp),
      share: now.share,
      // One or two days are not a habit to have fallen from.
      shareBefore: was.askedDays >= 3 ? was.share : null,
      missedInARow: now.missedInARow,
      lapsed: daysBetween(held.filter((d) => d < today).at(-1) ?? today, today) >= LAPSED_DAYS,
    })
  }
  return out.sort((x, y) => y.short - x.short || x.activity.position - y.activity.position)
}

/* ─────────────────────────── the week's plan ─────────────────────────── */

/** How far ahead a plan looks, today included. */
export const PLAN_DAYS = 7
/** After this many days untouched, a box needs its minimum back before any extra. */
export const LAPSED_DAYS = 10
/** How many boxes the plan takes on unless told which. */
export const PLAN_BOXES = 3
/** Less than this is not worth a plan. */
const WORTH = 5

/**
 * Boxes a plan can take on: japa first, then the rest of the sādhana, then by
 * how many days' worth is owed. Never the gym, where a missed session is not
 * made up by a longer one.
 */
export function planCandidates(ledgers: BoxLedger[]): BoxLedger[] {
  const rank = (l: BoxLedger) => (l.activity.id === 'japa' ? 0 : l.activity.category === 's' ? 1 : 2)
  const worth = (l: BoxLedger) => l.owed / Math.max(1, l.asked / Math.max(1, l.askedDays))
  return ledgers
    .filter((l) => l.owed >= WORTH && l.activity.id !== GYM_ID)
    .sort((x, y) => rank(x) - rank(y) || worth(y) - worth(x) || x.activity.position - y.activity.position)
}

/**
 * The boxes a plan takes on: those switched in by hand, and otherwise the
 * first few that are still being kept up. One long untouched waits to be
 * switched in, since its minimum comes before any extra.
 */
export function pickBoxes(ledgers: BoxLedger[], put: Record<string, boolean>): BoxLedger[] {
  const all = planCandidates(ledgers)
  const usual = new Set(all.filter((l) => !l.lapsed).slice(0, PLAN_BOXES).map((l) => l.activity.id))
  return all.filter((l) => put[l.activity.id] ?? usual.has(l.activity.id))
}

export interface PlanItem {
  activity: Activity
  /** Minutes on top of the day's minimum. */
  extra: number
  minimum: number
  /** Already in the box that day: today's, as it is filled. */
  soFar: number
}

export interface PlanDay {
  date: string
  off: boolean
  items: PlanItem[]
}

export interface PlanBox {
  activity: Activity
  owed: number
  /** What the week makes up, never more than is owed. */
  planned: number
  left: number
  /** The day it is all made up; null when the week cannot hold it. */
  clearOn: string | null
}

export interface CatchUpPlan {
  days: PlanDay[]
  boxes: PlanBox[]
}

/**
 * Spreads what is owed over the next seven days, today included.
 *
 * A day takes `perDay` extra minutes in all, twice that on a non-work day,
 * and no box is asked for more than double its own minimum. Boxes take turns,
 * so a day holds one or two extras and not a little of everything. Japa goes
 * in whole rounds, the rest in fives.
 */
export function catchUpPlan(
  boxes: BoxLedger[],
  dayFor: DayLookup,
  config: Config,
  today: string,
  perDay: number,
): CatchUpPlan {
  const state = boxes.map((l, i) => ({ l, i, left: l.owed, planned: 0, turns: 0, clearOn: null as string | null }))
  const days: PlanDay[] = []

  for (let n = 0; n < PLAN_DAYS; n++) {
    const date = addDays(today, n)
    const day = dayFor(date)
    const off = isOffDay(day, config)
    let room = off ? perDay * 2 : perDay
    const extras = new Map<number, number>()

    const order = state.slice().sort((x, y) => x.turns - y.turns || x.i - y.i)
    // Once round at the everyday amount, then again for a day with room left.
    for (const limit of [perDay, Infinity]) {
      for (const s of order) {
        if (s.left <= 0) continue
        const a = s.l.activity
        const already = extras.get(s.i) ?? 0
        const most = Math.min(room, limit - already, target(a, day, config) - already)
        const step = a.id === 'japa' ? config.minutesPerRound : 5
        const give = Math.min(Math.ceil(s.left / step), Math.floor(most / step)) * step
        // A few leftover minutes are not worth a turn unless they finish the box.
        if (give <= 0 || (give < 10 && give < s.left)) continue
        extras.set(s.i, already + give)
        room -= give
        s.planned += Math.min(give, s.left)
        s.left = Math.max(0, s.left - give)
        if (s.left === 0) s.clearOn = date
      }
    }
    for (const i of extras.keys()) state[i]!.turns++

    days.push({
      date,
      off,
      items: state.filter((s) => extras.has(s.i)).map((s) => ({
        activity: s.l.activity,
        extra: extras.get(s.i)!,
        minimum: target(s.l.activity, day, config),
        soFar: given(s.l.activity, day, config),
      })),
    })
  }

  return {
    days,
    boxes: state.map((s) => ({ activity: s.l.activity, owed: s.l.owed, planned: s.planned, left: s.left, clearOn: s.clearOn })),
  }
}
