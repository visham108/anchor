import { CATEGORIES, type Activity, type CategoryKey, type Config, type Day } from '../types'
import { toMinutes } from '../date'
import { minutesReader, toward } from '../day'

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

/** A day's inputs, read the one way both Today and Insights read them. */
export function immersionInputs(
  day: Day,
  config: Config,
  minutesOf: (id: string) => number,
  activities: Activity[],
): ImmersionInputs {
  return {
    japaRounds: day.japaRounds,
    // Japa kept in minutes, with no rounds entered, is japa all the same.
    spiritualMinutes: spiritualMinutes(activities, minutesOf)
      + (day.japaRounds == null ? japaGiven(day, config, minutesOf, activities) : 0),
    minutesPerRound: config.minutesPerRound,
  }
}

/** Japa's minutes on a day: from its rounds when they are known, else from its box. */
export function japaGiven(day: Day, config: Config, minutesOf: (id: string) => number, activities: Activity[]): number {
  if (day.japaRounds != null) return day.japaRounds * config.minutesPerRound
  return activities.some((a) => a.enabled && a.id === JAPA_ID) ? minutesOf(JAPA_ID) : 0
}

/**
 * Each counted box and its minutes, read the one way every total reads them:
 * each enabled box, with japa from its rounds when they are known, so a day's
 * japa is counted once whichever way it was entered. The morning program has
 * no minutes and adds nothing.
 */
export function boxMinutes(
  day: Day,
  config: Config,
  minutesOf: (id: string) => number,
  activities: Activity[],
): Array<{ id: string; minutes: number }> {
  const out = activities
    .filter((a) => a.enabled && a.id !== JAPA_ID)
    .map((a) => ({ id: a.id, minutes: minutesOf(a.id) }))
  out.push({ id: JAPA_ID, minutes: japaGiven(day, config, minutesOf, activities) })
  return out.filter((b) => b.minutes > 0)
}

/** How much of a box's minutes were marked as done alongside another: never more than the box holds. */
export function parallelPart(day: Day, id: string, minutes: number): number {
  const p = day.parallel?.[id]
  if (p == null || minutes <= 0) return 0
  return p === 'all' ? minutes : Math.min(minutes, Math.round(p / 60))
}

/**
 * Minutes that two boxes shared: the hearing done during the gym. Each such
 * minute is in two boxes, so the time given counts it once.
 *
 * It can never take the day below its largest box, since the shared time has
 * to have been spent inside something else that was kept: marking every box
 * "in parallel" still leaves the longest one standing.
 */
export function overlapMinutes(
  day: Day,
  config: Config,
  minutesOf: (id: string) => number,
  activities: Activity[],
): number {
  const boxes = boxMinutes(day, config, minutesOf, activities)
  if (boxes.length < 2) return 0
  const sum = boxes.reduce((t, b) => t + b.minutes, 0)
  const largest = Math.max(...boxes.map((b) => b.minutes))
  const marked = boxes.reduce((t, b) => t + parallelPart(day, b.id, b.minutes), 0)
  return Math.min(marked, sum - largest)
}

/**
 * The time given: every counted box (see boxMinutes), with time spent in two
 * boxes at once counted once (see overlapMinutes).
 *
 * Sādhana is a part of this, never more than it (see sadhanaOfDay).
 */
export function routineMinutes(
  day: Day,
  config: Config,
  minutesOf: (id: string) => number,
  activities: Activity[],
): number {
  const sum = boxMinutes(day, config, minutesOf, activities).reduce((t, b) => t + b.minutes, 0)
  return sum - overlapMinutes(day, config, minutesOf, activities)
}

/**
 * The day's sādhana, as every page counts it: japa and every other spiritual
 * box in full, also when done alongside the gym or work. Two spiritual boxes
 * done at once are still one stretch of time, so it is never more than the
 * time given.
 */
export function sadhanaOfDay(
  day: Day,
  config: Config,
  minutesOf: (id: string) => number,
  activities: Activity[],
): number {
  return Math.min(
    sadhanaMinutes(immersionInputs(day, config, minutesOf, activities)),
    routineMinutes(day, config, minutesOf, activities),
  )
}

/**
 * The time given on a day, and how much of it went beyond the minimums, for
 * the line and the rings alike. What is beyond is all that did not go toward
 * a minimum, boxes resting that day included. Shared time comes out of it,
 * since each box still meets its minimum with all of its own minutes.
 */
export function dayGiven(activities: Activity[], day: Day, config: Config): { given: number; beyond: number } {
  const given = routineMinutes(day, config, minutesReader(activities, day), activities)
  return { given, beyond: Math.max(0, given - toward(activities, day, config)) }
}

/** What share of the time given was sādhana, 0–1, or null when nothing was given. */
export function sadhanaShare(sadhana: number, total: number): number | null {
  if (!(total > 0)) return null
  return Math.min(1, Math.max(0, sadhana / total))
}

/** A day's immersion in its two parts, each a percentage of the same base. */
export interface ImmersionSplit {
  totalPct: number
  sadhanaPct: number
  restPct: number
  totalMinutes: number
  sadhanaMinutes: number
  /** Time given outside sādhana: every other box. */
  restMinutes: number
  /** Sādhana's share of the time given, 0–1, or null when nothing was given. */
  share: number | null
}

/**
 * Total immersion split into sādhana and the rest. Sādhana is a part of the
 * total, so the rest is what is left of it, never below nothing.
 */
export function immersionSplit(sadhana: number, total: number, base: number): ImmersionSplit {
  const s = Math.max(0, sadhana)
  const t = Math.max(s, total)
  const rest = t - s
  const pct = (m: number) => (base > 0 ? (m / base) * 100 : 0)
  return {
    totalPct: pct(t),
    sadhanaPct: pct(s),
    restPct: pct(rest),
    totalMinutes: t,
    sadhanaMinutes: s,
    restMinutes: rest,
    share: sadhanaShare(s, t),
  }
}

/** One box's minutes in the breakdown. */
export interface ImmersionPart {
  id: string
  name: string
  minutes: number
  /** Of those minutes, how many were done alongside another box. */
  parallel: number
}

/** A category's minutes in the rest, with the boxes they came from. */
export interface ImmersionGroup {
  key: CategoryKey
  name: string
  minutes: number
  boxes: ImmersionPart[]
}

/** What the time given was made of: sādhana practice by practice, the rest by category. */
export interface ImmersionParts {
  sadhana: ImmersionPart[]
  rest: ImmersionGroup[]
  /** Minutes held by two boxes at once, counted once in the time given (see overlapMinutes). */
  overlap: number
}

/**
 * The time given, broken down. Counted exactly as sadhanaMinutes and
 * routineMinutes count it, so the parts add up to those totals: japa from its
 * rounds, every other spiritual box from its minutes, and every other enabled
 * box under its category. Only parts with minutes are kept, largest first, the
 * box order breaking ties.
 */
export function immersionParts(
  day: Day,
  config: Config,
  minutesOf: (id: string) => number,
  activities: Activity[],
): ImmersionParts {
  const ordered = [...activities].sort((a, b) => a.position - b.position)
  const rank = new Map(ordered.map((a, i) => [a.id, i]))
  const byMinutes = <T extends { id?: string; key?: string; minutes: number }>(xs: T[], order: (x: T) => number) =>
    xs.filter((x) => x.minutes > 0).sort((a, b) => b.minutes - a.minutes || order(a) - order(b))

  const part = (id: string, name: string, minutes: number): ImmersionPart =>
    ({ id, name, minutes, parallel: parallelPart(day, id, minutes) })
  const japaBox = ordered.find((a) => a.id === JAPA_ID)
  const sadhana: ImmersionPart[] = []
  sadhana.push(part(JAPA_ID, japaBox?.name ?? 'Japa', japaGiven(day, config, minutesOf, activities)))
  for (const a of spiritualBoxes(ordered)) sadhana.push(part(a.id, a.name, minutesOf(a.id)))

  // Everything else that routineMinutes counts.
  const others = ordered.filter((a) => a.enabled && a.category !== 's')
  const groups = new Map<CategoryKey, ImmersionPart[]>()
  const add = (key: CategoryKey, part: ImmersionPart) => groups.set(key, [...(groups.get(key) ?? []), part])
  for (const a of others) {
    if (a.id === JAPA_ID) continue
    add(a.category, part(a.id, a.name, minutesOf(a.id)))
  }
  const keys = Object.keys(CATEGORIES) as CategoryKey[]
  const rest = byMinutes(
    [...groups].map(([key, parts]) => {
      const boxes = byMinutes(parts, (p) => rank.get(p.id) ?? 0)
      return { key, name: CATEGORIES[key], minutes: boxes.reduce((t, p) => t + p.minutes, 0), boxes }
    }),
    (g) => keys.indexOf(g.key),
  )
  return { sadhana: byMinutes(sadhana, (p) => rank.get(p.id) ?? 0), rest, overlap: overlapMinutes(day, config, minutesOf, activities) }
}
