import { formatDay, monthStart, weekStart } from '../date'

/** How finely a trend is cut: one point a day, a week, a month or a year. */
export type Grain = 'day' | 'week' | 'month' | 'year'

export const GRAINS: Array<{ value: Grain; label: string }> = [
  { value: 'day', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
  { value: 'year', label: 'Yearly' },
]

/** The key of the bucket a date falls in: the first day of its week, month or year. */
export function bucketKey(date: string, grain: Grain): string {
  if (grain === 'week') return weekStart(date)
  if (grain === 'month') return monthStart(date)
  if (grain === 'year') return `${date.slice(0, 4)}-01-01`
  return date
}

/** How a bucket reads on an axis. */
export function bucketLabel(key: string, grain: Grain): string {
  if (grain === 'year') return key.slice(0, 4)
  if (grain === 'month') return formatDay(key, { day: undefined, month: 'short', year: '2-digit' })
  return formatDay(key, { year: undefined, month: 'short' })
}

/** How a bucket reads in a sentence or a tooltip. */
export function bucketName(key: string, grain: Grain): string {
  if (grain === 'year') return key.slice(0, 4)
  if (grain === 'month') return formatDay(key, { day: undefined, month: 'long' })
  if (grain === 'week') return `week of ${formatDay(key, { year: undefined })}`
  return formatDay(key, { year: undefined })
}

export interface Bucket<T> {
  /** The bucket's first day within the range. */
  key: string
  /** Where the week, month or year itself begins. */
  start: string
  rows: T[]
}

/** Rows grouped into buckets, in date order. Rows must already be in date order. */
export function bucketize<T extends { date: string }>(rows: T[], grain: Grain): Array<Bucket<T>> {
  const out: Array<Bucket<T>> = []
  for (const r of rows) {
    const key = bucketKey(r.date, grain)
    const last = out[out.length - 1]
    if (last && last.start === key) last.rows.push(r)
    // A bucket is named by its first day in range, so a year that began on a
    // Thursday does not open with a week of the December before.
    else out.push({ key: key < r.date ? r.date : key, start: key, rows: [r] })
  }
  return out
}

/** The finest grain that keeps a range readable: no more than about 120 points. */
export function defaultGrain(days: number): Grain {
  if (days <= 120) return 'day'
  if (days <= 2 * 366) return 'week'
  return 'month'
}

export interface Extremes {
  high: { index: number; value: number } | null
  low: { index: number; value: number } | null
  mean: number | null
}

/**
 * The highest and lowest points of a series, and its mean. A tie goes to the
 * latest point, which is the one a reader is most likely to want named.
 */
export function extremes(values: Array<number | null>): Extremes {
  let high: Extremes['high'] = null
  let low: Extremes['low'] = null
  let sum = 0
  let n = 0
  values.forEach((v, index) => {
    if (v == null || Number.isNaN(v)) return
    sum += v
    n++
    if (!high || v >= high.value) high = { index, value: v }
    if (!low || v <= low.value) low = { index, value: v }
  })
  return { high, low, mean: n ? sum / n : null }
}

export function mean(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
}

/**
 * Each value as the average of itself and the `n - 1` before it, or of as many
 * as there are. Nothing before the first known value is counted, so a line
 * does not climb out of the days before a record began.
 */
export function trailingMean(values: Array<number | null>, n: number): Array<number | null> {
  const first = values.findIndex((v) => v != null)
  return values.map((_, i) => {
    if (first < 0 || i < first) return null
    const held = values.slice(Math.max(first, i - n + 1), i + 1)
    return held.reduce<number>((a, v) => a + (v ?? 0), 0) / held.length
  })
}
