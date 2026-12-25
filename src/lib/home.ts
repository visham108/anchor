import { CATEGORIES, type Activity, type CategoryKey, type Config, type Day } from './types'
import { addDays, daysBetween, formatDay, fromMinutes } from './date'
import { budget, givenMinutes, isTracked, japaRoundTarget, met, minutesReader, target, toward } from './day'
import { percent } from './percent'
import { scoreDay, barometerTier, type BarometerTier } from './sadhana/scoring'
import { sadhanaShare } from './sadhana/immersion'
import { median, sadhanaSummary, type SadhanaRow } from './insights/sadhana'
import { firstHeld } from './insights/catchup'
import { dayRows, habits, type DayRow } from './insights/routine'
import { evaluateBadges, type BadgeDay, type BadgeStatus } from './sadhana/badges'
import { rangeDays, type Range } from './insights/range'
import type { VaisnavaCalendar } from './calendar'

/*
 * The figures Home leads with. Each is read over a window of days that ends
 * today, today left out as everywhere in Insights, and set against the same
 * number of days just before it.
 */

export type HomeWindow = 7 | 30 | 90

/** The window, and the same number of days just before it. */
export function windows(today: string, n: HomeWindow): { now: Range; before: Range } {
  // n past days and today; today is set aside in the figures, so both
  // stretches compare n whole days with n whole days.
  const from = addDays(today, -n)
  const beforeTo = addDays(from, -1)
  const beforeFrom = addDays(from, -n)
  return {
    now: { preset: 'custom', from, to: today, label: `the last ${n} days` },
    before: { preset: 'custom', from: beforeFrom, to: beforeTo, label: `the ${n} days before` },
  }
}

export interface Kpi {
  /** The figure now, or null when the window holds nothing to read. */
  value: number | null
  /** The same figure over the window before. */
  before: number | null
  /** Up to one point a day, oldest first; null where a day says nothing. */
  spark: Array<number | null>
}

export interface Kpis {
  /** Days the window counts: past days only. */
  days: number
  loggedDays: number
  score: Kpi & { tier: BarometerTier | null }
  /** Days the japa target was met, of the past days in the window. */
  japa: Kpi & { runNow: number }
  /** Median waking, minutes past midnight. */
  wake: Kpi
  /** Minutes a day in sādhana, an unlogged day counting as zero; its share of all time given, in per cent. */
  sadhana: Kpi & { share: number | null }
  /** Where the bloops stand now, and how many the window held. */
  bloops: { now: BloopStatus | null; inWindow: number; before: number }
}

const past = (rows: SadhanaRow[]) => rows.filter((r) => !r.isToday)
/** The japa line stops here, so a day of extra rounds does not dwarf the rest. */
export const JAPA_SPARK_CAP = 1.25

const metJapa = (r: SadhanaRow) => r.logged && r.rounds != null && r.rounds >= r.roundTarget

/** Every Home figure, from the two windows' rows and the record for the runs. */
export function kpis(now: SadhanaRow[], before: SadhanaRow[], dayFor: (date: string) => Day, config: Config, today: string): Kpis {
  const a = sadhanaSummary(now)
  const b = sadhanaSummary(before)
  const pNow = past(now)
  const pBefore = past(before)
  const wake = (rows: SadhanaRow[]) => median(rows.filter((r) => r.logged && r.wakeMinutes != null).map((r) => r.wakeMinutes!))
  const sadhanaDay = (rows: SadhanaRow[]) => (rows.length ? rows.reduce((s, r) => s + (r.logged ? r.immersionMinutes : 0), 0) / rows.length : null)
  const logged = pNow.filter((r) => r.logged)
  const given = logged.reduce((s, r) => s + r.totalMinutes, 0)
  const inSadhana = logged.reduce((s, r) => s + r.immersionMinutes, 0)
  const share = sadhanaShare(inSadhana, given)

  return {
    days: pNow.length,
    loggedDays: a.loggedDays,
    score: {
      value: a.loggedDays ? a.meanScore : null,
      before: b.loggedDays ? b.meanScore : null,
      spark: pNow.map((r) => (r.logged ? r.score.overall ?? 0 : null)),
      tier: a.loggedDays ? barometerTier(a.meanScore) : null,
    },
    japa: {
      value: a.loggedDays ? pNow.filter(metJapa).length : null,
      before: b.loggedDays ? pBefore.filter(metJapa).length : null,
      // Rounds against each day's own target, so an Ekādaśī kept in full sits
      // level with an ordinary day kept in full.
      spark: pNow.map((r) => (r.logged ? Math.min(JAPA_SPARK_CAP, (r.rounds ?? 0) / (r.roundTarget || 1)) : null)),
      runNow: japaRun(dayFor, config, today),
    },
    wake: {
      value: wake(pNow),
      before: wake(pBefore),
      spark: pNow.map((r) => (r.logged ? r.wakeMinutes : null)),
    },
    sadhana: {
      value: a.loggedDays ? sadhanaDay(pNow) : null,
      before: b.loggedDays ? sadhanaDay(pBefore) : null,
      spark: pNow.map((r) => (r.logged ? r.immersionMinutes : null)),
      share: share == null ? null : share * 100,
    },
    bloops: {
      now: bloopStatus(dayFor, today),
      inWindow: logged.filter((r) => r.blooped).length,
      before: pBefore.filter((r) => r.logged && r.blooped).length,
    },
  }
}

/** How far back the runs look; a run longer than this reads as this long. */
const RUN_LIMIT = 400

/**
 * Days in a row the japa target was met, counted back from yesterday, and
 * from today once today meets it. An unlogged day ends the run.
 */
export function japaRun(dayFor: (date: string) => Day, config: Config, today: string): number {
  const ok = (d: Day) => isTracked(d) && d.japaRounds != null && d.japaRounds >= japaRoundTarget(d, config)
  let n = ok(dayFor(today)) ? 1 : 0
  for (let i = 1; i <= RUN_LIMIT; i++) {
    if (!ok(dayFor(addDays(today, -i)))) break
    n++
  }
  return n
}

/** The date of the most recent bloop within reach, or null when there is none. */
export function lastBloop(dayFor: (date: string) => Day, today: string): string | null {
  for (let i = 0; i <= RUN_LIMIT; i++) {
    const date = addDays(today, -i)
    if (dayFor(date).blooped) return date
  }
  return null
}

/**
 * Whole days since the last bloop: 0 when today is one, 1 when it was
 * yesterday. A day left unlogged is not a bloop, so it does not end the
 * stretch. With no bloop in reach, it counts from the first day kept, and
 * with nothing kept at all there is nothing to say (null).
 */
export function bloopFreeRun(dayFor: (date: string) => Day, today: string): number | null {
  let first: number | null = null
  for (let i = 0; i <= RUN_LIMIT; i++) {
    const d = dayFor(addDays(today, -i))
    if (d.blooped) return i
    if (isTracked(d)) first = i + 1
  }
  return first
}

export interface BloopStatus {
  /** In a run of bloops that has not ended, or clear of them. */
  blooping: boolean
  /** Bloops on days in a row when blooping; otherwise whole days since the last one. */
  days: number
  /** The most recent bloop, or null when none is on record. */
  last: string | null
}

/**
 * Where the bloops stand now. Home, Catch up and the Sādhana view all read
 * this, so they never differ.
 *
 * Today is still being lived, so a run of two days or more that reached
 * yesterday is still a run until today is marked as entered without one. A
 * single bloop yesterday is one day since the last. Null with nothing kept.
 */
export function bloopStatus(dayFor: (date: string) => Day, today: string): BloopStatus | null {
  const since = bloopFreeRun(dayFor, today)
  if (since == null) return null
  const last = lastBloop(dayFor, today)
  let run = 0
  if (last) while (run < RUN_LIMIT && dayFor(addDays(last, -run)).blooped) run++
  const open = since === 0 || (since === 1 && run >= 2 && !dayFor(today).entered)
  return last && open ? { blooping: true, days: run, last } : { blooping: false, days: since, last }
}

/** When the last bloop was, in words: today, yesterday, or its date. */
export function lastBloopSaid({ blooping, last }: BloopStatus, today: string): string {
  if (!last) return 'None on record'
  if (last === today) return 'A bloop today'
  if (last === addDays(today, -1)) return blooping ? 'Up to yesterday' : 'Last one yesterday'
  return `Last one ${formatDay(last, { weekday: 'short', year: undefined })}`
}

/* ─────────────────────────── what stands out ─────────────────────────── */

export type Standout =
  | { kind: 'mover'; name: string; delta: number; now: number; isNew: boolean }
  | { kind: 'quiet'; name: string; days: number }
  | { kind: 'ekadasi'; date: string; inDays: number; name: string | null; rounds: number }

/** Below this many minutes a day, a change is noise and is not said. */
export const MOVER_MIN = 10
/** A box left this many days or more is worth a word. */
export const QUIET_MIN = 3
/** How far ahead to look for the next Ekādaśī. */
export const EKADASI_AHEAD = 45

/** At most three sentences: the biggest mover, the quietest box, the next Ekādaśī. */
export function standouts(
  activities: Activity[],
  dayFor: (date: string) => Day,
  config: Config,
  /** The overview of the same window, so a change here is the change shown there. */
  over: Overview | null,
  calendar: VaisnavaCalendar | null,
  range: Range,
  today: string,
): Standout[] {
  const out: Standout[] = []
  const now = dayRows(activities, dayFor, config, rangeDays(range), today)

  const change = over?.before == null ? [] : [...over.sadhana, ...over.routine].map((b) => ({
    activity: b.activity, now: b.perDay, delta: b.perDay - (b.before ?? 0), isNew: !b.before && b.perDay > 0,
  }))
  const mover = change.filter((b) => Math.abs(b.delta) >= MOVER_MIN).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))[0]
  if (mover) out.push({ kind: 'mover', name: mover.activity.name, delta: mover.delta, now: mover.now, isNew: mover.isNew })

  const quiet = habits(activities, now, today)
    .filter((h) => h.since && h.daysSince != null && h.daysSince >= QUIET_MIN)
    .sort((x, y) => (y.daysSince ?? 0) - (x.daysSince ?? 0))[0]
  if (quiet) out.push({ kind: 'quiet', name: quiet.activity.name, days: quiet.daysSince! })

  const ek = calendar ? (calendar.get(today) ?? calendar.next(today)) : null
  if (ek && daysBetween(today, ek.date) <= EKADASI_AHEAD) {
    out.push({ kind: 'ekadasi', date: ek.date, inDays: daysBetween(today, ek.date), name: ek.name, rounds: japaRoundTarget(dayFor(ek.date), config) })
  }
  return out
}

/* ────────────────────────────── the week ────────────────────────────── */

export interface WeekDay {
  date: string
  isToday: boolean
  logged: boolean
  score: number | null
  blooped: boolean
  ekadasi: boolean
  /** Marked by hand as having everything in. */
  entered: boolean
}

/** The last seven days, today last. */
export function weekStrip(activities: Activity[], dayFor: (date: string) => Day, config: Config, today: string): WeekDay[] {
  const live = activities.filter((a) => a.enabled)
  return Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((date) => {
    const d = dayFor(date)
    const logged = isTracked(d)
    return {
      date,
      isToday: date === today,
      logged,
      score: logged ? scoreDay(d, config, minutesReader(live, d)).overall : null,
      blooped: d.blooped,
      ekadasi: d.type === 'ek',
      entered: d.entered === true,
    }
  })
}

/* ─────────────────────────────── today ─────────────────────────────── */

export interface TodayState {
  logged: boolean
  /** Boxes asked for today, and those met. */
  asked: number
  met: number
  /** Of the time those minimums ask, the share done, as Today's ring says it. */
  pct: number
  score: number | null
  rounds: number | null
  roundTarget: number
  wakeAt: string | null
  blooped: boolean
  state: 'start' | 'continue' | 'complete'
}

export function todayState(activities: Activity[], day: Day, config: Config): TodayState {
  const live = activities.filter((a) => a.enabled)
  const asked = live.filter((a) => target(a, day, config) > 0)
  const done = asked.filter((a) => met(a, day, config)).length
  const logged = isTracked(day)
  const roundTarget = japaRoundTarget(day, config)
  return {
    logged,
    asked: asked.length,
    met: done,
    pct: asked.length ? percent(toward(live, day, config), budget(live, day, config)) : 100,
    score: logged ? scoreDay(day, config, minutesReader(live, day)).overall : null,
    rounds: day.japaRounds,
    roundTarget,
    wakeAt: day.wakeAt,
    blooped: day.blooped,
    state: !logged ? 'start' : asked.length > 0 && done === asked.length ? 'complete' : 'continue',
  }
}

/* ─────────────────────────────── seals ─────────────────────────────── */

/**
 * The seals nearest to being won: a run under way, closest to its length
 * first. When nothing is under way, the live ones, so a kept seal is seen.
 */
export function sealsInReach(history: BadgeDay[], config: Config, today: string, limit = 3): BadgeStatus[] {
  const all = evaluateBadges(history, config, today)
  const going = all
    .filter((s) => s.currentRun > 0 && s.currentRun < s.def.days && daysBetween(history[history.length - 1]?.date ?? today, today) <= 2)
    .sort((x, y) => y.currentRun / y.def.days - x.currentRun / x.def.days)
  if (going.length) return going.slice(0, limit)
  return all.filter((s) => s.active).slice(0, limit)
}

/* ───────────────────────── where the day goes ──────────────────────── */

export interface BoxFigure {
  activity: Activity
  /** Minutes a day, over every past day from the first it ever held time. */
  perDay: number
  before: number | null
  /** The minimum, on average over the days it was asked. */
  minimum: number
  /** Days the minimum was met, of the days it was asked. */
  metDays: number
  askedDays: number
  /** The first day it ever held time. */
  since: string | null
}

export interface CategoryFigure {
  key: CategoryKey
  name: string
  perDay: number
  before: number | null
}

export interface Overview {
  /** Past days in the window, and how many of them were filled in. */
  days: number
  filled: number
  /** Everything given, a day, with time done in two boxes at once counted once. */
  perDay: number
  /** That shared time, a day: the categories below add up to this much more. */
  shared: number
  before: number | null
  categories: CategoryFigure[]
  sadhana: BoxFigure[]
  routine: BoxFigure[]
  /** A box shown began part-way through, so its row can read higher than its category. */
  begunLater: boolean
  /** Hours slept, as minutes: the middle night. */
  sleep: number | null
  sleepBefore: number | null
  /** Of every minimum asked, the share met (per cent). */
  metShare: number | null
}

/** Nights shorter or longer than these are a slip of the pen, not a night. */
const NIGHT_MIN = 2 * 60
const NIGHT_MAX = 14 * 60

function slept(r: DayRow): number | null {
  if (r.wake == null || r.bedBefore == null) return null
  const m = r.wake + 24 * 60 - r.bedBefore
  return m >= NIGHT_MIN && m <= NIGHT_MAX ? m : null
}

/**
 * How an average day is spent over the window, and the stretch before.
 *
 * One rule for the whole page: every past day counts, and a day not filled in
 * counts as nothing given, exactly as the Immersion card and the score read
 * it. So the time given and the sādhana here are the same figures as there.
 * A box is averaged, and asked for, from the first day it ever held time, as
 * in Catch up: a box begun last week is not judged by the weeks before it.
 */
export function overview(
  activities: Activity[],
  stored: Record<string, Day>,
  dayFor: (date: string) => Day,
  config: Config,
  range: { now: Range; before: Range },
  today: string,
): Overview | null {
  const live = activities.filter((a) => a.enabled)
  const over = (r: Range) => dayRows(activities, dayFor, config, rangeDays(r), today).filter((x) => !x.isToday)
  const now = over(range.now)
  const before = over(range.before)
  const filled = now.filter((r) => r.tracked).length
  if (!filled) return null
  const hadBefore = before.some((r) => r.tracked)
  const avg = (xs: number[]) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null)
  const since = new Map(live.map((a) => [a.id, firstHeld(a, stored, config, today)]))
  const from = (rs: DayRow[], a: Activity) => {
    const first = since.get(a.id)
    return first ? rs.filter((r) => r.date >= first) : []
  }

  let asked = 0
  let kept = 0
  const boxes: BoxFigure[] = live.map((a) => {
    const rs = from(now, a)
    let minimum = 0
    let metDays = 0
    let askedDays = 0
    for (const r of rs) {
      const day = dayFor(r.date)
      const t = target(a, day, config)
      if (!t) continue
      minimum += t
      askedDays++
      if (givenMinutes(a, day, config) >= t) metDays++
    }
    asked += askedDays
    kept += metDays
    return {
      activity: a,
      perDay: avg(rs.map((r) => r.byBox[a.id] ?? 0)) ?? 0,
      before: hadBefore ? avg(from(before, a).map((r) => r.byBox[a.id] ?? 0)) : null,
      minimum: askedDays ? minimum / askedDays : 0,
      metDays,
      askedDays,
      since: since.get(a.id) ?? null,
    }
  })
  // A box neither used nor asked for in the window says nothing here.
  const shown = boxes.filter((b) => b.perDay > 0 || b.askedDays > 0).sort((x, y) => y.perDay - x.perDay)

  const inCategory = (rs: DayRow[], key: CategoryKey) =>
    avg(rs.map((r) => live.reduce((t, a) => t + (a.category === key ? r.byBox[a.id] ?? 0 : 0), 0))) ?? 0
  const categories = (Object.keys(CATEGORIES) as CategoryKey[])
    .map((key) => ({
      key,
      name: CATEGORIES[key],
      perDay: inCategory(now, key),
      // Nothing in it had begun by then: it is new, not up from nothing.
      before: hadBefore && boxes.some((b) => b.activity.category === key && b.before != null) ? inCategory(before, key) : null,
    }))
    .filter((c) => c.perDay > 0)
  const sleeps = (rs: DayRow[]) => median(rs.map(slept).filter((m): m is number => m != null))

  return {
    days: now.length,
    filled,
    perDay: avg(now.map((r) => r.minutes)) ?? 0,
    shared: avg(now.map((r) => r.shared)) ?? 0,
    before: hadBefore ? avg(before.map((r) => r.minutes)) : null,
    categories,
    sadhana: shown.filter((b) => b.activity.category === 's'),
    routine: shown.filter((b) => b.activity.category !== 's'),
    begunLater: shown.some((b) => b.since != null && b.since > now[0]!.date),
    sleep: sleeps(now),
    sleepBefore: sleeps(before),
    metShare: asked ? (kept / asked) * 100 : null,
  }
}

/* ─────────────────────────────── words ─────────────────────────────── */

export function clockOf(m: number | null): string {
  return m == null ? '—' : fromMinutes(Math.round(m) % 1440)
}


/** Immersion over a window: the average day, and each day for the chart. */
export interface ImmersionWindow {
  /** Average shares of the base over the past days, an unlogged day as zero. Null with nothing logged. */
  avg: { total: number; sadhana: number; rest: number; minutes: number } | null
  before: { total: number; sadhana: number; rest: number } | null
  days: Array<{ date: string; logged: boolean; sadhanaPct: number; restPct: number }>
}

/**
 * Total immersion and its two parts, sādhana and the rest, over the window's
 * past days — read the way the "Sādhana a day" figure is, an unlogged day
 * counting as nothing — and the window day by day, today included.
 */
export function immersionWindow(now: SadhanaRow[], before: SadhanaRow[]): ImmersionWindow {
  const mean = (rows: SadhanaRow[]) => {
    const ps = past(rows)
    if (!ps.some((r) => r.logged) || !ps.length) return null
    const at = (pick: (r: SadhanaRow) => number) => ps.reduce((s, r) => s + (r.logged ? pick(r) : 0), 0) / ps.length
    const total = at((r) => Math.max(r.totalImmersion, r.immersion))
    const sadhana = at((r) => r.immersion)
    return { total, sadhana, rest: Math.max(0, total - sadhana), minutes: at((r) => Math.max(r.totalMinutes, r.immersionMinutes)) }
  }
  const a = mean(now)
  const b = mean(before)
  return {
    avg: a,
    before: b && { total: b.total, sadhana: b.sadhana, rest: b.rest },
    days: now.map((r) => ({
      date: r.date,
      logged: r.logged,
      sadhanaPct: r.logged ? r.immersion : 0,
      restPct: r.logged ? Math.max(0, r.totalImmersion - r.immersion) : 0,
    })),
  }
}
