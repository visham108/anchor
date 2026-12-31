import type { Activity, Config, Day } from '../types'
import { addDays, daysBetween, keysBetween, toMinutes } from '../date'
import { isOffDay, isTracked, mins, minutesReader, target } from '../day'
import { overlapMinutes, routineMinutes, sadhanaOfDay } from '../sadhana/immersion'
import { median, nightMinutes } from './sadhana'

/**
 * The Routine lens, asked the questions a person would ask of their days:
 * what changed, what a typical day is, what the full days have in common,
 * what moves a day, and which habits are holding. Everything here is in
 * hours and days; nothing is a share of a minimum.
 *
 * Every figure counts settled days only: today is still being lived.
 */

export interface DayRow {
  date: string
  isToday: boolean
  /** Anything at all recorded on the day. */
  tracked: boolean
  /** The time given: every box's minutes, with time done in parallel counted once. */
  minutes: number
  /** The day's sādhana, as every page counts it (see sadhanaOfDay). */
  spiritual: number
  /** The rest of the time given: work, family, body, projects. */
  rest: number
  /** Minutes done in parallel with another box, so held by two boxes and counted once in minutes. */
  shared: number
  /** The minimums the routine boxes asked of the day. */
  restAsked: number
  byBox: Record<string, number>
  /** Boxes asked for that day: a minimum above zero. */
  asked: Record<string, boolean>
  /** Minutes past midnight. */
  wake: number | null
  /** The bedtime of the night before, past 24h when after midnight. */
  bedBefore: number | null
  blooped: boolean
  ekadasi: boolean
  off: boolean
}

export function dayRows(
  activities: Activity[],
  dayFor: (date: string) => Day,
  config: Config,
  dates: string[],
  today: string,
): DayRow[] {
  return dates.map((date) => {
    const day = dayFor(date)
    // Rounds are kept beside the boxes, so japa counts from them even with its box switched off.
    const live = activities.filter((a) => a.enabled || (a.id === 'japa' && day.japaRounds != null))
    const get = minutesReader(activities, day)
    const byBox: Record<string, number> = {}
    const asked: Record<string, boolean> = {}
    let restAsked = 0
    for (const a of live) {
      // Japa is read from its rounds when they are known, as immersion reads
      // it, so the two lenses never disagree about a day's japa.
      const m = a.id === 'japa' && day.japaRounds != null ? day.japaRounds * config.minutesPerRound : mins(a, day)
      byBox[a.id] = m
      const t = target(a, day, config)
      asked[a.id] = t > 0
      if (a.category !== 's') restAsked += t
    }
    // byBox keeps each box whole; only the day's total counts shared time once.
    const minutes = routineMinutes(day, config, get, activities)
    const spiritual = sadhanaOfDay(day, config, get, activities)
    const shared = overlapMinutes(day, config, get, activities)
    return {
      date,
      isToday: date === today,
      tracked: isTracked(day),
      minutes,
      spiritual,
      rest: Math.max(0, minutes - spiritual),
      shared,
      restAsked,
      byBox,
      asked,
      wake: toMinutes(day.wakeAt),
      bedBefore: nightMinutes(dayFor(addDays(date, -1)).sleepAt),
      blooped: day.blooped,
      ekadasi: day.type === 'ek',
      off: isOffDay(day, config),
    }
  })
}

/** Every day of the record, from the first with anything in it to today: what the runs are read over. */
export function recordRows(
  activities: Activity[],
  stored: Record<string, Day>,
  dayFor: (date: string) => Day,
  config: Config,
  today: string,
): DayRow[] {
  const first = Object.keys(stored).filter((k) => k <= today && isTracked(stored[k])).sort()[0]
  return first ? dayRows(activities, dayFor, config, keysBetween(first, today), today) : []
}

/** The days a figure may count: recorded, and over. */
export function settledRows(rows: DayRow[]): DayRow[] {
  return rows.filter((r) => r.tracked && !r.isToday)
}

/**
 * As many days as the window counts, ending the day before it starts. Today
 * is not counted, so it does not lengthen the stretch it is set against.
 */
export function windowBefore(dates: string[], today: string): string[] {
  const n = dates.filter((d) => d !== today).length
  return Array.from({ length: n }, (_, i) => addDays(dates[0]!, i - n))
}

function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q
  const lo = Math.floor(at)
  const hi = Math.ceil(at)
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo)
}

/* ─────────────────────────── a typical day ─────────────────────────── */

export interface Typical {
  days: number
  median: number
  /** Half the days fall between these two. */
  low: number
  high: number
  fullest: { date: string; minutes: number } | null
}

export function typicalDay(rows: DayRow[]): Typical | null {
  const set = settledRows(rows)
  if (!set.length) return null
  const sorted = set.map((r) => r.minutes).sort((a, b) => a - b)
  const fullest = set.reduce((a, r) => (r.minutes > a.minutes ? r : a))
  return {
    days: set.length,
    median: quantile(sorted, 0.5),
    low: quantile(sorted, 0.25),
    high: quantile(sorted, 0.75),
    fullest: { date: fullest.date, minutes: fullest.minutes },
  }
}

/* ─────────────────────────── what changed ─────────────────────────── */

export interface BoxChange {
  activity: Activity
  now: number
  before: number
  delta: number
  /** Nothing in it at all in the window before. */
  isNew: boolean
}

export interface Change {
  now: number
  before: number
  daysNow: number
  daysBefore: number
  /** Biggest rise first. */
  boxes: BoxChange[]
}

/**
 * An average day now against one in the same number of days before, a past
 * day not filled in counting as nothing, as on Home. Null when either window
 * has nothing recorded: there is nothing to set the one against.
 */
export function whatChanged(activities: Activity[], now: DayRow[], before: DayRow[]): Change | null {
  const a = settledRows(now)
  const b = settledRows(before)
  if (!a.length || !b.length) return null
  const perDay = (rows: DayRow[], pick: (r: DayRow) => number) => {
    const past = rows.filter((r) => !r.isToday)
    return past.reduce((s, r) => s + pick(r), 0) / past.length
  }
  const boxes = activities
    .filter((x) => x.enabled)
    .map((activity) => {
      const n = perDay(now, (r) => r.byBox[activity.id] ?? 0)
      const p = perDay(before, (r) => r.byBox[activity.id] ?? 0)
      return { activity, now: n, before: p, delta: n - p, isNew: p === 0 && n > 0 }
    })
    .filter((x) => x.now > 0 || x.before > 0)
    .sort((x, y) => y.delta - x.delta)
  return {
    now: perDay(now, (r) => r.minutes),
    before: perDay(before, (r) => r.minutes),
    daysNow: a.length,
    daysBefore: b.length,
    boxes,
  }
}

/* ─────────────────────────────── habits ─────────────────────────────── */

export interface Habit {
  activity: Activity
  /** The first day in range with time in this box; null if it has none. */
  since: string | null
  /** Days with any time in the box, today included if it has some. */
  doneDays: number
  /** Days the box was asked for, from `since`, today left out. */
  askedDays: number
  /** Done days in a week, at this rate. */
  perWeek: number | null
  /** The middle amount on the days it was done. */
  usual: number | null
  /** Runs, and when it was last done, over the whole record and not only the range. */
  current: number
  longest: number
  lastDone: string | null
  /** Days since it was last done; 0 when that was today. */
  daysSince: number | null
}

/**
 * A habit is the box done at all, not done to its minimum: that is what a
 * person means by keeping it up. A day the box was not asked for and not done
 * neither breaks a run nor adds to it. A day with nothing recorded breaks it,
 * since nothing says it was done. Today counts once it has time in it and
 * breaks nothing before then.
 *
 * The rate and the usual amount are the range's; the runs and the last time
 * are read over the whole record (see recordRows), so a short range does not
 * cut a long run short.
 */
export function habits(activities: Activity[], rows: DayRow[], today: string, record: DayRow[]): Habit[] {
  return activities
    .filter((a) => a.enabled)
    .map((activity) => {
      const id = activity.id
      const first = rows.find((r) => (r.byBox[id] ?? 0) > 0)
      const since = first?.date ?? null
      const from = since ? rows.filter((r) => r.date >= since) : []
      let done = 0, asked = 0
      // For the rate: settled days the box was asked for or done anyway.
      let window = 0, doneSettled = 0
      const amounts: number[] = []
      for (const r of from) {
        const m = r.byBox[id] ?? 0
        if (m > 0) {
          done++
          amounts.push(m)
          if (!r.isToday) {
            window++
            doneSettled++
            if (r.asked[id]) asked++
          }
          continue
        }
        if (r.isToday) continue
        if (r.tracked && !r.asked[id]) continue
        // Asked for and not done, or a day with nothing recorded at all.
        if (r.asked[id]) asked++
        window++
      }
      let run = 0, longest = 0
      let lastDone: string | null = null
      for (const r of record) {
        if ((r.byBox[id] ?? 0) > 0) {
          run++
          longest = Math.max(longest, run)
          lastDone = r.date
        } else if (!r.isToday && (r.asked[id] || !r.tracked)) run = 0
      }
      return {
        activity,
        since,
        doneDays: done,
        askedDays: asked,
        perWeek: window ? (doneSettled / window) * 7 : null,
        usual: median(amounts),
        current: run,
        longest,
        lastDone,
        daysSince: lastDone ? daysBetween(lastDone, today) : null,
      }
    })
}
