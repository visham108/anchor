import type { Activity, Config, Day } from '../types'
import { addDays, daysBetween, weekStart, monthStart } from '../date'
import { isOffDay, mins, target } from '../day'
import { GYM_ID } from './gym'
import { rangeDays, settledDays, type Range } from './range'
import { windowBefore } from './routine'

/**
 * What each box was asked for against what it was given, and a week's plan
 * for making up the difference.
 *
 * The rules, in one place:
 * - A day asks a box for that day's own minimum. A resting day asks nothing.
 * - Only days that are over count, from the first day the box ever held time.
 *   A day with nothing recorded counts as nothing done, as in the Sādhana lens.
 * - Time beyond the minimum makes up time missed before it, in the same box.
 *   It is not saved against a later miss: a debt never goes below nothing.
 * - The gym is asked for in sessions. A longer one does not make up a missed
 *   one, so its extra time pays nothing back and no plan adds to it.
 */

type DayLookup = (date: string) => Day

export interface FallPoint {
  /** The first day the point covers. */
  key: string
  /** The share of the asked time that was done, 0–100; null when nothing was asked. */
  share: number | null
}

export interface BoxLedger {
  activity: Activity
  /** The first day the box ever held time. */
  since: string
  askedDays: number
  /** Days at the minimum, days short of it, and days without any. */
  metDays: number
  partDays: number
  missedDays: number
  /** Minutes: asked = done + short, and short = madeUp + owed. */
  asked: number
  done: number
  short: number
  over: number
  madeUp: number
  owed: number
  /** The share of the asked time done, and the same in the window before. */
  kept: number | null
  keptBefore: number | null
  /** Days in a row without any, up to the last day counted; resting days pass by. */
  missedInARow: number
  lastDone: string | null
  daysSince: number | null
  /** Untouched for LAPSED_DAYS as today began. Starting again today does not bring extra time with it. */
  lapsed: boolean
  points: FallPoint[]
}

/** Minutes in a box; japa from its rounds when they are known, as the other lenses read it. */
function given(a: Activity, day: Day, config: Config): number {
  return a.id === 'japa' && day.japaRounds != null ? day.japaRounds * config.minutesPerRound : mins(a, day)
}

type FallGrain = 'day' | 'week' | 'month'

export function fallGrain(days: number): FallGrain {
  return days <= 45 ? 'day' : days <= 370 ? 'week' : 'month'
}

function keptShare(a: Activity, dates: string[], dayFor: DayLookup, config: Config): { share: number | null; days: number } {
  let asked = 0, done = 0, days = 0
  for (const date of dates) {
    const day = dayFor(date)
    const t = target(a, day, config)
    if (!t) continue
    days++
    asked += t
    done += Math.min(t, given(a, day, config))
  }
  return { share: asked ? (done / asked) * 100 : null, days }
}

/**
 * Each box in use, the most left wanting first. A box that has never held
 * time is left out: it was never begun, so it has nothing to fall behind on.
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
  const grain = fallGrain(dates.length)
  // A range that ended in the past may have been made up since.
  const after: string[] = []
  for (let d = addDays(range.to, 1); d < today; d = addDays(d, 1)) after.push(d)

  const out: BoxLedger[] = []
  for (const a of activities) {
    if (!a.enabled) continue
    const held = kept.filter((d) => given(a, stored[d]!, config) > 0)
    const since = held[0]
    if (!since) continue
    const lastDone = held[held.length - 1]!

    const pays = a.id !== GYM_ID
    let asked = 0, done = 0, over = 0, owed = 0
    let askedDays = 0, metDays = 0, partDays = 0, missedDays = 0, inARow = 0
    const groups = new Map<string, { key: string; asked: number; done: number }>()

    for (const date of dates) {
      const day = dayFor(date)
      const start = grain === 'day' ? date : grain === 'week' ? weekStart(date) : monthStart(date)
      const g = groups.get(start) ?? { key: date, asked: 0, done: 0 }
      groups.set(start, g)
      if (date < since) continue
      const t = target(a, day, config)
      const m = given(a, day, config)
      const beyond = Math.max(0, m - t)
      const wanting = Math.max(0, t - m)
      over += beyond
      owed = Math.max(0, owed + wanting - (pays ? beyond : 0))
      if (!t) {
        if (m > 0) inARow = 0
        continue
      }
      asked += t
      done += Math.min(t, m)
      g.asked += t
      g.done += Math.min(t, m)
      askedDays++
      if (m >= t) metDays++
      else if (m > 0) partDays++
      else missedDays++
      inARow = m > 0 ? 0 : inARow + 1
    }
    if (!askedDays && !over) continue
    if (pays) for (const date of after) {
      const day = dayFor(date)
      owed = Math.max(0, owed - Math.max(0, given(a, day, config) - target(a, day, config)))
    }

    const short = asked - done
    const was = keptShare(a, before.filter((d) => d >= since), dayFor, config)
    out.push({
      activity: a,
      since,
      askedDays, metDays, partDays, missedDays,
      asked, done, short, over,
      owed,
      madeUp: short - owed,
      kept: asked ? (done / asked) * 100 : null,
      // One or two days are not a habit to have fallen from.
      keptBefore: was.days >= 3 ? was.share : null,
      missedInARow: inARow,
      lastDone,
      daysSince: daysBetween(lastDone, today),
      lapsed: daysBetween(held.filter((d) => d < today).at(-1) ?? today, today) >= LAPSED_DAYS,
      points: [...groups.values()].map((g) => ({ key: g.key, share: g.asked ? (g.done / g.asked) * 100 : null })),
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

export type Standing =
  /** Nothing to make up. */
  | 'clear'
  /** Time to make up, which extra minutes can do. */
  | 'behind'
  /** Untouched so long that the minimum comes first. */
  | 'lapsed'
  /** The gym: a missed session is not made up by a longer one. */
  | 'sessions'

export function standing(l: BoxLedger): Standing {
  if (l.owed < WORTH) return 'clear'
  if (l.activity.id === GYM_ID) return 'sessions'
  return l.lapsed ? 'lapsed' : 'behind'
}

/** Boxes a plan can take on: japa first, then the rest of the sādhana, then by how many days' worth is owed. */
export function planCandidates(ledgers: BoxLedger[]): BoxLedger[] {
  const rank = (l: BoxLedger) => (l.activity.id === 'japa' ? 0 : l.activity.category === 's' ? 1 : 2)
  const worth = (l: BoxLedger) => l.owed / Math.max(1, l.asked / Math.max(1, l.askedDays))
  return ledgers
    .filter((l) => standing(l) === 'behind')
    .sort((x, y) => rank(x) - rank(y) || worth(y) - worth(x) || x.activity.position - y.activity.position)
}

/** The boxes a plan takes on: those switched in by hand, and the first few of the rest. */
export function pickBoxes(ledgers: BoxLedger[], put: Record<string, boolean>): BoxLedger[] {
  return planCandidates(ledgers).filter((l, i) => put[l.activity.id] ?? i < PLAN_BOXES)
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
