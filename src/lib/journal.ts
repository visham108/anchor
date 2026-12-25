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

/**
 * The text as it is read: a closing line of nothing but #tags is left off,
 * since the tags are shown under the note already. Editing shows the whole
 * text, tags line included, so an edit still keeps them.
 */
export function readingBody(body: string): string {
  const lines = body.trimEnd().split('\n')
  const last = lines[lines.length - 1] ?? ''
  const words = last.trim().split(/\s+/)
  if (lines.length < 2 || !last.trim() || !words.every((w) => /^#[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*$/u.test(w))) return body
  return lines.slice(0, -1).join('\n').trimEnd()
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

/** The same tags with their counts, by name. */
export function tagsAtoZ(counts: Array<{ tag: string; count: number }>): Array<{ tag: string; count: number }> {
  return [...counts].sort((a, b) => a.tag.localeCompare(b.tag))
}

/**
 * The tags that hold any word of a search, accents and case aside, so typing
 * "seva" in the search box also brings up #sevaandsadhana. No words, all tags.
 */
export function tagsMatching<T extends { tag: string }>(list: T[], query: string): T[] {
  const words = fold(query).split(/[\s#]+/).filter(Boolean)
  if (words.length === 0) return list
  return list.filter((t) => {
    const name = fold(t.tag)
    return words.some((w) => name.includes(w))
  })
}

export interface SearchOptions {
  text?: string
  tags?: string[]
  from?: string
  to?: string
  /** Only notes written on this month and day, any year: "12-13". */
  monthDay?: string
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
    if (opts.monthDay && monthDay(e.date) !== opts.monthDay) return false
    if (tags.length && !tags.every((t) => e.tags.some((x) => normalTag(x) === t))) return false
    if (!need.length) return true
    const files = (e.photos ?? []).map((p) => p.name ?? '').join(' ')
    const hay = fold(`${e.title}\n${e.body}\n${e.tags.join(' ')}\n${e.place ?? ''}\n${e.weather ?? ''}\n${files}`)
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

/** Which way the journal runs: the latest note first, or the first note first. */
export type NoteOrder = 'newest' | 'oldest'

export function groupByDay(
  entries: JournalEntry[],
  order: NoteOrder = 'newest',
): Array<{ date: string; entries: JournalEntry[] }> {
  const map = new Map<string, JournalEntry[]>()
  for (const e of entries) {
    const list = map.get(e.date)
    if (list) list.push(e)
    else map.set(e.date, [e])
  }
  const way = order === 'newest' ? -1 : 1
  return [...map]
    .sort((a, b) => way * a[0].localeCompare(b[0]))
    .map(([date, list]) => ({
      date,
      entries: list.sort((a, b) => way * a.at.localeCompare(b.at)),
    }))
}

/** A stretch of the journal one tap away, and how many notes it holds. */
export interface QuickRange {
  id: string
  label: string
  /** Inclusive dates; empty for "Any time" and "On this day". */
  from: string
  to: string
  count: number
}

/** Month and day of a date key, for "On this day": "12-13". */
export function monthDay(key: string): string {
  return key.slice(5, 10)
}

/**
 * The stretches offered beside the date boxes: any time, the past week and
 * month, this date in every year, and each year that has a note, latest first.
 */
export function quickRanges(entries: JournalEntry[], today: string): QuickRange[] {
  const within = (from: string, to: string) => entries.filter((e) => e.date >= from && e.date <= to).length
  const week = addDays(today, -7)
  const month = addDays(today, -30)
  const md = monthDay(today)
  const years = [...new Set(entries.map((e) => e.date.slice(0, 4)))].sort().reverse()
  return [
    { id: 'any', label: 'Any time', from: '', to: '', count: entries.length },
    { id: 'week', label: 'Past 7 days', from: week, to: today, count: within(week, today) },
    { id: 'month', label: 'Past 30 days', from: month, to: today, count: within(month, today) },
    { id: 'thisday', label: 'On this day', from: '', to: '', count: entries.filter((e) => monthDay(e.date) === md).length },
    ...years.map((y) => {
      const from = `${y}-01-01`
      const end = `${y}-12-31`
      const to = end > today ? today : end
      return { id: y, label: y, from, to, count: within(from, to) }
    }),
  ]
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

/** A tag as it may be typed into the picker: "#Japa ", "japa" and "Japa" are one. */
export function cleanTag(raw: string): string {
  const m = raw.normalize('NFC').trim().replace(/^#+/, '').match(/^[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*/u)
  return m ? normalTag(m[0]) : ''
}

/** A line holding nothing but tags, where a picked tag is put. */
const TAG_LINE = /^(?:#[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*[ \t]*)+$/u

/**
 * Files a note under a tag without the tag being typed: it joins a last line
 * of tags if there is one, or starts one under the words.
 */
export function addTag(body: string, raw: string): string {
  const tag = cleanTag(raw)
  if (!tag || extractTags(body).includes(tag)) return body
  const text = body.replace(/\s+$/, '')
  if (!text) return `#${tag} `
  const lines = text.split('\n')
  const last = lines[lines.length - 1]
  if (TAG_LINE.test(last.trim())) return `${text} #${tag} `
  return `${text}\n#${tag} `
}

/**
 * Takes a tag off a note. On a line of tags it goes; inside a sentence only
 * the # goes, so "a morning of #japa" reads as "a morning of japa".
 */
export function dropTag(body: string, raw: string): string {
  const tag = cleanTag(raw)
  if (!tag) return body
  const hashed = new RegExp(`(^|\\s)#(${escapeRe(tag)})(?![\\p{L}\\p{M}\\p{N}_-])`, 'giu')
  const out: string[] = []
  for (const line of body.normalize('NFC').split('\n')) {
    if (!TAG_LINE.test(line.trim())) {
      out.push(line.replace(hashed, '$1$2'))
      continue
    }
    const left = line.replace(hashed, '').replace(/[ \t]{2,}/g, ' ').trim()
    // A line of tags left empty goes, with its break.
    if (left) out.push(left)
  }
  return out.join('\n').replace(/\s+$/, '')
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
