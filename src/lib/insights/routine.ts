import type { Activity, Config, Day } from '../types'
import { addDays, daysBetween, fromMinutes, toMinutes } from '../date'
import { isOffDay, isTracked, mins, target } from '../day'
import { median, nightMinutes } from './sadhana'

/**
 * The Routine lens, asked the questions a person would ask of their days:
 * what changed, what a typical day is, what the full days have in common,
 * what moves a day, and which habits are holding. Everything here is in
 * hours and days; nothing is a share of a minimum.
 *
 * Every figure counts settled days only (today is still being lived) and
 * only days with something recorded: a blank day says nothing about how a
 * day is spent.
 */

export interface DayRow {
  date: string
  isToday: boolean
  /** Anything at all recorded on the day. */
  tracked: boolean
  /** Every box's minutes. */
  minutes: number
  /** The spiritual boxes' minutes, japa among them: the day's sādhana. */
  spiritual: number
  /** Everything else: work, family, body, projects. */
  rest: number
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
  const live = activities.filter((a) => a.enabled)
  return dates.map((date) => {
    const day = dayFor(date)
    const byBox: Record<string, number> = {}
    const asked: Record<string, boolean> = {}
    let minutes = 0
    let spiritual = 0
    let restAsked = 0
    for (const a of live) {
      // Japa is read from its rounds when they are known, as immersion reads
      // it, so the two lenses never disagree about a day's japa.
      const m = a.id === 'japa' && day.japaRounds != null ? day.japaRounds * config.minutesPerRound : mins(a, day)
      byBox[a.id] = m
      const t = target(a, day, config)
      asked[a.id] = t > 0
      if (a.category !== 's') restAsked += t
      minutes += m
      if (a.category === 's') spiritual += m
    }
    return {
      date,
      isToday: date === today,
      tracked: isTracked(day),
      minutes,
      spiritual,
      rest: minutes - spiritual,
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

/** The days a figure may count: recorded, and over. */
export function settledRows(rows: DayRow[]): DayRow[] {
  return rows.filter((r) => r.tracked && !r.isToday)
}

/** The same number of days, ending the day before this window starts. */
export function windowBefore(dates: string[]): string[] {
  if (!dates.length) return []
  const first = dates[0]!
  return dates.map((_, i) => addDays(first, i - dates.length))
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null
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
 * A recorded day now against a recorded day in the same number of days
 * before. Null when either window has nothing recorded: there is nothing to
 * set the one against.
 */
export function whatChanged(activities: Activity[], now: DayRow[], before: DayRow[]): Change | null {
  const a = settledRows(now)
  const b = settledRows(before)
  if (!a.length || !b.length) return null
  const perDay = (rows: DayRow[], pick: (r: DayRow) => number) => rows.reduce((s, r) => s + pick(r), 0) / rows.length
  const boxes = activities
    .filter((x) => x.enabled)
    .map((activity) => {
      const n = perDay(a, (r) => r.byBox[activity.id] ?? 0)
      const p = perDay(b, (r) => r.byBox[activity.id] ?? 0)
      return { activity, now: n, before: p, delta: n - p, isNew: p === 0 && n > 0 }
    })
    .filter((x) => x.now > 0 || x.before > 0)
    .sort((x, y) => y.delta - x.delta)
  return {
    now: perDay(a, (r) => r.minutes),
    before: perDay(b, (r) => r.minutes),
    daysNow: a.length,
    daysBefore: b.length,
    boxes,
  }
}

/* ──────────────────── what the fullest days share ──────────────────── */

export interface Group {
  days: number
  minutes: number
  spiritual: number
  rest: number
  wake: number | null
  bedBefore: number | null
  bloops: number
  byBox: Record<string, number>
}

export interface BestDays {
  full: Group
  thin: Group
  /** Boxes by how much more the full days held, largest difference first. */
  boxes: Array<{ activity: Activity; full: number; thin: number; delta: number }>
}

/** Below this many settled days, quarters are too small to say anything. */
export const BEST_DAYS_MIN = 12

function group(rows: DayRow[], ids: string[]): Group {
  const byBox: Record<string, number> = {}
  for (const id of ids) byBox[id] = mean(rows.map((r) => r.byBox[id] ?? 0)) ?? 0
  return {
    days: rows.length,
    minutes: mean(rows.map((r) => r.minutes)) ?? 0,
    spiritual: mean(rows.map((r) => r.spiritual)) ?? 0,
    rest: mean(rows.map((r) => r.rest)) ?? 0,
    wake: median(rows.map((r) => r.wake).filter((v): v is number => v != null)),
    bedBefore: median(rows.map((r) => r.bedBefore).filter((v): v is number => v != null)),
    bloops: rows.filter((r) => r.blooped).length,
    byBox,
  }
}

/** The fullest quarter of the days against the thinnest. */
export function bestDays(activities: Activity[], rows: DayRow[]): BestDays | null {
  const set = settledRows(rows)
  if (set.length < BEST_DAYS_MIN) return null
  const sorted = set.slice().sort((a, b) => b.minutes - a.minutes)
  const q = Math.max(3, Math.floor(set.length / 4))
  const live = activities.filter((a) => a.enabled)
  const ids = live.map((a) => a.id)
  const full = group(sorted.slice(0, q), ids)
  const thin = group(sorted.slice(-q), ids)
  const boxes = live
    .map((activity) => ({
      activity,
      full: full.byBox[activity.id] ?? 0,
      thin: thin.byBox[activity.id] ?? 0,
      delta: (full.byBox[activity.id] ?? 0) - (thin.byBox[activity.id] ?? 0),
    }))
    .filter((x) => x.full > 0 || x.thin > 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
  return { full, thin, boxes }
}

/* ───────────────────────── what moves a day ───────────────────────── */

export interface Side {
  label: string
  days: number
  minutes: number | null
  spiritual: number | null
  rest: number | null
}

export interface Influence {
  id: 'wake' | 'bed' | 'bloop' | 'ekadasi' | 'off'
  /** The question, as a person would put it. */
  question: string
  a: Side
  b: Side
  /** Both sides hold enough days to be worth comparing. */
  enough: boolean
}

/** Fewer days than this on either side, and the comparison is withheld. */
export const SIDE_MIN = 5

function side(label: string, rows: DayRow[]): Side {
  return {
    label,
    days: rows.length,
    minutes: mean(rows.map((r) => r.minutes)),
    spiritual: mean(rows.map((r) => r.spiritual)),
    rest: mean(rows.map((r) => r.rest)),
  }
}

/** Clock time for minutes that may run past midnight. */
export function clock(m: number): string {
  return fromMinutes(Math.round(m) % (24 * 60))
}

/**
 * Time given, split by what was true of the day. The wake and bed splits
 * are at the median, so each side holds about half the days and the line
 * falls where the person's own days fall.
 */
export function whatMovesADay(rows: DayRow[]): Influence[] {
  const set = settledRows(rows)
  const out: Influence[] = []

  const woke = set.filter((r) => r.wake != null)
  const wakeMid = median(woke.map((r) => r.wake!))
  if (wakeMid != null) {
    const early = woke.filter((r) => r.wake! <= wakeMid)
    const late = woke.filter((r) => r.wake! > wakeMid)
    const by = Math.max(...early.map((r) => r.wake!))
    out.push({ id: 'wake', question: 'Waking early', a: side(`Up by ${clock(by)}`, early), b: side('Up later', late), enough: false })
  }

  const slept = set.filter((r) => r.bedBefore != null)
  const bedMid = median(slept.map((r) => r.bedBefore!))
  if (bedMid != null) {
    const early = slept.filter((r) => r.bedBefore! <= bedMid)
    const late = slept.filter((r) => r.bedBefore! > bedMid)
    const by = Math.max(...early.map((r) => r.bedBefore!))
    out.push({ id: 'bed', question: 'An early night before', a: side(`In bed by ${clock(by)}`, early), b: side('Later to bed', late), enough: false })
  }

  out.push({ id: 'bloop', question: 'A bloop', a: side('Without a bloop', set.filter((r) => !r.blooped)), b: side('With a bloop', set.filter((r) => r.blooped)), enough: false })
  out.push({ id: 'ekadasi', question: 'Ekādaśī', a: side('Ekādaśī', set.filter((r) => r.ekadasi)), b: side('Other days', set.filter((r) => !r.ekadasi)), enough: false })
  out.push({ id: 'off', question: 'A non-work day', a: side('Non-work days', set.filter((r) => r.off)), b: side('Work days', set.filter((r) => !r.off)), enough: false })

  for (const x of out) x.enough = x.a.days >= SIDE_MIN && x.b.days >= SIDE_MIN
  // The comparisons that can be made first, the largest difference leading.
  const gap = (x: Influence) => (x.enough ? Math.abs((x.a.minutes ?? 0) - (x.b.minutes ?? 0)) : -1)
  return out.sort((x, y) => gap(y) - gap(x))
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
 */
export function habits(activities: Activity[], rows: DayRow[], today: string): Habit[] {
  return activities
    .filter((a) => a.enabled)
    .map((activity) => {
      const id = activity.id
      const first = rows.find((r) => (r.byBox[id] ?? 0) > 0)
      const since = first?.date ?? null
      const from = since ? rows.filter((r) => r.date >= since) : []
      let run = 0, longest = 0, done = 0, asked = 0
      // For the rate: settled days the box was asked for or done anyway.
      let window = 0, doneSettled = 0
      let lastDone: string | null = null
      const amounts: number[] = []
      for (const r of from) {
        const m = r.byBox[id] ?? 0
        if (m > 0) {
          done++
          run++
          longest = Math.max(longest, run)
          lastDone = r.date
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
        run = 0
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

/* ──────────────────── does the routine squeeze sādhana ──────────────────── */

export interface Load {
  label: string
  days: number
  /** The lightest and heaviest routine in the group. */
  from: number
  to: number
  rest: number
  spiritual: number
}

/** Fewer recorded days than this, and the thirds are too thin to read. */
export const LOAD_MIN = 9

/**
 * The recorded days from the first one with any routine time, cut into
 * thirds by how much routine they held, with the sādhana each third kept.
 * Days before any routine box was used are left out: they say nothing about
 * how a routine presses on sādhana, only that none was being recorded.
 */
export function routineLoad(rows: DayRow[]): Load[] | null {
  const first = rows.find((r) => r.rest > 0 && !r.isToday)?.date
  if (!first) return null
  const set = settledRows(rows).filter((r) => r.date >= first)
  if (set.length < LOAD_MIN) return null
  const sorted = set.slice().sort((a, b) => a.rest - b.rest)
  const cut = [0, Math.round(sorted.length / 3), Math.round((2 * sorted.length) / 3), sorted.length]
  const names = ['The lightest third', 'The middle third', 'The heaviest third']
  return names.map((label, i) => {
    const g = sorted.slice(cut[i], cut[i + 1])
    return {
      label,
      days: g.length,
      from: g[0]!.rest,
      to: g[g.length - 1]!.rest,
      rest: mean(g.map((r) => r.rest)) ?? 0,
      spiritual: mean(g.map((r) => r.spiritual)) ?? 0,
    }
  })
}
