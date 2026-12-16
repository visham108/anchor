/* What a day usually holds, offered on Today as a suggestion: the median wake
   time, bedtime and rounds over the latest days that recorded them. Nothing
   here writes to a day; a suggestion counts only once it is kept. */
import type { Day, DayType } from '../types'
import { addDays, fromMinutes, toMinutes } from '../date'
import { median, nightMinutes } from '../insights/sadhana'

/** How many recorded days the median is taken over. */
export const USUAL_DAYS = 30
/** How far back to look for them, so a long gap cannot make the walk endless. */
export const USUAL_LOOKBACK = 120

/** The latest values that `pick` finds on the days before `date`. */
function recent(date: string, dayFor: (d: string) => Day, pick: (d: Day) => number | null): number[] {
  const out: number[] = []
  for (let i = 1; i <= USUAL_LOOKBACK && out.length < USUAL_DAYS; i++) {
    const v = pick(dayFor(addDays(date, -i)))
    if (v != null) out.push(v)
  }
  return out
}

/** The usual waking time, 'HH:MM', from the days before `date`. */
export function usualWake(date: string, dayFor: (d: string) => Day): string | null {
  const m = median(recent(date, dayFor, (d) => toMinutes(d.wakeAt)))
  return m == null ? null : fromMinutes(m)
}

/**
 * The usual bedtime from the nights before `date`. A night that ran past
 * midnight counts as late, not early, so 00:30 sits after 23:00.
 */
export function usualBed(date: string, dayFor: (d: string) => Day): string | null {
  const m = median(recent(date, dayFor, (d) => nightMinutes(d.sleepAt)))
  return m == null ? null : fromMinutes(m)
}

/**
 * The usual rounds on a day of this type. Ekādaśī asks for more rounds than
 * a regular day, so each is read from its own kind of day.
 */
export function usualRounds(date: string, dayFor: (d: string) => Day, type: DayType): number | null {
  const m = median(recent(date, dayFor, (d) => (d.type === type && d.japaRounds != null ? d.japaRounds : null)))
  return m == null ? null : Math.round(m)
}
