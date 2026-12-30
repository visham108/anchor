import { addDays, formatDay, isDayKey, keysBetween, monthStart } from '../date'

export type RangePreset = '7' | '30' | '90' | 'month' | 'year' | 'all' | 'custom'

export interface Range {
  preset: RangePreset
  /** Inclusive, 'YYYY-MM-DD'. */
  from: string
  to: string
  /** How the range reads in a sentence. */
  label: string
}

export const PRESETS: Array<{ value: RangePreset; label: string }> = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: 'month', label: 'This month' },
  { value: 'year', label: 'This year' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom' },
]

/**
 * Two dates as one phrase, saying each part once. Within a month that is
 * "10–16 November 2026"; within a year, "10 Nov – 16 Dec 2026"; across years,
 * both dates in full.
 */
export function spanLabel(from: string, to: string): string {
  if (from === to) return formatDay(from, { month: 'long' })
  const sameYear = from.slice(0, 4) === to.slice(0, 4)
  const sameMonth = sameYear && from.slice(5, 7) === to.slice(5, 7)
  if (sameMonth) return `${Number(from.slice(8))}–${formatDay(to, { month: 'long' })}`
  if (sameYear) {
    return `${formatDay(from, { year: undefined })} – ${formatDay(to)}`
  }
  return `${formatDay(from)} – ${formatDay(to)}`
}

/**
 * Turns a choice into two dates. "7 days" is seven whole days and today:
 * today is drawn but never counted, so a figure over 7 days counts seven, and
 * Home and Insights mean the same days by the same words.
 */
export function resolveRange(
  preset: RangePreset,
  today: string,
  custom?: { from?: string; to?: string },
  /** The first day anything was recorded, for "All time". */
  earliest?: string,
): Range {
  if (preset === 'all') {
    const from = earliest && isDayKey(earliest) && earliest < today ? earliest : today
    return { preset, from, to: today, label: 'all time' }
  }
  if (preset === 'custom') {
    // A date input reports every keystroke, so while someone types a year the
    // value arrives as 0002, 0020, 0202 and only then 2026. Those are real
    // strings and they parse, but nobody meant them, and treating them as a
    // choice redraws the page around the year 20 and can push the other date
    // out of range. Anything that is not a plausible day is simply not an
    // answer yet, and the previous one stands.
    const given = (d: string | undefined): string | undefined =>
      d && isDayKey(d) && d >= '1900-01-01' && d <= today ? d : undefined

    const a = given(custom?.from)
    const b = given(custom?.to)

    // Whichever way round they were entered. Someone who sets the end first
    // and the start second has said what they mean just as clearly.
    if (a && b) {
      const [from, to] = a <= b ? [a, b] : [b, a]
      return { preset, from, to, label: spanLabel(from, to) }
    }
    const to = b ?? today
    const from = a && a <= to ? a : addDays(to, to === today ? -30 : -29)
    return { preset, from, to, label: spanLabel(from, to) }
  }
  if (preset === 'month') {
    return { preset, from: monthStart(today), to: today, label: 'this month' }
  }
  if (preset === 'year') {
    return { preset, from: `${today.slice(0, 4)}-01-01`, to: today, label: 'this year' }
  }
  const n = Number(preset)
  return { preset, from: addDays(today, -n), to: today, label: `the last ${n} days` }
}

/** Every day in the range, today included. */
export function rangeDays(range: Range): string[] {
  return keysBetween(range.from, range.to)
}

/**
 * Every day in the range except today. Today is never counted against you —
 * it is still being lived — so it is left out of every day-on-day figure and
 * drawn faded instead.
 */
export function settledDays(range: Range, today: string): string[] {
  return rangeDays(range).filter((d) => d !== today)
}

/** Whether a range holds only part of a week, given by its Monday: cut off at an end, or not over yet. */
export function partWeek(monday: string, range: { from: string; to: string }, today: string): boolean {
  const sunday = addDays(monday, 6)
  return monday < range.from || sunday > range.to || sunday >= today
}
