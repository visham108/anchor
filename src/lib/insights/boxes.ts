import type { Activity, CategoryKey, Config, Day } from '../types'
import { weekday, WEEKDAY_NAMES } from '../date'
import { isTracked, met, mins, prog, target } from '../day'
import type { Range } from './range'
import { rangeDays, settledDays } from './range'
import { bucketize, type Grain } from './trend'

/** What one cell of the day grid is saying. */
export type CellState = 'met' | 'partial' | 'empty' | 'resting' | 'untracked'

export interface Cell {
  date: string
  state: CellState
  /** 0–1, for the height of the fill. */
  progress: number
  minutes: number
  target: number
  beyond: number
  isToday: boolean
}

export interface BoxStat {
  activity: Activity
  /** Days the box was asked for at all. */
  askedDays: number
  metDays: number
  totalMinutes: number
  beyondMinutes: number
  /** Mean over the days the box was asked for, today excluded. */
  averageMinutes: number
  /**
   * The mean of the minimums the box was judged by on the days it was asked
   * for — the off-day figure, the Ekādaśī japa, each day's own — or the
   * work-day minimum when it was asked for on none.
   */
  askedMinimum: number
  cells: Cell[]
  currentRun: number
  longestRun: number
}

type DayLookup = (date: string) => Day

function cellFor(a: Activity, day: Day, config: Config, tracked: boolean, isToday: boolean): Cell {
  const t = target(a, day, config)
  const m = mins(a, day)
  const base = { date: day.date, minutes: m, target: t, beyond: Math.max(0, m - t), isToday }
  if (t === 0) return { ...base, state: 'resting', progress: 0 }
  if (!tracked) return { ...base, state: 'untracked', progress: 0 }
  if (m <= 0) return { ...base, state: 'empty', progress: 0 }
  if (met(a, day, config)) return { ...base, state: 'met', progress: 1 }
  return { ...base, state: 'partial', progress: prog(a, day, config) }
}

/**
 * Per-box figures over a range. Runs count consecutive days at the minimum;
 * a resting day neither breaks a run nor extends it, because the box was not
 * asked for.
 */
export function boxStats(
  activities: Activity[],
  dayFor: DayLookup,
  config: Config,
  range: Range,
  today: string,
): BoxStat[] {
  const all = rangeDays(range)
  const settled = new Set(settledDays(range, today))

  return activities
    .filter((a) => a.enabled)
    .map((a) => {
      const cells: Cell[] = []
      let asked = 0
      let metDays = 0
      let total = 0
      let beyond = 0
      let run = 0
      let longest = 0
      let current = 0
      let minimums = 0

      for (const date of all) {
        const day = dayFor(date)
        const tracked = isTracked(day)
        const cell = cellFor(a, day, config, tracked, date === today)
        cells.push(cell)

        // Today is still being written: it is drawn, and counted nowhere.
        if (!settled.has(date)) continue
        // Time given on a resting day is still time given.
        total += cell.minutes
        beyond += cell.beyond
        if (cell.state === 'resting') continue

        asked++
        minimums += cell.target
        if (cell.state === 'met') {
          metDays++
          run++
          longest = Math.max(longest, run)
        } else {
          run = 0
        }
      }
      // The run as it stands at the latest settled day.
      current = run

      return {
        activity: a,
        askedDays: asked,
        metDays,
        totalMinutes: total,
        beyondMinutes: beyond,
        averageMinutes: asked ? total / asked : 0,
        askedMinimum: asked ? minimums / asked : a.minWork,
        cells,
        currentRun: current,
        longestRun: longest,
      }
    })
}

/** Where the time went, by category, over the whole range. */
export function categorySplit(stats: BoxStat[]): Array<{ key: CategoryKey; minutes: number; share: number }> {
  const totals: Record<CategoryKey, number> = { s: 0, m: 0, f: 0, b: 0, p: 0 }
  for (const s of stats) totals[s.activity.category] += s.totalMinutes
  const sum = Object.values(totals).reduce((a, b) => a + b, 0)
  return (Object.keys(totals) as CategoryKey[]).map((key) => ({
    key,
    minutes: totals[key],
    share: sum ? totals[key] / sum : 0,
  }))
}

export interface DayTotal {
  date: string
  minutes: number
  budget: number
  tracked: boolean
  isToday: boolean
}

/** Minutes engaged each day, against that day's own budget. */
export function engagedPerDay(
  activities: Activity[],
  dayFor: DayLookup,
  config: Config,
  range: Range,
  today: string,
): DayTotal[] {
  const live = activities.filter((a) => a.enabled)
  return rangeDays(range).map((date) => {
    const day = dayFor(date)
    return {
      date,
      minutes: live.reduce((s, a) => s + mins(a, day), 0),
      budget: live.reduce((s, a) => s + target(a, day, config), 0),
      tracked: isTracked(day),
      isToday: date === today,
    }
  })
}

/** Average minutes engaged by day of the week, today excluded. */
export function byWeekday(totals: DayTotal[]): Array<{ weekday: number; name: string; average: number; days: number }> {
  const sum = new Array(7).fill(0) as number[]
  const count = new Array(7).fill(0) as number[]
  for (const t of totals) {
    if (t.isToday || !t.tracked) continue
    const w = weekday(t.date)
    sum[w] += t.minutes
    count[w]++
  }
  return sum.map((s, w) => ({
    weekday: w,
    name: WEEKDAY_NAMES[w],
    average: count[w] ? s / count[w] : 0,
    days: count[w],
  }))
}

/** Days in the range that carry anything at all, today excluded. */
export function trackedCount(totals: DayTotal[]): number {
  return totals.filter((t) => t.tracked && !t.isToday).length
}

const CATEGORY_KEYS: CategoryKey[] = ['s', 'm', 'f', 'b', 'p']

export interface RoutineDay {
  date: string
  isToday: boolean
  tracked: boolean
  /** Minutes by category. */
  byCategory: Record<CategoryKey, number>
  minutes: number
  /** Minimums asked for that day, and how many were met. */
  asked: number
  met: number
}

/** Each day's time by category, and how many of its minimums it met. */
export function routineDays(
  activities: Activity[],
  dayFor: DayLookup,
  config: Config,
  range: Range,
  today: string,
): RoutineDay[] {
  const live = activities.filter((a) => a.enabled)
  return rangeDays(range).map((date) => {
    const day = dayFor(date)
    const byCategory: Record<CategoryKey, number> = { s: 0, m: 0, f: 0, b: 0, p: 0 }
    let asked = 0
    let metCount = 0
    for (const a of live) {
      byCategory[a.category] += mins(a, day)
      if (target(a, day, config) > 0) {
        asked++
        if (met(a, day, config)) metCount++
      }
    }
    return {
      date,
      isToday: date === today,
      tracked: isTracked(day),
      byCategory,
      minutes: CATEGORY_KEYS.reduce((s, k) => s + byCategory[k], 0),
      asked,
      met: metCount,
    }
  })
}

export interface RoutineBucket {
  key: string
  /** Recorded days in the bucket, today excluded. */
  days: number
  /** Average minutes a recorded day, by category. */
  byCategory: Record<CategoryKey, number>
  minutes: number
  /** Share of the minimums asked for that were met, 0–100; null with nothing recorded. */
  metShare: number | null
}

/**
 * Days rolled up by grain. Averages are over the recorded days only: a day
 * with nothing in it says nothing about how a day is usually spent, and today
 * is still being lived.
 */
export function routineBuckets(days: RoutineDay[], grain: Grain): RoutineBucket[] {
  return bucketize(days, grain).map(({ key, rows }) => {
    const rec = rows.filter((d) => d.tracked && !d.isToday)
    const n = rec.length
    const byCategory: Record<CategoryKey, number> = { s: 0, m: 0, f: 0, b: 0, p: 0 }
    for (const k of CATEGORY_KEYS) byCategory[k] = n ? rec.reduce((s, d) => s + d.byCategory[k], 0) / n : 0
    const asked = rec.reduce((s, d) => s + d.asked, 0)
    return {
      key,
      days: n,
      byCategory,
      minutes: CATEGORY_KEYS.reduce((s, k) => s + byCategory[k], 0),
      metShare: asked ? (rec.reduce((s, d) => s + d.met, 0) / asked) * 100 : null,
    }
  })
}

/** A recorded day's average by category, for each day of the week, Monday first. */
export function weekdayByCategory(days: RoutineDay[]): Array<{ weekday: number; name: string; days: number; byCategory: Record<CategoryKey, number> }> {
  return [1, 2, 3, 4, 5, 6, 0].map((w) => {
    const on = days.filter((d) => d.tracked && !d.isToday && weekday(d.date) === w)
    const byCategory: Record<CategoryKey, number> = { s: 0, m: 0, f: 0, b: 0, p: 0 }
    for (const k of CATEGORY_KEYS) byCategory[k] = on.length ? on.reduce((s, d) => s + d.byCategory[k], 0) / on.length : 0
    return { weekday: w, name: WEEKDAY_NAMES[w], days: on.length, byCategory }
  })
}
