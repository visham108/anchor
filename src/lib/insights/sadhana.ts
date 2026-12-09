import type { Activity, Config, Day } from '../types'
import { toMinutes, fromMinutes } from '../date'
import { isTracked, japaRoundTarget, mins } from '../day'
import { immersionBase, immersionInputs, immersionPct, sadhanaMinutes } from '../sadhana/immersion'
import { scoreDay, type DayScore, type ScoreComponent } from '../sadhana/scoring'
import type { Range } from './range'
import { rangeDays } from './range'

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
  rounds: number | null
  roundTarget: number
  wakeMinutes: number | null
  /** Minutes past midnight, shifted past 24h for a night that ran over. */
  sleepMinutes: number | null
  hearing: number
  reading: number
  seva: number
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

export function sadhanaSeries(
  activities: Activity[],
  dayFor: (date: string) => Day,
  config: Config,
  range: Range,
  today: string,
): SadhanaRow[] {
  const live = activities.filter((a) => a.enabled)
  const minutesOf = (day: Day) => (id: string) => {
    const a = live.find((x) => x.id === id)
    return a ? mins(a, day) : 0
  }

  return rangeDays(range).map((date) => {
    const day = dayFor(date)
    const get = minutesOf(day)
    const given = immersionInputs(day, config, get, live)
    return {
      date,
      isToday: date === today,
      logged: isTracked(day),
      score: scoreDay(day, config, get),
      immersion: immersionPct(given, immersionBase(day, config)),
      immersionMinutes: sadhanaMinutes(given),
      rounds: day.japaRounds,
      roundTarget: japaRoundTarget(day, config),
      wakeMinutes: toMinutes(day.wakeAt),
      sleepMinutes: nightMinutes(day.sleepAt),
      hearing: get('hear'),
      reading: get('read'),
      seva: get('seva'),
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
  bloopFreeRun: number
  component: Record<ScoreComponent, number>
}

const COMPONENTS: ScoreComponent[] = ['wake', 'sleep', 'hearing', 'reading', 'seva', 'japa', 'morningProgram']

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

  // The bloop-free run as it stands, counted back from the latest past day.
  let bloopFree = 0
  for (let i = past.length - 1; i >= 0; i--) {
    if (!past[i].logged) break
    if (past[i].blooped) break
    bloopFree++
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
    meanImmersion: meanOf((r) => (r.logged ? r.immersion : 0)),
    medianWake: wake == null ? null : fromMinutes(wake),
    medianSleep: sleep == null ? null : fromMinutes(sleep),
    medianRounds: median(logged.map((r) => r.rounds).filter((v): v is number => v != null)),
    bloopDays: logged.filter((r) => r.blooped).length,
    bloopFreeRun: bloopFree,
    component,
  }
}
