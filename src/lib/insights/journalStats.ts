import type { JournalEntry } from '../types'
import { formatDay, keysBetween, monthStart, weekStart } from '../date'
import { wordCount } from '../journal'
import type { Range } from './range'

export interface Bucket {
  key: string
  label: string
  entries: number
  words: number
}

/** Entries and words by week, oldest first, with empty weeks kept. */
export function byWeek(entries: JournalEntry[], range: Range): Bucket[] {
  const buckets = new Map<string, Bucket>()
  for (const date of keysBetween(range.from, range.to)) {
    const key = weekStart(date)
    if (!buckets.has(key)) {
      buckets.set(key, { key, label: formatDay(key, { year: undefined }), entries: 0, words: 0 })
    }
  }
  for (const e of entries) {
    if (e.date < range.from || e.date > range.to) continue
    const b = buckets.get(weekStart(e.date))
    if (!b) continue
    b.entries++
    b.words += wordCount(e.body)
  }
  return [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key))
}

/** Which tags were in use each month, for the drift of attention over time. */
export function tagsByMonth(
  entries: JournalEntry[],
  range: Range,
  topTags: string[],
): Array<{ month: string; label: string; counts: Record<string, number> }> {
  const months = new Map<string, Record<string, number>>()
  for (const date of keysBetween(range.from, range.to)) {
    const key = monthStart(date)
    if (!months.has(key)) months.set(key, Object.fromEntries(topTags.map((t) => [t, 0])))
  }
  for (const e of entries) {
    if (e.date < range.from || e.date > range.to) continue
    const row = months.get(monthStart(e.date))
    if (!row) continue
    for (const t of e.tags) if (t in row) row[t]++
  }
  return [...months.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, counts]) => ({
      month,
      label: formatDay(month, { day: undefined, year: undefined }),
      counts,
    }))
}

export interface JournalSummary {
  entries: number
  words: number
  daysWritten: number
  longestNote: number
  medianWords: number
}

export function journalSummary(entries: JournalEntry[], range: Range): JournalSummary {
  const inRange = entries.filter((e) => e.date >= range.from && e.date <= range.to)
  const counts = inRange.map((e) => wordCount(e.body)).sort((a, b) => a - b)
  const words = counts.reduce((a, b) => a + b, 0)
  const mid = Math.floor(counts.length / 2)
  return {
    entries: inRange.length,
    words,
    daysWritten: new Set(inRange.map((e) => e.date)).size,
    longestNote: counts.length ? counts[counts.length - 1] : 0,
    medianWords: counts.length ? (counts.length % 2 ? counts[mid] : Math.round((counts[mid - 1] + counts[mid]) / 2)) : 0,
  }
}
