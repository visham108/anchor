import { CATEGORIES, type Activity, type CategoryKey, type Config, type Day } from '../types'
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

/**
 * Every minute given to the routine: each enabled box, with japa read from its
 * rounds when they are known, so a day's japa is counted once whichever way it
 * was entered. The morning program has no minutes and adds nothing.
 *
 * Sādhana minutes are a part of this, never more than it: the boxes they come
 * from are boxes counted here too.
 */
export function routineMinutes(
  day: Day,
  config: Config,
  minutesOf: (id: string) => number,
  activities: Activity[],
): number {
  const others = activities
    .filter((a) => a.enabled && a.id !== JAPA_ID)
    .reduce((sum, a) => sum + minutesOf(a.id), 0)
  const japaOn = activities.some((a) => a.enabled && a.id === JAPA_ID)
  const japa = day.japaRounds != null
    ? day.japaRounds * config.minutesPerRound
    : japaOn ? minutesOf(JAPA_ID) : 0
  return others + japa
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

  const japaBox = ordered.find((a) => a.id === JAPA_ID)
  const sadhana: ImmersionPart[] = []
  if (day.japaRounds != null) {
    sadhana.push({ id: JAPA_ID, name: japaBox?.name ?? 'Japa', minutes: day.japaRounds * config.minutesPerRound })
  }
  for (const a of spiritualBoxes(ordered)) sadhana.push({ id: a.id, name: a.name, minutes: minutesOf(a.id) })

  // Everything else that routineMinutes counts. A japa box kept in minutes
  // with no rounds set is counted there but not in sādhana, so it sits here.
  const others = ordered.filter((a) => a.enabled && a.category !== 's')
  const strayJapa = day.japaRounds == null && japaBox?.enabled ? minutesOf(JAPA_ID) : 0
  const groups = new Map<CategoryKey, ImmersionPart[]>()
  const add = (key: CategoryKey, part: ImmersionPart) => groups.set(key, [...(groups.get(key) ?? []), part])
  if (strayJapa > 0 && japaBox) add(japaBox.category, { id: JAPA_ID, name: japaBox.name, minutes: strayJapa })
  for (const a of others) {
    if (a.id === JAPA_ID) continue
    add(a.category, { id: a.id, name: a.name, minutes: minutesOf(a.id) })
  }
  const keys = Object.keys(CATEGORIES) as CategoryKey[]
  const rest = byMinutes(
    [...groups].map(([key, parts]) => {
      const boxes = byMinutes(parts, (p) => rank.get(p.id) ?? 0)
      return { key, name: CATEGORIES[key], minutes: boxes.reduce((t, p) => t + p.minutes, 0), boxes }
    }),
    (g) => keys.indexOf(g.key),
  )
  return { sadhana: byMinutes(sadhana, (p) => rank.get(p.id) ?? 0), rest }
}
