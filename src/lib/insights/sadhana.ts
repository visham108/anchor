import type { Activity, Config, Day } from '../types'
import { addDays, toMinutes, fromMinutes } from '../date'
import { isTracked, japaRoundTarget, minutesReader } from '../day'
import { immersionBase, japaGiven, routineMinutes, sadhanaOfDay, spiritualBoxes } from '../sadhana/immersion'
import { scoreDay, type DayScore, type ScoreComponent } from '../sadhana/scoring'
import type { Range } from './range'
import { rangeDays } from './range'
import { bucketize, type Grain } from './trend'
import { weekday } from '../date'

export interface SadhanaRow {
  date: string
  isToday: boolean
  /** Whether anything at all was recorded on this day. */
  logged: boolean
  score: DayScore
  /** Per cent of the day, or of the hours awake, per Settings. */
  immersion: number
  /** The minutes behind that percentage. */
  immersionMinutes: number
  /** Every minute given to the routine, sādhana included, as a share of the same base. */
  totalImmersion: number
  totalMinutes: number
  /** What both immersions are a share of, in minutes. */
  base: number
  rounds: number | null
  roundTarget: number
  wakeMinutes: number | null
  /** Minutes past midnight, shifted past 24h for a night that ran over. */
  sleepMinutes: number | null
  /** The bedtime of the night before, on the same clock: the night this waking ended. */
  bedBefore: number | null
  hearing: number
  reading: number
  seva: number
  /**
   * Minutes in each practice that counts as sādhana, by box id: japa from its
   * rounds, every other spiritual box from its own minutes. Ārati and kīrtana
   * and Śloka are here though the score leaves them out.
   */
  practice: Record<string, number>
  blooped: boolean
  ekadasi: boolean
}

/**
 * Sleep before noon belongs to the night before, so 00:30 reads as 24:30 and
 * sorts after 23:00 rather than before 19:00.
 */
export function nightMinutes(sleepAt: string | null): number | null {
  const m = toMinutes(sleepAt)
  if (m == null) return null
  return m < 12 * 60 ? m + 24 * 60 : m
}

/** Nights shorter or longer than these are a slip of the pen, not a night. */
const NIGHT_MIN = 2 * 60
const NIGHT_MAX = 14 * 60

/**
 * Minutes asleep, from a bedtime (see nightMinutes) to the next morning's
 * waking. Null when either is missing, or when the two cannot be one night.
 * Every page reads a night through this, so they count the same nights.
 */
export function nightLength(bed: number | null, wake: number | null): number | null {
  if (bed == null || wake == null) return null
  const m = wake + 24 * 60 - bed
  return m >= NIGHT_MIN && m <= NIGHT_MAX ? m : null
}

/**
 * Minutes given as a share of the time they could have been given in, over
 * several days: the sums divided, not the days' percentages averaged, so a
 * short waking day weighs no more than its hours.
 */
export function shareOfBase(rows: SadhanaRow[], pick: (r: SadhanaRow) => number): number {
  const base = rows.reduce((s, r) => s + r.base, 0)
  return base > 0 ? (rows.reduce((s, r) => s + (r.logged ? pick(r) : 0), 0) / base) * 100 : 0
}

export function sadhanaSeries(
  activities: Activity[],
  dayFor: (date: string) => Day,
  config: Config,
  range: Range,
  today: string,
): SadhanaRow[] {
  const live = activities.filter((a) => a.enabled)
  const minutesOf = (day: Day) => minutesReader(live, day)
  const others = spiritualBoxes(live)

  return rangeDays(range).map((date) => {
    const day = dayFor(date)
    const get = minutesOf(day)
    const sadhana = sadhanaOfDay(day, config, get, live)
    const base = immersionBase(day, config)
    const total = routineMinutes(day, config, get, live)
    const practice: Record<string, number> = { japa: japaGiven(day, config, get, live) }
    for (const a of others) practice[a.id] = get(a.id)
    return {
      date,
      isToday: date === today,
      logged: isTracked(day),
      score: scoreDay(day, config, get),
      immersion: base > 0 ? (sadhana / base) * 100 : 0,
      immersionMinutes: sadhana,
      totalImmersion: base > 0 ? (total / base) * 100 : 0,
      totalMinutes: total,
      base,
      rounds: day.japaRounds,
      roundTarget: japaRoundTarget(day, config),
      wakeMinutes: toMinutes(day.wakeAt),
      sleepMinutes: nightMinutes(day.sleepAt),
      bedBefore: nightMinutes(dayFor(addDays(date, -1)).sleepAt),
      hearing: get('hear'),
      reading: get('read'),
      seva: get('seva'),
      practice,
      blooped: day.blooped,
      ekadasi: day.type === 'ek',
    }
  })
}

export function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export interface SadhanaSummary {
  /** Days counted: every past day in range, logged or not. */
  days: number
  loggedDays: number
  /** Means over every past day; an unlogged day counts as zero. */
  meanScore: number | null
  meanHearing: number
  meanReading: number
  meanSeva: number
  meanProgram: number
  meanImmersion: number
  /** Medians over logged days only. */
  medianWake: string | null
  medianSleep: string | null
  medianRounds: number | null
  bloopDays: number
  component: Record<ScoreComponent, number>
}

export const COMPONENTS: ScoreComponent[] = ['wake', 'sleep', 'hearing', 'reading', 'seva', 'japa', 'morningProgram']

/**
 * The old app's counting rules, kept so the numbers stay comparable: an
 * unlogged past day counts as zero in every mean, today is never counted, and
 * wake, sleep and rounds are medians over logged days only.
 */
export function sadhanaSummary(rows: SadhanaRow[]): SadhanaSummary {
  const past = rows.filter((r) => !r.isToday)
  const logged = past.filter((r) => r.logged)
  const n = past.length || 1

  const meanOf = (pick: (r: SadhanaRow) => number) => past.reduce((s, r) => s + pick(r), 0) / n

  const component = {} as Record<ScoreComponent, number>
  for (const key of COMPONENTS) {
    component[key] = meanOf((r) => (r.logged ? r.score.components[key] ?? 0 : 0))
  }

  const wake = median(logged.map((r) => r.wakeMinutes).filter((v): v is number => v != null))
  const sleep = median(logged.map((r) => r.sleepMinutes).filter((v): v is number => v != null))

  return {
    days: past.length,
    loggedDays: logged.length,
    meanScore: past.length ? meanOf((r) => (r.logged ? r.score.overall ?? 0 : 0)) : null,
    meanHearing: meanOf((r) => r.hearing),
    meanReading: meanOf((r) => r.reading),
    meanSeva: meanOf((r) => r.seva),
    meanProgram: component.morningProgram,
    meanImmersion: shareOfBase(past, (r) => r.immersionMinutes),
    medianWake: wake == null ? null : fromMinutes(wake),
    medianSleep: sleep == null ? null : fromMinutes(sleep),
    medianRounds: median(logged.map((r) => r.rounds).filter((v): v is number => v != null)),
    bloopDays: logged.filter((r) => r.blooped).length,
    component,
  }
}

/**
 * The rows a figure counts: every past day, and today only once something is
 * in it. Today is still being lived, so an empty today is not a zero.
 */
export function counted(rows: SadhanaRow[]): SadhanaRow[] {
  return rows.filter((r) => !r.isToday || r.logged)
}

/**
 * What each component adds to the day's score. The overall is the mean of the
 * components present, so each one adds its own score divided by how many were
 * present, and the parts add up to the overall exactly.
 */
export function contributions(row: SadhanaRow): Record<ScoreComponent, number> {
  const out = {} as Record<ScoreComponent, number>
  const present = COMPONENTS.filter((k) => row.score.components[k] != null)
  for (const k of COMPONENTS) {
    const v = row.score.components[k]
    out[k] = row.logged && v != null && present.length ? v / present.length : 0
  }
  return out
}

export interface SadhanaBucket {
  key: string
  days: number
  loggedDays: number
  /** Holds today, which is still being written. */
  hasToday: boolean
  /** Mean of the day scores, an unlogged day counting as zero. */
  score: number
  immersion: number
  totalImmersion: number
  /** Means over the days with rounds recorded; null when none were. */
  rounds: number | null
  roundTarget: number
  bloops: number
  contribution: Record<ScoreComponent, number>
  /** Minutes a day in each practice, an unlogged day counting as zero. */
  practice: Record<string, number>
}

/** Days rolled up into weeks, months or years, by the same rules as the summary. */
export function sadhanaBuckets(rows: SadhanaRow[], grain: Grain): SadhanaBucket[] {
  return bucketize(counted(rows), grain).map(({ key, rows: rs }) => {
    const n = rs.length || 1
    const meanOf = (pick: (r: SadhanaRow) => number) => rs.reduce((s, r) => s + pick(r), 0) / n
    const withRounds = rs.filter((r) => r.rounds != null)
    const contribution = {} as Record<ScoreComponent, number>
    const parts = rs.map(contributions)
    for (const k of COMPONENTS) contribution[k] = parts.reduce((s, p) => s + p[k], 0) / n
    const practice: Record<string, number> = {}
    for (const r of rs) {
      for (const [id, m] of Object.entries(r.practice)) practice[id] = (practice[id] ?? 0) + (r.logged ? m : 0)
    }
    for (const id of Object.keys(practice)) practice[id] = practice[id]! / n
    return {
      key,
      days: rs.length,
      loggedDays: rs.filter((r) => r.logged).length,
      hasToday: rs.some((r) => r.isToday),
      score: meanOf((r) => (r.logged ? r.score.overall ?? 0 : 0)),
      immersion: shareOfBase(rs, (r) => r.immersionMinutes),
      totalImmersion: shareOfBase(rs, (r) => r.totalMinutes),
      rounds: withRounds.length ? withRounds.reduce((s, r) => s + (r.rounds ?? 0), 0) / withRounds.length : null,
      roundTarget: meanOf((r) => r.roundTarget),
      bloops: rs.filter((r) => r.logged && r.blooped).length,
      contribution,
      practice,
    }
  })
}

/** Mean score by day of the week, Monday first, over the days counted. */
export function scoreByWeekday(rows: SadhanaRow[]): Array<{ weekday: number; score: number; days: number }> {
  const order = [1, 2, 3, 4, 5, 6, 0]
  const past = rows.filter((r) => !r.isToday)
  return order.map((w) => {
    const on = past.filter((r) => weekday(r.date) === w)
    const sum = on.reduce((s, r) => s + (r.logged ? r.score.overall ?? 0 : 0), 0)
    return { weekday: w, score: on.length ? sum / on.length : 0, days: on.length }
  })
}

export type Measure = 'average' | 'median'

export interface PeriodFigures {
  wake: number | null
  sleep: number | null
  hearing: number | null
  reading: number | null
  seva: number | null
  program: number | null
  /** Every practice's minutes, by box id, on the same terms as hearing. */
  practice: Record<string, number | null>
  rounds: number | null
  bloops: number
  bloopFree: number
  bloopRate: number | null
}

/**
 * The period at a glance, as an average or a median. The average follows the
 * old app — an unlogged past day counts as zero in the minutes — while clock
 * times and rounds are only ever read from the days that hold them. The median
 * reads the logged days throughout, which is what makes it the steadier of the
 * two when a few days went missing.
 */
export function periodFigures(rows: SadhanaRow[], measure: Measure): PeriodFigures {
  const past = rows.filter((r) => !r.isToday)
  const logged = past.filter((r) => r.logged)
  const avg = (vs: number[]) => (vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null)
  const pick = measure === 'median' ? median : avg
  const clock = (vs: Array<number | null>) => pick(vs.filter((v): v is number => v != null))
  const minutes = (f: (r: SadhanaRow) => number) =>
    measure === 'median' ? median(logged.map(f)) : past.length ? avg(past.map((r) => (r.logged ? f(r) : 0))) : null
  const bloops = logged.filter((r) => r.blooped).length
  const ids = new Set(rows.flatMap((r) => Object.keys(r.practice)))
  const practice: Record<string, number | null> = {}
  for (const id of ids) practice[id] = minutes((r) => r.practice[id] ?? 0)
  return {
    wake: clock(logged.map((r) => r.wakeMinutes)),
    sleep: clock(logged.map((r) => r.sleepMinutes)),
    hearing: minutes((r) => r.hearing),
    reading: minutes((r) => r.reading),
    seva: minutes((r) => r.seva),
    program: minutes((r) => r.score.components.morningProgram ?? 0),
    practice,
    rounds: clock(logged.map((r) => r.rounds)),
    bloops,
    bloopFree: logged.length - bloops,
    bloopRate: logged.length ? (bloops / logged.length) * 100 : null,
  }
}

/** An unbroken run of days, first and last date included. */
export interface Run {
  length: number
  from: string
  to: string
}

export interface BloopRuns {
  /** The longest stretch of logged days without a bloop. */
  longestFree: Run | null
  /** The longest stretch of bloops on consecutive days. */
  longestBloop: Run | null
  /** How long a slip usually lasts: the median length of the bloop runs. */
  typicalSlip: number | null
  /** Of the days after a bloop, the share that were bloops too, in per cent. */
  afterBloop: number | null
  /** Of the days after a day without one, the share that were bloops. */
  afterClear: number | null
}

/**
 * Runs of bloops and of days without one, over the past days in range.
 *
 * A day with no entry breaks both kinds of run: nothing is known about it, so
 * it cannot be counted as clear, and counting it as a bloop would invent one.
 * Today is left out, as everywhere in Insights, because it is not over.
 */
export function bloopRuns(rows: SadhanaRow[]): BloopRuns {
  const past = rows.filter((r) => !r.isToday)
  const runs: Array<Run & { bloop: boolean }> = []
  let open: (Run & { bloop: boolean }) | null = null
  for (const r of past) {
    if (!r.logged) {
      open = null
      continue
    }
    if (open && open.bloop === r.blooped) {
      open.length++
      open.to = r.date
    } else {
      open = { bloop: r.blooped, length: 1, from: r.date, to: r.date }
      runs.push(open)
    }
  }
  const longest = (bloop: boolean) =>
    runs.filter((x) => x.bloop === bloop).reduce<Run | null>((a, x) => (!a || x.length > a.length ? { length: x.length, from: x.from, to: x.to } : a), null)
  const slips = runs.filter((x) => x.bloop).map((x) => x.length)

  // What the next day did, after a bloop and after a clear day: two logged
  // days in a row only, so a gap is never read as either.
  let afterB = 0, afterBB = 0, afterC = 0, afterCB = 0
  for (let i = 1; i < past.length; i++) {
    const prev = past[i - 1]!, cur = past[i]!
    if (!prev.logged || !cur.logged) continue
    if (prev.blooped) { afterB++; if (cur.blooped) afterBB++ }
    else { afterC++; if (cur.blooped) afterCB++ }
  }

  return {
    longestFree: longest(false),
    longestBloop: longest(true),
    typicalSlip: median(slips),
    afterBloop: afterB ? (afterBB / afterB) * 100 : null,
    afterClear: afterC ? (afterCB / afterC) * 100 : null,
  }
}
