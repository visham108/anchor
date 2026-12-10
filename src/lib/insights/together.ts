import { addDays, fromMinutes } from '../date'
import type { DayTotal } from './boxes'
import type { SadhanaRow } from './sadhana'

/** One side of a comparison, with the number of days behind it. */
export interface Arm {
  n: number
  value: number
}

export type Unit = 'percent' | 'minutes' | 'score' | 'clock'

export interface Finding {
  id: string
  name: string
  /** The claim, with both numbers in it. */
  title: string
  when: string
  otherwise: string
  unit: Unit
  a: Arm
  b: Arm
}

/** A comparison that could not be shown, and the honest reason. */
export interface Withheld {
  id: string
  name: string
  reason: string
}

/** Below this, a difference is noise. Both sides must clear it. */
export const MIN_DAYS = 5

export interface Split {
  a: Arm
  b: Arm
}

/**
 * Splits days by a condition and averages a metric on each side. Days where
 * either the condition or the metric is unknown are left out entirely, so a
 * missing input never quietly counts as a zero here.
 */
export function compareSplit<T>(
  rows: T[],
  condition: (row: T) => boolean | null,
  metric: (row: T) => number | null,
): Split {
  let aSum = 0
  let aN = 0
  let bSum = 0
  let bN = 0
  for (const row of rows) {
    const c = condition(row)
    if (c == null) continue
    const v = metric(row)
    if (v == null || Number.isNaN(v)) continue
    if (c) {
      aSum += v
      aN++
    } else {
      bSum += v
      bN++
    }
  }
  return {
    a: { n: aN, value: aN ? aSum / aN : 0 },
    b: { n: bN, value: bN ? bSum / bN : 0 },
  }
}

/**
 * The only verb in these phrases that changes with number. Everything else is
 * a past tense that reads the same either way.
 */
function plural(phrase: string): string {
  return phrase.startsWith('was ') ? `were ${phrase.slice(4)}` : phrase
}

export function enough(split: Split): boolean {
  return split.a.n >= MIN_DAYS && split.b.n >= MIN_DAYS
}

function hours(n: number): string {
  const m = Math.round(n)
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`
}

export function formatArm(value: number, unit: Unit): string {
  if (unit === 'percent') return `${Math.round(value * 100)}%`
  if (unit === 'minutes') return hours(value)
  if (unit === 'clock') return fromMinutes(Math.round(value))
  return value.toFixed(1)
}

interface Comparison {
  id: string
  name: string
  /** How the arm reads as a label beside its bar: "wrote a note". */
  when: string
  otherwise: string
  /**
   * The same two arms as verb phrases, in the singular, that complete "no day
   * in range …". A label and a sentence are not the same string: "wrote a
   * note" labels a bar, and "were wrote a note" is not English.
   */
  lacking: [string, string]
  unit: Unit
  condition: (r: SadhanaRow) => boolean | null
  metric: (r: SadhanaRow) => number | null
  phrase: (a: string, b: string) => string
}

export interface BuildInput {
  sadhana: SadhanaRow[]
  totals: DayTotal[]
  /** Dates with at least one journal entry. */
  wroteOn: Set<string>
  /** Minutes past midnight before which a wake counts as early. */
  earlyWake?: number
}

export interface Findings {
  shown: Finding[]
  withheld: Withheld[]
}

/**
 * Associations worth putting in front of someone, each stated with both sides
 * and both counts. None of these is a cause, and none is worded as one. A
 * comparison with too little behind it is not hidden — it is listed with the
 * reason, so an absence never looks like a finding of nothing.
 */
export function buildFindings({ sadhana, totals, wroteOn, earlyWake = 5 * 60 + 15 }: BuildInput): Findings {
  const rows = sadhana.filter((r) => !r.isToday && r.logged)
  const byDate = new Map(totals.map((t) => [t.date, t]))
  const early = fromMinutes(earlyWake)
  // A date holds that morning's waking and that night's bedtime, so a night
  // is followed by the next date's morning. Today's waking counts: it has
  // happened, even if the rest of today has not.
  const wakeOn = new Map(sadhana.map((r) => [r.date, r.wakeMinutes]))
  const nextWake = (date: string) => wakeOn.get(addDays(date, 1)) ?? null

  const comparisons: Comparison[] = [
    {
      id: 'early-japa',
      name: 'Waking early, and the round target',
      when: `up by ${early}`,
      otherwise: 'up later',
      lacking: [`was up by ${early}`, 'was up later'],
      unit: 'percent',
      condition: (r) => (r.wakeMinutes == null ? null : r.wakeMinutes <= earlyWake),
      metric: (r) => (r.rounds == null ? null : r.rounds >= r.roundTarget ? 1 : 0),
      phrase: (a, b) => `Japa reached its round target on ${a} of the days you were up by ${early}, and ${b} of the days you were not.`,
    },
    {
      id: 'bed-wake',
      name: 'An earlier night, and the next morning',
      when: 'in bed by 22:00',
      otherwise: 'in bed later',
      lacking: ['began by 22:00', 'began later'],
      unit: 'clock',
      condition: (r) => (r.sleepMinutes == null ? null : r.sleepMinutes <= 22 * 60),
      metric: (r) => nextWake(r.date),
      phrase: (a, b) => `You woke at ${a} on average after a night that began by 22:00, and ${b} after a later one.`,
    },
    {
      id: 'program-score',
      name: 'The morning program, and the day’s score',
      when: 'full morning program',
      otherwise: 'part or none',
      lacking: ['had the whole morning program', 'missed part of the morning program'],
      unit: 'score',
      condition: (r) => (r.score.components.morningProgram ?? 0) >= 100,
      metric: (r) => r.score.overall,
      phrase: (a, b) => `The sādhana score averaged ${a} on days the whole morning program was attended, against ${b} otherwise.`,
    },
    {
      id: 'journal-engaged',
      name: 'Writing, and time given to the boxes',
      when: 'wrote a note',
      otherwise: 'wrote nothing',
      lacking: ['carried a note', 'passed without a note'],
      unit: 'minutes',
      condition: (r) => wroteOn.has(r.date),
      metric: (r) => byDate.get(r.date)?.minutes ?? null,
      phrase: (a, b) => `You gave ${a} to the boxes on days you also wrote something, and ${b} on days you did not.`,
    },
    {
      id: 'ekadasi-immersion',
      name: 'Ekādaśī, and immersion',
      when: 'Ekādaśī',
      otherwise: 'other days',
      lacking: ['was Ekādaśī', 'was an ordinary day'],
      unit: 'percent',
      condition: (r) => r.ekadasi,
      metric: (r) => r.immersion / 100,
      phrase: (a, b) => `Immersion averaged ${a} of the day on Ekādaśī, and ${b} on every other day.`,
    },
    {
      id: 'early-hearing',
      name: 'Waking early, and hearing and reading',
      when: `up by ${early}`,
      otherwise: 'up later',
      lacking: [`was up by ${early}`, 'was up later'],
      unit: 'minutes',
      condition: (r) => (r.wakeMinutes == null ? null : r.wakeMinutes <= earlyWake),
      metric: (r) => r.hearing + r.reading,
      phrase: (a, b) => `Hearing and reading together came to ${a} on the early days and ${b} on the rest.`,
    },
    {
      id: 'bloop-score',
      name: 'A bloop, and the rest of that day',
      when: 'blooped',
      otherwise: 'did not',
      lacking: ['was blooped', 'passed without a bloop'],
      unit: 'score',
      condition: (r) => r.blooped,
      metric: (r) => r.score.overall,
      phrase: (a, b) => `The score averaged ${a} on days you blooped and ${b} on days you did not. A bloop never changes the score itself.`,
    },
  ]

  const shown: Finding[] = []
  const withheld: Withheld[] = []

  for (const c of comparisons) {
    const split = compareSplit(rows, c.condition, c.metric)
    if (enough(split)) {
      shown.push({
        id: c.id,
        name: c.name,
        title: c.phrase(formatArm(split.a.value, c.unit), formatArm(split.b.value, c.unit)),
        when: c.when,
        otherwise: c.otherwise,
        unit: c.unit,
        a: split.a,
        b: split.b,
      })
      continue
    }
    const short = split.a.n < MIN_DAYS
    const thin = short ? c.lacking[0] : c.lacking[1]
    const count = short ? split.a.n : split.b.n
    withheld.push({
      id: c.id,
      name: c.name,
      reason: count === 0
        ? `no day in range ${thin}`
        : count === 1
          ? `only one day in range ${thin}, and ${MIN_DAYS} are needed on each side`
          : `only ${count} days in range ${plural(thin)}, and ${MIN_DAYS} are needed on each side`,
    })
  }

  return { shown, withheld }
}
