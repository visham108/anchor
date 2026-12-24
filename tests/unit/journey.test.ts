import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  anchorTag, htmlToText, imageType, isPdf, isZip, linesOf, localTime, looksLikeJourneyFiles, nameUuid,
  readHeader, readJourneyFiles, readJourneyPages, unzipJourney, weatherLine, withTags,
  type PdfPage,
} from '../../src/lib/import/journey'
import { previewNotes } from '../../src/lib/import/detect'
import { safeEntry, isUuid, LIMITS } from '../../src/lib/limits'
import { readingBody, searchEntries } from '../../src/lib/journal'
import { DEFAULT_ACTIVITIES, renameDefaults, type JournalEntry } from '../../src/lib/types'

const fixture = (name: string) => new Uint8Array(readFileSync(resolve(__dirname, '../fixtures', name)))

describe('htmlToText', () => {
  it('keeps paragraphs apart by a blank line', () => {
    expect(htmlToText('<p>One.</p><p>Two <em>words</em>.</p>')).toBe('One.\n\nTwo words.')
  })

  it('numbers an ordered list and bullets an unordered one', () => {
    expect(htmlToText('<p>Lead:</p><ol><li>a</li><li>b</li></ol><ul><li>c</li></ul><p>End</p>'))
      .toBe('Lead:\n\n1. a\n2. b\n\n• c\n\nEnd')
  })

  it('honours a list that starts past one, and indents a nested list', () => {
    expect(htmlToText('<ol start="4"><li>x<ol><li>y</li></ol></li><li>z</li></ol>')).toBe('4. x\n   1. y\n5. z')
  })

  it('reads entities, line breaks and spacing as typed', () => {
    expect(htmlToText('<p>Tom &amp; Jerry&nbsp;&#8212;&#x2713;<br>next   line</p>')).toBe('Tom & Jerry —✓\nnext line')
  })

  it('drops scripts, styles and comments without running anything', () => {
    expect(htmlToText('<p>a<script>alert(1)</script><style>p{}</style><!-- c -->b</p>')).toBe('ab')
  })

  it('collapses empty paragraphs used as spacers', () => {
    expect(htmlToText('<p>a</p><p></p><p><br></p><p>b</p>')).toBe('a\n\nb')
  })
})

describe('tags', () => {
  it('makes one lower-case word of a tag', () => {
    expect(anchorTag('#Spiritual Growth')).toBe('spiritual-growth')
    expect(anchorTag('Sevā')).toBe('sevā')
  })

  it('writes missing tags into the text so an edit keeps them', () => {
    expect(withTags('Hello #lake', ['lake', 'Morning'])).toEqual({ body: 'Hello #lake\n\n#morning', tags: ['lake', 'morning'] })
    expect(withTags('', ['x'])).toEqual({ body: '#x', tags: ['x'] })
  })
})

describe('ids and time', () => {
  it('gives the same version 5 id for the same name, and different ids otherwise', async () => {
    const a = await nameUuid('journey:2026-01-01 10:00#0')
    expect(a).toBe(await nameUuid('journey:2026-01-01 10:00#0'))
    expect(a).not.toBe(await nameUuid('journey:2026-01-01 10:00#1'))
    expect(isUuid(a)).toBe(true)
    expect(a[14]).toBe('5')
  })

  it('reads the day and time in the entry’s own zone', () => {
    // 20:00 UTC is already the next morning in India.
    expect(localTime(Date.UTC(2026, 0, 1, 20, 0), 'Asia/Kolkata')).toEqual({ date: '2026-01-02', time: '01:30' })
    expect(localTime(Date.UTC(2026, 0, 1, 20, 0), 'America/New_York')).toEqual({ date: '2026-01-01', time: '15:00' })
  })

  it('falls back to the device zone for a zone it does not know', () => {
    expect(localTime(0, 'Not/AZone').date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('weather and file sniffing', () => {
  it('writes the weather short, and nothing for Journey’s empty value', () => {
    expect(weatherLine({ degree_c: 27.6, description: 'Broken clouds' })).toBe('28 °C, broken clouds')
    expect(weatherLine({ degree_c: 1.7976931348623157e308, description: '' })).toBe('')
    expect(weatherLine(null)).toBe('')
  })

  it('knows a ZIP, a PDF and a picture by their first bytes', () => {
    expect(isZip(fixture('journey-sample.zip'))).toBe(true)
    expect(isPdf(fixture('journey-sample.pdf'))).toBe(true)
    expect(isZip(fixture('journey-sample.pdf'))).toBe(false)
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('image/jpeg')
    expect(imageType(new TextEncoder().encode('not a picture'))).toBeNull()
  })
})

describe('the Journey ZIP', () => {
  it('reads every entry, its photos, place, weather, tags and pin', async () => {
    const files = await unzipJourney(fixture('journey-sample.zip'))
    expect(looksLikeJourneyFiles(files)).toBe(true)
    const imp = await readJourneyFiles(files)
    expect(imp.skipped).toEqual([])
    expect(imp.entries.map((e) => e.date)).toEqual(['2026-12-01', '2026-11-20', '2026-11-02'])

    const [garden, list, lake] = imp.entries
    expect(garden.photos).toHaveLength(2)
    expect(garden.place).toBe('Hill Station')
    expect(garden.weather).toBe('21 °C, broken clouds')
    expect(list.body).toBe('Three things from today:\n\n1. Finished the long chapter\n2. Called home\n3. Cooked kichri for six\n\n#gratitude')
    expect(list.place).toBeUndefined()
    expect(list.weather).toBeUndefined()
    expect(lake.pinned).toBe(true)
    expect(lake.place).toBe('Lakeside Road, Sample Town')
    expect(lake.tags).toEqual(['morning', 'lake'])
    expect(lake.mood).toBeNull()
    // Not marked as edited: one time for both.
    expect(lake.updatedAt).toBe(lake.createdAt)

    expect(imp.photos).toHaveLength(3)
    expect(imp.photos.every((p) => p.blob.type === 'image/jpeg' && p.blob.size > 1000)).toBe(true)
    // Every photo a note refers to is in the file, and every entry passes the database's limits.
    const ids = new Set(imp.photos.map((p) => p.id))
    expect(imp.entries.flatMap((e) => e.photos ?? []).every((p) => ids.has(p.id))).toBe(true)
    for (const e of imp.entries) expect(safeEntry(e)).toBe(e)
  })

  it('gives the same ids on a second reading', async () => {
    const files = await unzipJourney(fixture('journey-sample.zip'))
    const a = await readJourneyFiles(files)
    const b = await readJourneyFiles(files)
    expect(b.entries.map((e) => e.id)).toEqual(a.entries.map((e) => e.id))
    expect(b.photos.map((p) => p.id)).toEqual(a.photos.map((p) => p.id))
  })

  it('says which photos are missing and which files are not entries', async () => {
    const enc = new TextEncoder()
    const imp = await readJourneyFiles({
      'a.json': enc.encode(JSON.stringify({ date_journal: 0, text: '<p>x</p>', photos: ['gone.jpg'], timezone: 'UTC' })),
      'b.json': enc.encode('{"not":"journey"}'),
      'c.json': enc.encode('{oops'),
    })
    expect(imp.entries).toHaveLength(1)
    expect(imp.skipped.map((s) => s.reason).sort()).toEqual(['not a Journey entry', 'not readable JSON', 'photo missing from the ZIP'])
  })

  it('tells two entries written in the same minute apart', async () => {
    const enc = new TextEncoder()
    const e = (ms: number, t: string) => enc.encode(JSON.stringify({ date_journal: ms, text: `<p>${t}</p>`, timezone: 'UTC' }))
    const imp = await readJourneyFiles({ '1.json': e(60_000, 'one'), '2.json': e(60_500, 'two') })
    expect(new Set(imp.entries.map((x) => x.id)).size).toBe(2)
  })
})

/** A page as the PDF reader hands it over. */
function page(lines: Array<[number, number, string, string?]>, images = 0, x = 43): PdfPage {
  return {
    lines: lines.map(([y, size, text, right]) => ({ y, x, size, text, ...(right ? { right } : {}) })),
    images: Array.from({ length: images }, () => new Blob([new Uint8Array(4)], { type: 'image/jpeg' })),
  }
}

describe('the Journey PDF', () => {
  it('reads a heading as a date and a 24-hour time', () => {
    expect(readHeader({ y: 0, x: 0, size: 10, text: 'Friday, November 20, 2026', right: '10:40 PM' }))
      .toEqual({ date: '2026-11-20', time: '22:40' })
    expect(readHeader({ y: 0, x: 0, size: 10, text: 'Friday, November 20, 2026', right: '12:05 AM' })?.time).toBe('00:05')
    expect(readHeader({ y: 0, x: 0, size: 12, text: 'Friday was long' })).toBeNull()
  })

  it('gathers text runs into lines and splits off the right column', () => {
    const lines = linesOf([
      { str: 'Monday, November 2, 2026', x: 43, y: 722, w: 130, h: 10 },
      { str: ' ', x: 173, y: 722, w: 34, h: 0 },
      { str: '12:45 PM', x: 530, y: 722, w: 42, h: 10 },
      { str: 'Ś', x: 43, y: 677, w: 8, h: 12 },
      { str: 'rī', x: 51, y: 677, w: 9, h: 12 },
      { str: 'and more', x: 64, y: 677, w: 40, h: 12 },
    ])
    expect(lines).toEqual([
      { y: 722, x: 43, size: 10, text: 'Monday, November 2, 2026', right: '12:45 PM' },
      { y: 677, x: 43, size: 12, text: 'Śrī and more' },
    ])
  })

  it('reads headings, a wrapped place, paragraphs, lists, tags and photos over a page break', async () => {
    const imp = await readJourneyPages([
      page([
        [722, 10, 'Tuesday, December 1, 2026', '7:35 AM'],
        [700, 10, 'A long road name that wraps,'],
        [686, 10, 'Hill Station', '21°C'],
        [660, 12, 'First line of a paragraph'],
        [642, 12, 'that wraps.'],
        [612, 12, 'Lead:'],
        [582, 12, '1. one'],
        [564, 12, '2. two'],
        [534, 10, '#garden #rain'],
      ], 1),
      page([], 1),
      page([
        [722, 10, 'Monday, November 2, 2026', '12:45 PM'],
        [670, 12, 'No place here.'],
      ]),
    ])
    expect(imp.skipped).toEqual([])
    const [dec, nov] = imp.entries
    expect(dec.date).toBe('2026-12-01')
    expect(dec.place).toBe('A long road name that wraps, Hill Station')
    expect(dec.weather).toBe('21 °C')
    expect(dec.body).toBe('First line of a paragraph that wraps.\n\nLead:\n\n1. one\n2. two\n\n#garden #rain')
    expect(dec.tags).toEqual(['garden', 'rain'])
    expect(dec.photos).toHaveLength(2)
    expect(imp.photos).toHaveLength(2)
    expect(nov.place).toBeUndefined()
    expect(nov.body).toBe('No place here.')
  })

  it('gives an entry the same id as the ZIP does', async () => {
    const zip = await readJourneyFiles(await unzipJourney(fixture('journey-sample.zip')))
    const pdf = await readJourneyPages([page([[722, 10, 'Friday, November 20, 2026', '10:40 PM'], [670, 12, 'x']])])
    expect(zip.entries.map((e) => e.id)).toContain(pdf.entries[0].id)
  })

  it('says so when there is text before the first entry', async () => {
    const imp = await readJourneyPages([page([[700, 12, 'A cover page']])])
    expect(imp.entries).toEqual([])
    expect(imp.skipped[0].reason).toBe('text before the first dated entry')
  })
})

describe('previewNotes', () => {
  const entry = (over: Partial<JournalEntry>): JournalEntry => ({
    id: '00000000-0000-5000-8000-000000000001', at: '2026-01-01T00:00:00.000Z', date: '2026-01-01',
    title: '', body: 'x', tags: [], mood: null, pinned: false,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...over,
  })

  it('adds new notes with their photos', async () => {
    const imp = await readJourneyFiles(await unzipJourney(fixture('journey-sample.zip')))
    const p = previewNotes('j.zip', imp, [])
    expect(p.mode).toBe('notes')
    expect(p.notes).toMatchObject({ added: 3, updated: 0, kept: 0, photoCount: 3 })
    expect(p.summary).toBe('adds 3 notes, with 3 photos')
  })

  it('replaces an earlier copy, keeps its pin, and leaves one edited here alone', () => {
    const a = entry({ id: '00000000-0000-5000-8000-00000000000a' })
    const b = entry({ id: '00000000-0000-5000-8000-00000000000b' })
    const held = [
      { ...a, pinned: true },
      { ...b, body: 'edited here', updatedAt: '2026-02-01T00:00:00.000Z' },
    ]
    const p = previewNotes('j.zip', { source: 'zip', entries: [a, b], photos: [], skipped: [] }, held)
    expect(p.notes).toMatchObject({ added: 0, updated: 1, kept: 1 })
    expect(p.notes!.entries).toEqual([{ ...a, pinned: true }])
    expect(p.summary).toBe('brings 1 note brought in before up to date. 1 note edited here since stays as it is')
  })

  it('never lets a PDF replace a note already here', () => {
    const a = entry({})
    const p = previewNotes('j.pdf', { source: 'pdf', entries: [{ ...a, body: 'printed' }], photos: [], skipped: [] }, [a])
    expect(p.notes).toMatchObject({ added: 0, updated: 0, kept: 1 })
    expect(p.summary).toBe('holds nothing that is not here already. 1 note here already stays as it is')
  })

  it('takes only the photos of the notes it writes', () => {
    const photo = { id: '00000000-0000-5000-8000-0000000000f1', type: 'image/jpeg' }
    const e = entry({ photos: [photo] })
    const imp = { source: 'zip' as const, entries: [e], photos: [{ id: photo.id, blob: new Blob(['x']) }], skipped: [] }
    expect(previewNotes('j.zip', imp, [{ ...e, updatedAt: '2027-01-01T00:00:00.000Z' }]).notes!.photos).toEqual([])
  })
})

describe('photos, place and weather on a note', () => {
  const base: JournalEntry = {
    id: 'n', at: '2026-01-01T00:00:00.000Z', date: '2026-01-01', title: '', body: 'b', tags: [], mood: null,
    pinned: false, createdAt: '', updatedAt: '',
  }

  it('keeps a note without them exactly as it was', () => {
    expect(safeEntry(base)).toBe(base)
  })

  it('drops repeated or malformed photos and trims long lines', () => {
    const ok = { id: '00000000-0000-5000-8000-000000000001', type: 'image/jpeg' }
    const e = safeEntry({ ...base, photos: [ok, ok, { id: 'nope', type: 'image/jpeg' }], place: 'p'.repeat(400), weather: 'w'.repeat(200) })
    expect(e.photos).toEqual([ok])
    expect(e.place).toHaveLength(LIMITS.place)
    expect(e.weather).toHaveLength(LIMITS.weather)
  })

  it('is found by its place and its weather', () => {
    const notes = [{ ...base, place: 'Govardhana Hill', weather: '21 °C, haze' }, { ...base, id: 'm' }]
    expect(searchEntries(notes, { text: 'govardhana' }).map((e) => e.id)).toEqual(['n'])
    expect(searchEntries(notes, { text: 'haze' }).map((e) => e.id)).toEqual(['n'])
  })
})

describe('renamed default boxes', () => {
  const pod = DEFAULT_ACTIVITIES.find((a) => a.id === 'pod')!

  it('names the podcasts box for tech news too', () => {
    expect(pod.name).toBe('Podcasts, webinars and tech news')
  })

  it('brings the old default name up to date, and leaves a name you chose', () => {
    const old = { ...pod, name: 'Podcasts and webinars', description: 'Professional podcasts, webinars, video lessons, articles' }
    expect(renameDefaults([old])[0]).toMatchObject({ name: pod.name, description: pod.description })
    const mine = { ...pod, name: 'Talks' }
    const list = [mine]
    expect(renameDefaults(list)).toBe(list)
    const ownWords = { ...old, description: 'My own words' }
    expect(renameDefaults([ownWords])[0]).toMatchObject({ name: pod.name, description: 'My own words' })
  })

  it('takes stories out of Teaching children, once, and leaves your own words', () => {
    const teach = DEFAULT_ACTIVITIES.find((a) => a.id === 'teach')!
    const old = { ...teach, description: 'Lessons, stories, one-to-one time' }
    const once = renameDefaults([old])
    expect(once[0]!.description).toBe('Lessons, one-to-one time')
    expect(renameDefaults(once)).toBe(once)
    const mine = [{ ...teach, description: 'Maths' }]
    expect(renameDefaults(mine)).toBe(mine)
  })
})

describe('readingBody', () => {
  it('leaves off a closing line of tags only', () => {
    expect(readingBody('Garden after the rain.\n\n#garden #rain')).toBe('Garden after the rain.')
    expect(readingBody('Text with #tag inside')).toBe('Text with #tag inside')
    expect(readingBody('Text\n#tag and words')).toBe('Text\n#tag and words')
    expect(readingBody('#only')).toBe('#only')
  })
})
