import type { Activity, Config, Day, MorningProgram } from '../types'
import { toMinutes } from '../date'

/** Minutes the morning program contributes to immersion. */
export const PROGRAM_IMMERSION_MINUTES = { mangala: 45, guruPuja: 45 } as const

/** Japa is counted from its rounds, so its box must not be counted again. */
const JAPA_ID = 'japa'
/** The box that records ārati and kīrtana time; see programMinutes. */
export const ARATI_ID = 'arati'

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
 * What the morning program adds that no box has already recorded.
 *
 * When you give the program's total, that is the time, less the ārati the
 * Ārati box already holds for the same morning: ticking Maṅgala Ārati puts
 * the ārati's length in that box, and counting it in both places would count
 * it twice. Only up to the ārati's length is taken off, so an evening kīrtana
 * logged in the same box still counts in full.
 *
 * With no total, the old app's estimates stand, so imported history and new
 * days sit on one trend line. The japa session and Bhāgavatam class are left
 * out of them: their time is counted through japa rounds and hearing minutes.
 * Guru Pūjā has no box, so its time is counted here. Maṅgala Ārati does have
 * one, so attending is worth its 45 minutes only insofar as the box has not
 * already recorded them. Someone who attends and logs an hour of kīrtana
 * gets the hour, not the hour and three quarters.
 */
export function programMinutes(
  program: MorningProgram,
  aratiMinutes = 0,
  aratiLength: number = PROGRAM_IMMERSION_MINUTES.mangala,
): number {
  const box = Math.max(0, aratiMinutes)
  if (program.minutes != null && program.minutes > 0) {
    const aratiInBox = program.mangala ? Math.min(box, Math.max(0, aratiLength)) : 0
    return Math.max(0, program.minutes - aratiInBox)
  }
  const guruPuja = program.guruPuja ? PROGRAM_IMMERSION_MINUTES.guruPuja : 0
  const mangala = program.mangala ? Math.max(0, PROGRAM_IMMERSION_MINUTES.mangala - box) : 0
  return guruPuja + mangala
}

export interface ImmersionInputs {
  japaRounds: number | null
  /** Every spiritual box but japa, added up — see spiritualMinutes. */
  spiritualMinutes: number
  /** Of those, the Ārati box alone, which the morning program needs to know. */
  aratiMinutes: number
  morningProgram: MorningProgram
  minutesPerRound: number
  /** How long the ārati runs; see programMinutes. Defaults to 45. */
  aratiLength?: number
}

/** Total minutes spent directly in sādhana on a day. */
export function sadhanaMinutes(input: ImmersionInputs): number {
  const japa = (input.japaRounds ?? 0) * input.minutesPerRound
  return japa + input.spiritualMinutes + programMinutes(input.morningProgram, input.aratiMinutes, input.aratiLength)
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

export function immersionForDay(
  day: Day,
  config: Config,
  minutesOf: (id: string) => number,
  activities: Activity[],
): number {
  const input: ImmersionInputs = {
    japaRounds: day.japaRounds,
    spiritualMinutes: spiritualMinutes(activities, minutesOf),
    aratiMinutes: minutesOf(ARATI_ID),
    morningProgram: day.morningProgram,
    minutesPerRound: config.minutesPerRound,
    aratiLength: config.aratiMinutes,
  }
  const denom = config.immersionBasis === 'waking' ? (wakingMinutes(day) ?? MINUTES_IN_DAY) : MINUTES_IN_DAY
  return immersionPct(input, denom)
}
