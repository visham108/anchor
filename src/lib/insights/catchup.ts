import type { Activity, Config, Day } from '../types'
import { addDays, daysBetween, hm } from '../date'
import { givenMinutes as given, isOffDay, target } from '../day'
import { plural } from '../plural'
import { GYM_ID } from './gym'
import { rangeDays, resolveRange, settledDays, type Range } from './range'
import { windowBefore } from './routine'

/**
 * What each box was asked for against the time it was given, and what
 * today can do about the difference.
 *
 * The rules, in one place:
 * - A day asks a box for that day's own minimum. A resting day asks nothing.
 * - Only days that are over count, from the first day the box ever held time.
 *   A day with nothing recorded counts as nothing done, as in the Sādhana lens.
 * - The range is taken as a whole: all the time given, set against all that
 *   was asked. A long day covers a missed one in the same box.
 */

type DayLookup = (date: string) => Day

export interface BoxLedger {
  activity: Activity
  askedDays: number
  /** Days at the minimum, and days without any. */
  metDays: number
  missedDays: number
  /** Minutes over the whole range: what was asked, all that was given, and what is missing. */
  asked: number
  given: number
  short: number
  /** The time given as a share of what was asked, and the same in the window before. */
  share: number | null
  shareBefore: number | null
  /** Days in a row without any, up to the last day counted and however far back they go; resting days pass by. */
  missedInARow: number
  /** Untouched for LAPSED_DAYS as today began. Starting again today does not bring extra time with it. */
  lapsed: boolean
}

/** A hundred hours, past which the minutes say nothing and only take up room. */
const LONG = 100 * 60

/**
 * A box's three times as they are read together: to the minute, or in whole
 * hours once there are a hundred of them. What is short is then the difference
 * of the two hours shown, so the three always add up; under an hour it keeps its minutes.
 */
export function ledgerTimes(l: { given: number; asked: number; short: number }): { given: string; asked: string; short: string } {
  if (Math.max(l.given, l.asked) < LONG) return { given: hm(l.given), asked: hm(l.asked), short: hm(l.short) }
  const given = Math.round(l.given / 60), asked = Math.round(l.asked / 60)
  const h = (n: number) => `${n.toLocaleString('en-IN')}h`
  return { given: h(given), asked: h(asked), short: l.short < 60 || asked <= given ? hm(l.short) : h(asked - given) }
}

/** The first day a box ever held time, or null if it never has: what is asked of it is counted from here. */
export function firstHeld(a: Activity, stored: Record<string, Day>, config: Config, today: string): string | null {
  let first: string | null = null
  for (const [date, day] of Object.entries(stored)) {
    if (date <= today && (!first || date < first) && given(a, day, config) > 0) first = date
  }
  return first
}

/** A box over some days: its asks, and all the time in it. */
function total(a: Activity, dates: string[], dayFor: DayLookup, config: Config) {
  let asked = 0, sum = 0, askedDays = 0, metDays = 0, missedDays = 0
  for (const date of dates) {
    const day = dayFor(date)
    const t = target(a, day, config)
    const m = given(a, day, config)
    asked += t
    sum += m
    if (!t) continue
    askedDays++
    if (m >= t) metDays++
    if (m <= 0) missedDays++
  }
  return { asked, given: sum, askedDays, metDays, missedDays, share: asked ? (sum / asked) * 100 : null }
}

/** Asked-for days without any, counted back from a day: a run does not stop where the range does. */
function missedRun(a: Activity, end: string, since: string, dayFor: DayLookup, config: Config): number {
  let run = 0
  for (let d = end; d >= since; d = addDays(d, -1)) {
    const day = dayFor(d)
    if (given(a, day, config) > 0) break
    if (target(a, day, config)) run++
  }
  return run
}

/**
 * Each box in use, the furthest behind first. A box that has never held time
 * is left out: it was never begun, so it has nothing to fall behind on.
 */
export function boxLedgers(
  activities: Activity[],
  stored: Record<string, Day>,
  dayFor: DayLookup,
  config: Config,
  range: Range,
  today: string,
): BoxLedger[] {
  const dates = settledDays(range, today).filter((d) => d < today)
  const before = range.preset === 'all' ? [] : windowBefore(rangeDays(range), today)
  const kept = Object.keys(stored).filter((d) => d <= today).sort()

  const out: BoxLedger[] = []
  for (const a of activities) {
    if (!a.enabled) continue
    const held = kept.filter((d) => given(a, stored[d]!, config) > 0)
    const since = held[0]
    if (!since) continue
    const now = total(a, dates.filter((d) => d >= since), dayFor, config)
    if (!now.askedDays && !now.given) continue
    const was = total(a, before.filter((d) => d >= since), dayFor, config)
    const short = Math.max(0, now.asked - now.given)
    out.push({
      activity: a,
      askedDays: now.askedDays,
      metDays: now.metDays,
      missedDays: now.missedDays,
      asked: now.asked,
      given: now.given,
      short,
      share: now.share,
      // One or two days are not a habit to have fallen from.
      shareBefore: was.askedDays >= 3 ? was.share : null,
      missedInARow: missedRun(a, dates.at(-1)!, since, dayFor, config),
      lapsed: daysBetween(held.filter((d) => d < today).at(-1) ?? today, today) >= LAPSED_DAYS,
    })
  }
  return out.sort((x, y) => y.short - x.short || x.activity.position - y.activity.position)
}

/* ─────────────────────────── today's extra ─────────────────────────── */

/** After this many days untouched, a box needs its minimum back before any extra. */
const LAPSED_DAYS = 10
/** How many boxes a day's extra is shared between, at most. */
const EXTRA_BOXES = 3
/** Extra minutes in all on a work day; a non-work day takes twice this. */
const EXTRA = 30
/** Less than this is not worth asking for. */
const WORTH = 5

export interface ExtraItem {
  activity: Activity
  /** Minutes on top of the day's minimum. */
  extra: number
  minimum: number
  /** Already in the box today. */
  soFar: number
}

/**
 * What today can make up of the last seven days, on top of its minimums.
 *
 * Japa comes first, then the rest of the sādhana, then whatever is most days
 * behind. No box is asked for more than double its minimum. Japa goes in
 * whole rounds, the rest in fives. A box untouched for ten days or more gets
 * none, since its minimum comes first, and neither does the gym, where a
 * missed session is not made up by a longer one.
 */
export function todaysExtras(
  activities: Activity[],
  stored: Record<string, Day>,
  dayFor: DayLookup,
  config: Config,
  today: string,
): ExtraItem[] {
  const rank = (l: BoxLedger) => (l.activity.id === 'japa' ? 0 : l.activity.category === 's' ? 1 : 2)
  const worth = (l: BoxLedger) => l.short / Math.max(1, l.asked / Math.max(1, l.askedDays))
  const boxes = boxLedgers(activities, stored, dayFor, config, resolveRange('7', today), today)
    .filter((l) => l.short >= WORTH && l.activity.id !== GYM_ID && !l.lapsed)
    .sort((x, y) => rank(x) - rank(y) || worth(y) - worth(x) || x.activity.position - y.activity.position)
    .slice(0, EXTRA_BOXES)

  const day = dayFor(today)
  const extras = new Map<string, number>()
  let room = isOffDay(day, config) ? EXTRA * 2 : EXTRA
  // Once round at the everyday amount, then again for a day with room left.
  for (const limit of [EXTRA, Infinity]) {
    for (const { activity: a, short } of boxes) {
      const already = extras.get(a.id) ?? 0
      const left = short - already
      if (left <= 0) continue
      const most = Math.min(room, limit - already, target(a, day, config) - already)
      const step = a.id === 'japa' ? config.minutesPerRound : 5
      const give = Math.min(Math.ceil(left / step), Math.floor(most / step)) * step
      // A few leftover minutes are not worth asking for unless they finish the box.
      if (give <= 0 || (give < 10 && give < left)) continue
      extras.set(a.id, already + give)
      room -= give
    }
  }
  return boxes.filter((l) => extras.has(l.activity.id)).map(({ activity }) => ({
    activity,
    extra: extras.get(activity.id)!,
    minimum: target(activity, day, config),
    soFar: given(activity, day, config),
  }))
}

/** Japa's extra in rounds, everything else in time. */
export function extraWord(id: string, extra: number, perRound: number): string {
  return id === 'japa' && perRound > 0 ? plural(Math.round(extra / perRound), 'round') : hm(extra)
}

/** What is left of an extra once the minimum is met: time beyond it comes off. */
export function extraLeft(i: Pick<ExtraItem, 'extra' | 'minimum' | 'soFar'>): number {
  return Math.max(0, i.extra - Math.max(0, i.soFar - i.minimum))
}
