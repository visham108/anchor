import type { JournalEntry } from './types'
import { toKey, addDays, daysBetween } from './date'

/** Tags are written inline as #word; they are also stored on the entry. */
const TAG = /(^|\s)#([\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*)/gu

/** One spelling per tag: composed (NFC) and lower case, so #sevā typed two ways is one tag. */
export function normalTag(t: string): string {
  return t.normalize('NFC').toLowerCase()
}

export function extractTags(body: string): string[] {
  const out = new Set<string>()
  for (const m of body.normalize('NFC').matchAll(TAG)) out.add(normalTag(m[2]))
  return [...out]
}

export function newEntry(at: Date, body: string, over: Partial<JournalEntry> = {}): JournalEntry {
  const iso = at.toISOString()
  return {
    id: crypto.randomUUID(),
    at: iso,
    date: toKey(at),
    title: '',
    body,
    tags: extractTags(body),
    mood: null,
    pinned: false,
    createdAt: iso,
    updatedAt: iso,
    ...over,
  }
}

export function wordCount(body: string): number {
  const t = body.trim()
  return t ? t.split(/\s+/).length : 0
}

/** Every tag in use, commonest first. */
export function tagCounts(entries: JournalEntry[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>()
  for (const e of entries) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

export interface SearchOptions {
  text?: string
  tags?: string[]
  from?: string
  to?: string
}

/** Lower case with the accents taken off, so "seva" finds "sevā". */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/**
 * The folded text, and for each of its code units the index in the original
 * it came from, so a match found in the folded text can be marked in the
 * original. Folding is done one letter (with its marks) at a time for that reason.
 */
function foldWithMap(text: string): { folded: string; from: number[]; to: number[] } {
  let folded = ''
  const from: number[] = []
  const to: number[] = []
  let i = 0
  // A base letter and the marks after it fold together, so a mark is never split from its letter.
  for (const cluster of text.normalize('NFC').match(/\P{M}\p{M}*|\p{M}+/gsu) ?? []) {
    const f = fold(cluster)
    for (let k = 0; k < f.length; k++) {
      from.push(i)
      to.push(i + cluster.length)
    }
    folded += f
    i += cluster.length
  }
  return { folded, from, to }
}

function tokens(q: string): string[] {
  return fold(q).split(/\s+/).map((t) => t.replace(/^#/, '')).filter(Boolean)
}

/**
 * Searches the entries held in memory. Every token must appear somewhere in
 * the title, body or tags — so extra words narrow rather than widen.
 */
export function searchEntries(entries: JournalEntry[], opts: SearchOptions): JournalEntry[] {
  const need = tokens(opts.text ?? '')
  const tags = (opts.tags ?? []).map(normalTag)

  return entries.filter((e) => {
    if (opts.from && e.date < opts.from) return false
    if (opts.to && e.date > opts.to) return false
    if (tags.length && !tags.every((t) => e.tags.some((x) => normalTag(x) === t))) return false
    if (!need.length) return true
    const hay = fold(`${e.title}\n${e.body}\n${e.tags.join(' ')}`)
    return need.every((t) => hay.includes(t))
  })
}

export interface Segment { text: string; hit: boolean }

/** Splits text so matches can be marked, without using innerHTML. */
export function highlight(text: string, query: string): Segment[] {
  const need = tokens(query)
  if (!need.length) return [{ text, hit: false }]
  const { folded, from, to } = foldWithMap(text)
  text = text.normalize('NFC')
  const spans: Array<[number, number]> = []
  for (const t of need) {
    let i = folded.indexOf(t)
    while (i !== -1) {
      const end = i + t.length
      spans.push([from[i], to[end - 1]])
      i = folded.indexOf(t, end)
    }
  }
  if (!spans.length) return [{ text, hit: false }]
  spans.sort((a, b) => a[0] - b[0])

  const merged: Array<[number, number]> = []
  for (const s of spans) {
    const last = merged[merged.length - 1]
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1])
    else merged.push([...s] as [number, number])
  }

  const out: Segment[] = []
  let at = 0
  for (const [a, b] of merged) {
    if (a > at) out.push({ text: text.slice(at, a), hit: false })
    out.push({ text: text.slice(a, b), hit: true })
    at = b
  }
  if (at < text.length) out.push({ text: text.slice(at), hit: false })
  return out
}

export function groupByDay(entries: JournalEntry[]): Array<{ date: string; entries: JournalEntry[] }> {
  const map = new Map<string, JournalEntry[]>()
  for (const e of entries) {
    const list = map.get(e.date)
    if (list) list.push(e)
    else map.set(e.date, [e])
  }
  return [...map]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, list]) => ({
      date,
      entries: list.sort((a, b) => b.at.localeCompare(a.at)),
    }))
}

/** Days in a row with at least one entry, counted back from today. */
export function writingStreak(entries: JournalEntry[], today: string): number {
  const days = new Set(entries.map((e) => e.date))
  let run = 0
  let cursor = days.has(today) ? today : addDays(today, -1)
  while (days.has(cursor)) {
    run++
    cursor = addDays(cursor, -1)
  }
  return run
}

/** Entries per day over a range, for the heatmap. */
export function writingHeat(entries: JournalEntry[], from: string, to: string): Array<{ date: string; count: number }> {
  const counts = new Map<string, number>()
  for (const e of entries) counts.set(e.date, (counts.get(e.date) ?? 0) + 1)
  const span = daysBetween(from, to)
  const out: Array<{ date: string; count: number }> = []
  for (let i = 0; i <= span; i++) {
    const d = addDays(from, i)
    out.push({ date: d, count: counts.get(d) ?? 0 })
  }
  return out
}

/** The longest run of consecutive days with at least one entry, ever. */
export function longestWritingRun(entries: JournalEntry[]): { days: number; from: string; to: string } | null {
  const dates = [...new Set(entries.map((e) => e.date))].sort()
  if (!dates.length) return null
  let best = { days: 1, from: dates[0], to: dates[0] }
  let runFrom = dates[0]
  let run = 1
  for (let i = 1; i < dates.length; i++) {
    if (daysBetween(dates[i - 1], dates[i]) === 1) run++
    else {
      runFrom = dates[i]
      run = 1
    }
    if (run > best.days) best = { days: run, from: runFrom, to: dates[i] }
  }
  return best
}
