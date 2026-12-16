/* The one-line summaries a folded card on Today shows in its header, so the
   page reads as the day it records before anything is opened. */
import type { Config, Day, MorningProgram } from '../types'
import { hm, isTime } from '../date'
import { japaRoundTarget } from '../day'
import { programBreakdown } from './scoring'

/** Where the rounds stand against the day's target. */
export function japaStatus(day: Day, config: Config): string {
  const goal = japaRoundTarget(day, config)
  const rounds = day.japaRounds ?? 0
  const beyond = Math.max(0, rounds - goal)
  if (day.japaRounds == null) return `Full marks at ${goal}`
  if (beyond > 0) return `Full marks, and ${beyond} beyond`
  if (rounds >= goal) return 'Full marks'
  return `${goal - rounds} to go of ${goal}`
}

/** The rounds as a folded card says them: what was chanted, then the status. */
export function japaSummary(day: Day, config: Config, usual?: number | null): string {
  if (day.japaRounds == null) return usual ? `Not recorded yet, usually ${usual}` : 'Not recorded yet'
  const goal = japaRoundTarget(day, config)
  const n = day.japaRounds
  return n >= goal ? `${n} ${n === 1 ? 'round' : 'rounds'}, ${japaStatus(day, config).toLowerCase()}` : `${n} of ${goal} rounds`
}

/** "Woke 04:35, in bed 21:50", with whichever half is known. */
export function wakeBedSummary(
  wakeAt: unknown,
  sleepAt: unknown,
  usual?: { wake: string | null; bed: string | null },
): string {
  const woke = isTime(wakeAt) ? `Woke ${wakeAt}` : null
  const bed = isTime(sleepAt) ? `in bed ${sleepAt}` : null
  if (woke && bed) return `${woke}, ${bed}`
  if (woke) return woke
  if (bed) return `In bed ${sleepAt}`
  if (usual?.wake && usual.bed) return `Not recorded yet, usually up ${usual.wake}, in bed ${usual.bed}`
  if (usual?.wake) return `Not recorded yet, usually up ${usual.wake}`
  if (usual?.bed) return `Not recorded yet, usually in bed ${usual.bed}`
  return 'Not recorded yet'
}

/** The morning program's points, and the bloop when it is marked. */
export function programSummary(program: MorningProgram, blooped: boolean): string {
  const got = programBreakdown(program).reduce((s, r) => s + r.points, 0)
  return `${got} of 100 points${blooped ? ', bloop marked' : ''}`
}

/** The day's score and its sādhana immersion. */
export function scoreSummary(overall: number | null, immersion: number): string {
  if (overall == null && immersion <= 0) return 'Nothing recorded yet'
  const parts = [
    overall == null ? null : `Score ${overall.toFixed(1)}`,
    immersion > 0 ? `sādhana immersion ${immersion.toFixed(1)}%` : null,
  ].filter(Boolean) as string[]
  const s = parts.join(', ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * A folded group of boxes: everything given in it first, then where its
 * minimums stand. What was given past a minimum counts in the total, so an
 * hour at the gym against a 45-minute minimum reads as the hour it was.
 */
export function groupSummary({ given, got, want }: { given: number; got: number; want: number }): string {
  if (want === 0) return given > 0 ? `${hm(given)} given, resting today` : 'Resting today'
  if (got >= want) return `${hm(given)} given, every minimum met`
  return `${hm(given)} given, ${hm(want - got)} still open`
}
