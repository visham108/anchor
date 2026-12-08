import { addDays, formatDay, keysBetween, monthStart } from '../date'

export type RangePreset = '7' | '30' | '90' | 'month' | 'year' | 'custom'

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
 * Turns a choice into two dates. A number of days counts back from today and
 * includes it, so "7 days" is today and the six before it.
 */
export function resolveRange(
  preset: RangePreset,
  today: string,
  custom?: { from?: string; to?: string },
): Range {
  if (preset === 'custom') {
    const to = custom?.to && custom.to <= today ? custom.to : today
    const from = custom?.from && custom.from <= to ? custom.from : addDays(to, -29)
    return { preset, from, to, label: spanLabel(from, to) }
  }
  if (preset === 'month') {
    return { preset, from: monthStart(today), to: today, label: 'this month' }
  }
  if (preset === 'year') {
    return { preset, from: `${today.slice(0, 4)}-01-01`, to: today, label: 'this year' }
  }
  const n = Number(preset)
  return { preset, from: addDays(today, -(n - 1)), to: today, label: `the last ${n} days` }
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
