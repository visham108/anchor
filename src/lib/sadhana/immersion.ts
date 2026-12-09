import type { Activity, Config, Day } from '../types'
import { toMinutes } from '../date'

/** Japa is counted from its rounds, so its box must not be counted again. */
const JAPA_ID = 'japa'

/**
 * The boxes whose minutes are sādhana: every spiritual box except japa, whose
 * time comes from its round count instead.
 *
 * Reading the category rather than a fixed list of ids means a spiritual box
 * added later — another kīrtana, another kind of hearing — counts towards
 * immersion from the day it is made, without anyone remembering to come here.
 */
export function spiritualBoxes(activities: Activity[]): Activity[] {
  return activities.filter((a) => a.enabled && a.category === 's' && a.id !== JAPA_ID)
}

/** Those boxes' minutes on a day. */
export function spiritualMinutes(activities: Activity[], minutesOf: (id: string) => number): number {
  return spiritualBoxes(activities).reduce((sum, a) => sum + minutesOf(a.id), 0)
}

/**
 * What immersion is made of: japa, from its rounds, and every other spiritual
 * box, from its minutes.
 *
 * The morning program is left out on purpose. Its parts are scored, and the
 * time spent there is kept as a record, but neither is immersion: the japa
 * chanted during the program is already counted by the round, so adding the
 * program's time as well would count that time twice. Ticking Maṅgala Ārati
 * fills the Ārati box (see withProgram), and that box counts like any other.
 */
export interface ImmersionInputs {
  japaRounds: number | null
  /** Every spiritual box but japa, added up — see spiritualMinutes. */
  spiritualMinutes: number
  minutesPerRound: number
}

/** Total minutes spent directly in sādhana on a day. */
export function sadhanaMinutes(input: ImmersionInputs): number {
  const japa = (input.japaRounds ?? 0) * input.minutesPerRound
  return japa + input.spiritualMinutes
}

export const MINUTES_IN_DAY = 1440

/** Minutes awake, wake → bed, safe across midnight. Null if either is unset. */
export function wakingMinutes(day: Day): number | null {
  const wake = toMinutes(day.wakeAt)
  const sleep = toMinutes(day.sleepAt)
  if (wake == null || sleep == null) return null
  const span = sleep >= wake ? sleep - wake : MINUTES_IN_DAY - wake + sleep
  return span > 0 ? span : null
}

/**
 * What immersion is a share of. The full 24 hours by default, which is what
 * the previous app used; Settings can make it the hours awake instead, and a
 * day without both times falls back to the full day.
 */
export function immersionBase(day: Day, config: Config): number {
  return config.immersionBasis === 'waking' ? (wakingMinutes(day) ?? MINUTES_IN_DAY) : MINUTES_IN_DAY
}

/** Percentage of the base given to sādhana. */
export function immersionPct(input: ImmersionInputs, denominator: number = MINUTES_IN_DAY): number {
  if (denominator <= 0) return 0
  return (sadhanaMinutes(input) / denominator) * 100
}

/** A day's inputs, read the one way both Today and Insights read them. */
export function immersionInputs(
  day: Day,
  config: Config,
  minutesOf: (id: string) => number,
  activities: Activity[],
): ImmersionInputs {
  return {
    japaRounds: day.japaRounds,
    spiritualMinutes: spiritualMinutes(activities, minutesOf),
    minutesPerRound: config.minutesPerRound,
  }
}

export function immersionForDay(
  day: Day,
  config: Config,
  minutesOf: (id: string) => number,
  activities: Activity[],
): number {
  return immersionPct(immersionInputs(day, config, minutesOf, activities), immersionBase(day, config))
}
