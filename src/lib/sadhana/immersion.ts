import type { Config, Day, MorningProgram } from '../types'
import { toMinutes } from '../date'

/** Minutes the morning program contributes to immersion. */
export const PROGRAM_IMMERSION_MINUTES = { mangala: 45, guruPuja: 45 } as const

/**
 * The japa session and Bhāgavatam class are deliberately left out: their time
 * is already counted through japa rounds and hearing minutes respectively, and
 * adding them again would double-count.
 */
export function programMinutes(program: MorningProgram): number {
  return (
    (program.mangala ? PROGRAM_IMMERSION_MINUTES.mangala : 0) +
    (program.guruPuja ? PROGRAM_IMMERSION_MINUTES.guruPuja : 0)
  )
}

export interface ImmersionInputs {
  japaRounds: number | null
  hearingMinutes: number
  readingMinutes: number
  sevaMinutes: number
  morningProgram: MorningProgram
  minutesPerRound: number
}

/** Total minutes spent directly in sādhana on a day. */
export function sadhanaMinutes(input: ImmersionInputs): number {
  const japa = (input.japaRounds ?? 0) * input.minutesPerRound
  return japa + input.hearingMinutes + input.readingMinutes + input.sevaMinutes + programMinutes(input.morningProgram)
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
 * Percentage of the day given to sādhana. The denominator is the full 24 hours
 * by default, which is what the previous app used — keeping it means imported
 * history and new entries sit on one continuous trend line.
 */
export function immersionPct(input: ImmersionInputs, denominator: number = MINUTES_IN_DAY): number {
  if (denominator <= 0) return 0
  return (sadhanaMinutes(input) / denominator) * 100
}

export function immersionForDay(day: Day, config: Config, minutesOf: (id: string) => number): number {
  const input: ImmersionInputs = {
    japaRounds: day.japaRounds,
    hearingMinutes: minutesOf('hear'),
    readingMinutes: minutesOf('read'),
    sevaMinutes: minutesOf('seva'),
    morningProgram: day.morningProgram,
    minutesPerRound: config.minutesPerRound,
  }
  const denom = config.immersionBasis === 'waking' ? (wakingMinutes(day) ?? MINUTES_IN_DAY) : MINUTES_IN_DAY
  return immersionPct(input, denom)
}
