import type { Config, Day, DevoteeType, MorningProgram } from '../types'
import { toMinutes } from '../date'
import { japaRoundTarget } from '../day'

/**
 * Sādhana scoring, ported from the existing app's rules with one change the
 * user asked for: nothing scores above 100. Japa used to reach 125 at 17–24
 * rounds and 150 at 25+; it now reaches 100 at the day's round target and
 * rounds beyond that are reported separately as "beyond", never as more score.
 */

export const SCORE_COMPONENTS = [
  'wake',
  'sleep',
  'hearing',
  'reading',
  'seva',
  'japa',
  'morningProgram',
] as const

export type ScoreComponent = (typeof SCORE_COMPONENTS)[number]

export interface DayScore {
  /** Each component, 0–100, or null when its input is missing. */
  components: Record<ScoreComponent, number | null>
  /** Mean of the non-null components, 0–100, or null when nothing is known. */
  overall: number | null
  missing: ScoreComponent[]
  /** Rounds chanted above the day's target. Not scored; shown in gold. */
  beyondRounds: number
}

/** Picks the first tier whose ceiling the value does not exceed. */
function tier(value: number, steps: ReadonlyArray<readonly [number, number]>, fallback: number): number {
  for (const [ceiling, score] of steps) if (value <= ceiling) return score
  return fallback
}

/**
 * Wake-up time. Before 01:00 scores nothing — that is the middle of the night,
 * not an early rise.
 */
export function scoreWake(wakeAt: string | null | undefined): number | null {
  const m = toMinutes(wakeAt)
  if (m == null) return null
  if (m < 60) return 0
  return tier(m, [
    [4 * 60, 100],
    [4 * 60 + 30, 80],
    [5 * 60, 60],
    [6 * 60, 40],
    [7 * 60, 20],
  ], 0)
}

/** Time of going to bed. Anything from midnight to 18:59 scores nothing. */
export function scoreSleep(sleepAt: string | null | undefined): number | null {
  const m = toMinutes(sleepAt)
  if (m == null) return null
  if (m < 19 * 60) return 0
  return tier(m, [
    [21 * 60 + 30, 100],
    [22 * 60, 80],
    [22 * 60 + 30, 60],
    [23 * 60, 40],
    [23 * 60 + 59, 20],
  ], 0)
}

/** Hearing and reading share one scale. */
export function scoreMinutes(minutes: number | null | undefined): number | null {
  if (minutes == null || Number.isNaN(minutes)) return null
  const v = Math.max(0, Math.round(minutes))
  if (v === 0) return 0
  return tier(v, [
    [14, 20],
    [29, 40],
    [44, 60],
    [59, 80],
  ], 100)
}

const SEVA_STEPS: Record<DevoteeType, ReadonlyArray<readonly [number, number]>> = {
  temple: [[0, 0], [59, 20], [119, 40], [239, 60], [359, 80]],
  grhastha: [[0, 0], [14, 20], [29, 40], [44, 60], [59, 80]],
}

export function scoreSeva(minutes: number | null | undefined, devoteeType: DevoteeType): number | null {
  if (minutes == null || Number.isNaN(minutes)) return null
  return tier(Math.max(0, Math.round(minutes)), SEVA_STEPS[devoteeType], 100)
}

/**
 * Japa. The tiers are expressed as fractions of the day's round target, which
 * reproduces the original table exactly on a regular day (target 16: 16→100,
 * 8–15→50, 4–7→25, 1–3→10) and scales sensibly on Ekādaśī (target 25).
 */
export function scoreJapa(rounds: number | null | undefined, roundTarget: number): number | null {
  if (rounds == null || Number.isNaN(rounds)) return null
  const r = Math.max(0, Math.round(rounds))
  if (r === 0) return 0
  if (r >= roundTarget) return 100
  if (r >= roundTarget / 2) return 50
  if (r >= roundTarget / 4) return 25
  return 10
}

export function beyondRounds(rounds: number | null | undefined, roundTarget: number): number {
  if (rounds == null || Number.isNaN(rounds)) return 0
  return Math.max(0, Math.round(rounds) - roundTarget)
}

interface SectionSpec {
  key: 'mangala' | 'japaSession' | 'guruPuja' | 'bhagavatam'
  label: string
  /** Points for being there. The four add up to 100. */
  max: number
}

/**
 * The morning program's four parts and what each is worth.
 *
 * These used to be tiered by arrival time. Times were dropped at the user's
 * request, so a part is worth its full points for being there. Imported
 * history recorded attendance only, so its scores do not move.
 */
export const PROGRAM_SECTIONS: SectionSpec[] = [
  { key: 'mangala', label: 'Maṅgala Ārati', max: 50 },
  { key: 'japaSession', label: 'Japa Session', max: 15 },
  { key: 'guruPuja', label: 'Guru Pūjā', max: 20 },
  { key: 'bhagavatam', label: 'Śrīmad Bhāgavatam', max: 15 },
]

/** Points for one part: all of them for being there, none for not. */
export function scoreSection(attended: boolean, spec: SectionSpec): number {
  return attended ? spec.max : 0
}

/** The four sections summed, 0–100. */
export function scoreMorningProgram(program: MorningProgram): number {
  return PROGRAM_SECTIONS.reduce((sum, spec) => sum + scoreSection(program[spec.key], spec), 0)
}

/** Per-section breakdown, for the card that shows how the 100 was reached. */
export function programBreakdown(program: MorningProgram): Array<{ key: SectionSpec['key']; label: string; points: number; max: number }> {
  return PROGRAM_SECTIONS.map((spec) => ({
    key: spec.key,
    label: spec.label,
    points: scoreSection(program[spec.key], spec),
    max: spec.max,
  }))
}

export interface SadhanaInputs {
  wakeAt: string | null
  sleepAt: string | null
  hearingMinutes: number | null
  readingMinutes: number | null
  sevaMinutes: number | null
  japaRounds: number | null
  morningProgram: MorningProgram
  roundTarget: number
  devoteeType: DevoteeType
}

/** Scores one day. Overall is the mean of whichever components are known. */
export function scoreInputs(input: SadhanaInputs): DayScore {
  const components: Record<ScoreComponent, number | null> = {
    wake: scoreWake(input.wakeAt),
    sleep: scoreSleep(input.sleepAt),
    hearing: scoreMinutes(input.hearingMinutes),
    reading: scoreMinutes(input.readingMinutes),
    seva: scoreSeva(input.sevaMinutes, input.devoteeType),
    japa: scoreJapa(input.japaRounds, input.roundTarget),
    morningProgram: scoreMorningProgram(input.morningProgram),
  }

  const missing = SCORE_COMPONENTS.filter((k) => components[k] == null)
  const present = SCORE_COMPONENTS.map((k) => components[k]).filter((v): v is number => v != null)
  const overall = present.length ? present.reduce((a, b) => a + b, 0) / present.length : null

  return {
    components,
    overall,
    missing,
    beyondRounds: beyondRounds(input.japaRounds, input.roundTarget),
  }
}

/** Reads the inputs a day holds and scores it. */
export function scoreDay(day: Day, config: Config, minutesOf: (id: string) => number): DayScore {
  return scoreInputs({
    wakeAt: day.wakeAt,
    sleepAt: day.sleepAt,
    hearingMinutes: minutesOf('hear'),
    readingMinutes: minutesOf('read'),
    sevaMinutes: minutesOf('seva'),
    japaRounds: day.japaRounds,
    morningProgram: day.morningProgram,
    roundTarget: japaRoundTarget(day, config),
    devoteeType: config.devoteeType,
  })
}

export type BarometerTier = 'Extraordinary' | 'Excellent' | 'Good Standing' | 'Consistent' | 'Needs Improvement'

/** Rating bands, restated for a ceiling of 100. */
export function barometerTier(score: number | null): BarometerTier | null {
  if (score == null) return null
  if (score >= 100) return 'Extraordinary'
  if (score >= 90) return 'Excellent'
  if (score >= 70) return 'Good Standing'
  if (score >= 50) return 'Consistent'
  return 'Needs Improvement'
}
