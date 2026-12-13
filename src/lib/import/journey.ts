/**
 * Journey (the journaling app) brought across: its ZIP export, which holds
 * each entry as JSON beside the original photos, and its PDF export, which
 * holds the entries as printed pages with smaller copies of the photos.
 *
 * Both give every entry the same id, made from the minute it was written in
 * its own time zone. Bringing the same entries in twice replaces them rather
 * than doubling them, and the ZIP brought in after the PDF puts the original
 * photos in place of the printed ones.
 *
 * Nothing here touches the network or the page; the readers take bytes and
 * give back notes and pictures, so the screen can show what would happen
 * before anything is written.
 */

import { extractTags, normalTag } from '../journal'
import type { JournalEntry, PhotoRef } from '../types'
import type { PhotoBlob } from '../backends/types'

export interface JournalImport {
  source: 'zip' | 'pdf'
  entries: JournalEntry[]
  photos: PhotoBlob[]
  skipped: Array<{ what: string; reason: string }>
}

/* ─────────────────────────────── ids ────────────────────────────── */

/** A fixed namespace, so the same name always gives the same id. */
const NAMESPACE = '6f1c2a3e-9d4b-5e7a-8c10-4b2d9e6a7f35'

function hexBytes(hex: string): Uint8Array {
  const clean = hex.replace(/-/g, '')
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  return out
}

/** A name-based (version 5) UUID: the same name gives the same id on any device. */
export async function nameUuid(name: string): Promise<string> {
  const ns = hexBytes(NAMESPACE)
  const text = new TextEncoder().encode(name)
  const data = new Uint8Array(ns.length + text.length)
  data.set(ns)
  data.set(text, ns.length)
  const b = new Uint8Array(await crypto.subtle.digest('SHA-1', data)).slice(0, 16)
  b[6] = (b[6] & 0x0f) | 0x50
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/* ──────────────────────────── time ─────────────────────────────── */

export interface LocalTime {
  /** YYYY-MM-DD */
  date: string
  /** HH:MM, 24-hour */
  time: string
}

/** The calendar day and clock time of a moment in a named time zone. */
export function localTime(ms: number, timeZone?: string): LocalTime {
  const fmt = (tz?: string) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(ms))
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = fmt(timeZone || undefined)
  } catch {
    // A zone this browser does not know: the device's own is the best guess.
    parts = fmt(undefined)
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` }
}

/**
 * Ids for a run of entries, from the minute each was written. Two entries in
 * the same minute are told apart by their order, oldest first.
 */
async function entryIds(times: LocalTime[]): Promise<string[]> {
  const order = times.map((t, i) => ({ k: `${t.date} ${t.time}`, i }))
  order.sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.i - b.i))
  const seen = new Map<string, number>()
  const ids: string[] = new Array(times.length)
  for (const { k, i } of order) {
    const n = seen.get(k) ?? 0
    seen.set(k, n + 1)
    ids[i] = await nameUuid(`journey:${k}#${n}`)
  }
  return ids
}

/* ──────────────────────────── text ─────────────────────────────── */

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•',
}

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'section', 'article'])
const SKIP = new Set(['script', 'style', 'head', 'title'])

/**
 * Journey's HTML as plain text a person would type: paragraphs apart by a
 * blank line, list items on their own lines and numbered as they were.
 * Markup is read, never rendered, so nothing in it can run.
 */
export function htmlToText(html: string): string {
  const out: string[] = []
  const lists: Array<{ ordered: boolean; n: number }> = []
  let skipping = 0
  const breakTo = (n: number) => {
    // Ends what is open with at most `n` newlines.
    let have = 0
    for (let i = out.length - 1; i >= 0 && out[i] === '\n'; i--) have++
    if (!out.length) return
    for (; have < n; have++) out.push('\n')
  }

  for (const m of html.matchAll(/<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>|[^<]+|</g)) {
    const tok = m[0]
    if (tok.startsWith('<!--')) continue
    const name = m[1]?.toLowerCase()
    if (!name) {
      if (skipping) continue
      const text = decode(tok).replace(/[ \t\r\n\f]+/g, ' ')
      if (!text.trim() && (!out.length || out[out.length - 1] === '\n')) continue
      out.push(out.length && out[out.length - 1] === '\n' ? text.replace(/^ +/, '') : text)
      continue
    }
    const closing = tok[1] === '/'
    if (SKIP.has(name)) {
      skipping = Math.max(0, skipping + (closing ? -1 : 1))
      continue
    }
    if (skipping) continue
    if (name === 'br') {
      out.push('\n')
    } else if (name === 'ol' || name === 'ul') {
      if (closing) {
        lists.pop()
        if (!lists.length) breakTo(2)
      } else {
        breakTo(lists.length ? 1 : 2)
        const start = Number(/\bstart\s*=\s*["']?(\d+)/i.exec(tok)?.[1] ?? 1)
        lists.push({ ordered: name === 'ol', n: start - 1 })
      }
    } else if (name === 'li') {
      if (closing) continue
      breakTo(1)
      const list = lists[lists.length - 1]
      const depth = Math.max(0, lists.length - 1)
      if (list) list.n += 1
      out.push(`${'   '.repeat(depth)}${list?.ordered ? `${list.n}.` : '•'} `)
    } else if (BLOCK.has(name)) {
      breakTo(lists.length ? 1 : 2)
    }
  }

  return out
    .join('')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** A tag as Anchor writes it: one word, lower case, so `#tag` in the text finds it. */
export function anchorTag(t: string): string {
  return normalTag(t.trim().replace(/^#+/, '').replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, ''))
}

/**
 * The note's text with its tags written into it as `#tag`, the way a note
 * typed in Anchor carries them. Anchor reads a note's tags from its text
 * whenever it is edited, so a tag kept only on the side would be lost the
 * first time the note was changed.
 */
export function withTags(body: string, tags: string[]): { body: string; tags: string[] } {
  const clean = [...new Set(tags.map(anchorTag).filter(Boolean))]
  const have = new Set(extractTags(body))
  const missing = clean.filter((t) => !have.has(t))
  const text = missing.length ? `${body}${body ? '\n\n' : ''}${missing.map((t) => `#${t}`).join(' ')}` : body
  return { body: text, tags: extractTags(text) }
}

/* ──────────────────────────── photos ───────────────────────────── */

/** The picture type from its first bytes; null when it is not one Anchor shows. */
export function imageType(b: Uint8Array): string | null {
  if (b.length < 12) return null
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif'
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to))
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (ascii(4, 8) === 'ftyp' && /^(heic|heix|hevc|mif1|msf1)$/.test(ascii(8, 12))) return 'image/heic'
  return null
}

/* ──────────────────────────── ZIP ──────────────────────────────── */

/** Journey's "no value" for a number. */
const NONE = 1e300

interface JourneyJson {
  id?: unknown
  text?: unknown
  preview_text?: unknown
  date_journal?: unknown
  date_modified?: unknown
  timezone?: unknown
  address?: unknown
  weather?: { degree_c?: unknown; description?: unknown; place?: unknown } | null
  tags?: unknown
  photos?: unknown
  favourite?: unknown
  mood?: unknown
}

/** One Journey entry, recognised by the fields every one of them carries. */
export function looksLikeJourneyEntry(v: unknown): v is JourneyJson {
  if (!v || typeof v !== 'object') return false
  const j = v as JourneyJson
  return typeof j.date_journal === 'number' && (typeof j.text === 'string' || typeof j.preview_text === 'string')
}

/** "28 °C, haze" from Journey's weather, or empty when it recorded none. */
export function weatherLine(w: JourneyJson['weather']): string {
  if (!w || typeof w !== 'object') return ''
  const deg = typeof w.degree_c === 'number' && Math.abs(w.degree_c) < NONE ? `${Math.round(w.degree_c)} °C` : ''
  const what = typeof w.description === 'string' ? w.description.trim().toLowerCase() : ''
  return [deg, what].filter(Boolean).join(', ')
}

function placeLine(j: JourneyJson): string {
  const address = typeof j.address === 'string' ? j.address.trim() : ''
  if (address) return address
  return j.weather && typeof j.weather.place === 'string' ? j.weather.place.trim() : ''
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

const MAX_FILE = 64 * 1024 * 1024
const MAX_TOTAL = 1024 * 1024 * 1024

/**
 * What a Journey ZIP holds, given its files. Takes the files already read out
 * of the archive (see `unzipJourney`) so it can be tried without one.
 */
export async function readJourneyFiles(files: Record<string, Uint8Array>): Promise<JournalImport> {
  const skipped: JournalImport['skipped'] = []
  const byName = new Map<string, Uint8Array>()
  for (const [path, bytes] of Object.entries(files)) byName.set(baseName(path), bytes)

  const raw: Array<{ name: string; j: JourneyJson; when: LocalTime }> = []
  const decoder = new TextDecoder()
  for (const [path, bytes] of Object.entries(files)) {
    if (!/\.json$/i.test(path)) continue
    let j: unknown
    try {
      j = JSON.parse(decoder.decode(bytes))
    } catch {
      skipped.push({ what: baseName(path), reason: 'not readable JSON' })
      continue
    }
    if (!looksLikeJourneyEntry(j)) {
      skipped.push({ what: baseName(path), reason: 'not a Journey entry' })
      continue
    }
    const tz = typeof j.timezone === 'string' ? j.timezone : undefined
    raw.push({ name: baseName(path), j, when: localTime(j.date_journal as number, tz) })
  }

  const ids = await entryIds(raw.map((r) => r.when))
  const entries: JournalEntry[] = []
  const photos: PhotoBlob[] = []

  for (const [i, { name, j, when }] of raw.entries()) {
    const html = typeof j.text === 'string' ? j.text : ''
    const text = html ? htmlToText(html) : String(j.preview_text ?? '').trim()
    const tags = Array.isArray(j.tags) ? j.tags.filter((t): t is string => typeof t === 'string') : []

    const refs: PhotoRef[] = []
    for (const file of Array.isArray(j.photos) ? j.photos : []) {
      if (typeof file !== 'string') continue
      const bytes = byName.get(baseName(file))
      const type = bytes && imageType(bytes)
      if (!bytes || !type) {
        skipped.push({ what: `${name}: ${baseName(file)}`, reason: bytes ? 'not a picture Anchor shows' : 'photo missing from the ZIP' })
        continue
      }
      const id = await nameUuid(`journey-photo:${ids[i]}:${baseName(file)}`)
      if (refs.some((r) => r.id === id)) continue
      refs.push({ id, type })
      photos.push({ id, blob: new Blob([bytes as BlobPart], { type }) })
    }

    if (!text && !refs.length) {
      skipped.push({ what: name, reason: 'nothing written and no photos' })
      continue
    }

    const at = new Date(j.date_journal as number).toISOString()
    const { body, tags: allTags } = withTags(text, tags)
    const mood = typeof j.mood === 'number' && j.mood >= 1 && j.mood <= 5 ? Math.round(j.mood) : null
    const place = placeLine(j)
    const weather = weatherLine(j.weather)
    entries.push({
      id: ids[i],
      at,
      date: when.date,
      title: '',
      body,
      tags: allTags,
      mood,
      pinned: j.favourite === true,
      // One time for both: a later edit in Anchor is then plain to see,
      // and a second import knows to leave that note alone.
      createdAt: at,
      updatedAt: at,
      ...(refs.length ? { photos: refs } : {}),
      ...(place ? { place } : {}),
      ...(weather ? { weather } : {}),
    })
  }

  entries.sort((a, b) => b.at.localeCompare(a.at))
  return { source: 'zip', entries, photos, skipped }
}

/** True for the first bytes of a ZIP archive. */
export function isZip(head: Uint8Array): boolean {
  return head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05) && (head[3] === 0x04 || head[3] === 0x06)
}

/** True for the first bytes of a PDF. */
export function isPdf(head: Uint8Array): boolean {
  return String.fromCharCode(...head.slice(0, 5)) === '%PDF-'
}

/**
 * Opens the archive, taking only what a Journey export holds: its JSON and
 * its pictures. A file larger than any photo, or an archive that would unpack
 * past a gigabyte, is refused rather than filling the device.
 */
export async function unzipJourney(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  const { unzipSync } = await import('fflate')
  let total = 0
  return unzipSync(bytes, {
    filter: (f) => {
      if (f.name.endsWith('/') || !/\.(json|jpe?g|png|gif|webp|heic|heif)$/i.test(f.name)) return false
      if (f.originalSize > MAX_FILE) throw new Error(`${baseName(f.name)} is larger than any photo should be`)
      total += f.originalSize
      if (total > MAX_TOTAL) throw new Error('the archive unpacks to more than a gigabyte')
      return true
    },
  })
}

/** Whether the unpacked files are a Journey export at all. */
export function looksLikeJourneyFiles(files: Record<string, Uint8Array>): boolean {
  const decoder = new TextDecoder()
  for (const [path, bytes] of Object.entries(files)) {
    if (!/\.json$/i.test(path)) continue
    try {
      if (looksLikeJourneyEntry(JSON.parse(decoder.decode(bytes)))) return true
    } catch {
      /* keep looking */
    }
  }
  return false
}

/* ──────────────────────────── PDF ──────────────────────────────── */

/** One printed line: its left text, and what sits apart at its right edge. */
export interface PdfLine {
  /** Distance from the bottom of the page, in points. */
  y: number
  x: number
  /** Text height, in points. */
  size: number
  text: string
  right?: string
}

export interface PdfPage {
  lines: PdfLine[]
  /** The photos drawn on the page, in drawing order; icons already left out. */
  images: Blob[]
}

/** Text further apart than this on one line is a separate column. */
const COLUMN_GAP = 40

/** A run of text as PDF.js gives it: where it starts, how wide and tall it is. */
export interface TextItem { str: string; x: number; y: number; w: number; h: number }

/** Runs of text gathered into printed lines, each split into its left text and right column. */
export function linesOf(items: TextItem[]): PdfLine[] {
  const rows: TextItem[][] = []
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.find((r) => Math.abs(r[0].y - it.y) <= 2)
    if (row) row.push(it)
    else rows.push([it])
  }
  const out: PdfLine[] = []
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x)
    const segments: TextItem[][] = []
    for (const it of row) {
      const last = segments[segments.length - 1]
      const prev = last?.[last.length - 1]
      // A space item stretched across the gap still leaves the gap; measure
      // from the last item with something in it.
      const end = last ? Math.max(...last.filter((i) => i.str.trim()).map((i) => i.x + i.w), prev!.x) : 0
      if (!last || (it.str.trim() && it.x - end > COLUMN_GAP)) segments.push([it])
      else last.push(it)
    }
    const text = (seg: TextItem[]) => {
      let s = ''
      let end = -Infinity
      for (const it of seg) {
        const gap = it.x - end
        if (s && gap > it.h * 0.25 && !/\s$/.test(s) && !/^\s/.test(it.str)) s += ' '
        s += it.str
        end = it.x + it.w
      }
      return s.replace(/\s+/g, ' ').trim()
    }
    const parts = segments.map(text).filter(Boolean)
    if (!parts.length) continue
    const first = segments.find((s) => text(s))!
    out.push({
      y: row[0].y,
      x: first[0].x,
      size: Math.max(...row.map((i) => i.h)),
      text: parts.length > 1 ? parts.slice(0, -1).join(' ') : parts[0],
      ...(parts.length > 1 ? { right: parts[parts.length - 1] } : {}),
    })
  }
  return out
}

const WEEKDAY = '(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)'
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const HEADER_DATE = new RegExp(`^${WEEKDAY},\\s+([A-Za-z]+)\\s+(\\d{1,2}),\\s+(\\d{4})$`)
const HEADER_TIME = /^(\d{1,2}):(\d{2})\s*([AaPp][Mm])?$/
const LIST_ITEM = /^(\d+[.)]|[•\-–*])\s/

/** The date and time of a page's first line, when it is an entry's heading. */
export function readHeader(line: PdfLine): LocalTime | null {
  const d = HEADER_DATE.exec(line.text.trim())
  const t = line.right ? HEADER_TIME.exec(line.right.trim()) : null
  if (!d || !t) return null
  const month = MONTHS.indexOf(d[1].toLowerCase())
  if (month < 0) return null
  let hour = Number(t[1])
  const ampm = t[3]?.toLowerCase()
  if (ampm === 'pm' && hour < 12) hour += 12
  if (ampm === 'am' && hour === 12) hour = 0
  if (hour > 23 || Number(t[2]) > 59 || Number(d[2]) > 31) return null
  const pad = (n: number) => String(n).padStart(2, '0')
  return { date: `${d[3]}-${pad(month + 1)}-${pad(Number(d[2]))}`, time: `${pad(hour)}:${t[2]}` }
}

function isTagLine(text: string): boolean {
  const words = text.trim().split(/\s+/)
  return words.length > 0 && words.every((w) => /^#[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*$/u.test(w))
}

const TEMPERATURE = /-?\d+\s*°\s*[CF]$/i

/** "28°C" as Anchor writes it: "28 °C". */
function readTemperature(s: string): string {
  const m = /^(-?\d+)\s*°\s*([CF])$/i.exec(s.trim())
  return m ? `${m[1]} °${m[2].toUpperCase()}` : s.trim()
}

interface Draft {
  when: LocalTime
  place: string
  weather: string
  lines: Array<PdfLine & { page: number }>
  tags: string[]
  images: Blob[]
}

/** Lines back into paragraphs: a wide gap or a list item starts a new one. */
function joinLines(lines: Draft['lines']): string {
  let out = ''
  let prev: Draft['lines'][number] | null = null
  for (const l of lines) {
    const text = l.text.trim()
    if (!text) continue
    if (prev) {
      const step = l.page === prev.page ? prev.y - l.y : Infinity
      const lineGap = Math.max(prev.size, l.size) * 1.5
      // Over a page break the gap cannot be measured; the end of the last
      // page's text far above its bottom margin says the paragraph ended.
      const newPage = l.page !== prev.page
      const paragraph = newPage ? prev.y > 120 : step > lineGap * 1.35
      if (paragraph) out += '\n\n'
      else if (LIST_ITEM.test(text)) out += '\n'
      else out += /[-‐]$/.test(out) ? '' : ' '
    }
    out += text
    prev = l
  }
  return out
}

/**
 * Entries out of printed pages. A page that opens with a date and a time
 * starts an entry; a page that does not carries on the one before it. The
 * line under the heading holds the place and the temperature, the line of
 * `#tags` closes the text, and the photos are drawn after it.
 */
export async function readJourneyPages(pages: PdfPage[]): Promise<JournalImport> {
  const skipped: JournalImport['skipped'] = []
  const drafts: Draft[] = []
  let cur: Draft | null = null

  for (const [p, page] of pages.entries()) {
    const lines = [...page.lines].sort((a, b) => b.y - a.y)
    // The heading's small type carries on for the place, which can wrap
    // over several lines, with the temperature at the right of one of them.
    let meta: { size: number; y: number } | null = null
    for (const line of lines) {
      const head = readHeader(line)
      if (head) {
        cur = { when: head, place: '', weather: '', lines: [], tags: [], images: [] }
        drafts.push(cur)
        meta = { size: line.size, y: line.y }
        continue
      }
      if (!cur) {
        if (line.text.trim()) skipped.push({ what: `page ${p + 1}`, reason: 'text before the first dated entry' })
        continue
      }
      if (
        meta && !cur.lines.length && Math.abs(line.size - meta.size) < 1
        && meta.y - line.y <= line.size * 3 && !isTagLine(line.text)
      ) {
        let text = line.text.trim()
        const temp = line.right && TEMPERATURE.test(line.right.trim()) ? line.right : TEMPERATURE.exec(text)?.[0]
        if (temp) {
          cur.weather = readTemperature(temp)
          if (!line.right) text = text.slice(0, -temp.length).trim()
        } else if (line.right) text = `${text} ${line.right.trim()}`
        cur.place = [cur.place, text].filter(Boolean).join(' ')
        meta = { size: meta.size, y: line.y }
        continue
      }
      meta = null
      if (isTagLine(line.text)) {
        cur.tags.push(...line.text.trim().split(/\s+/).map((w) => w.slice(1)))
        continue
      }
      cur.lines.push({ ...line, text: line.right ? `${line.text} ${line.right}` : line.text, page: p })
    }
    if (page.images.length) {
      if (cur) cur.images.push(...page.images)
      else skipped.push({ what: `page ${p + 1}`, reason: 'photos before the first dated entry' })
    }
  }

  const ids = await entryIds(drafts.map((d) => d.when))
  const entries: JournalEntry[] = []
  const photos: PhotoBlob[] = []
  for (const [i, d] of drafts.entries()) {
    const text = joinLines(d.lines)
    const refs: PhotoRef[] = []
    for (const [n, blob] of d.images.entries()) {
      const id = await nameUuid(`journey-pdf-photo:${ids[i]}:${n}`)
      refs.push({ id, type: blob.type || 'image/jpeg' })
      photos.push({ id, blob })
    }
    if (!text && !refs.length) {
      skipped.push({ what: `${d.when.date} ${d.when.time}`, reason: 'nothing written and no photos' })
      continue
    }
    // The page gives the clock in the entry's own zone, not the instant; it is
    // kept as that local time, which is how the day and the list read it.
    const at = localIso(d.when)
    const { body, tags } = withTags(text, d.tags)
    entries.push({
      id: ids[i],
      at,
      date: d.when.date,
      title: '',
      body,
      tags,
      mood: null,
      pinned: false,
      createdAt: at,
      updatedAt: at,
      ...(refs.length ? { photos: refs } : {}),
      ...(d.place ? { place: d.place } : {}),
      ...(d.weather ? { weather: d.weather } : {}),
    })
  }
  entries.sort((a, b) => b.at.localeCompare(a.at))
  return { source: 'pdf', entries, photos, skipped }
}

/** A local date and time as an instant, read in this device's zone. */
function localIso(t: LocalTime): string {
  const [y, m, d] = t.date.split('-').map(Number)
  const [h, min] = t.time.split(':').map(Number)
  return new Date(y, m - 1, d, h, min).toISOString()
}
