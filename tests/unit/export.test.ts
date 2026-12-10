import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { activitiesCsv, backupName, buildBackup, daysCsv, describeExport, exportFiles, journalCsv } from '../../src/lib/export'
import { importAnchorBackup, looksLikeAnchorBackup } from '../../src/lib/import/anchor'
import { detect, previewImport } from '../../src/lib/import/detect'
import { parseCsvRows } from '../../src/lib/import/csv'
import { blankDay } from '../../src/lib/day'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Day, type JournalEntry } from '../../src/lib/types'
import type { Snapshot } from '../../src/lib/backends/types'

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')
}

const NOTE: JournalEntry = {
  id: 'n1',
  at: '2026-11-12T19:30:00.000Z',
  date: '2026-11-12',
  title: '',
  body: 'Sixteen rounds before the sun, and the "quiet" ones, with a comma.',
  tags: ['japa', 'morning'],
  mood: null,
  pinned: true,
  createdAt: '2026-11-12T19:30:00.000Z',
  updatedAt: '2026-11-12T19:30:00.000Z',
}

function day(date: string, extra: Partial<Day> = {}): Day {
  return { ...blankDay(date), ...extra }
}

const SNAPSHOT: Snapshot = {
  config: { ...DEFAULT_CONFIG, devoteeType: 'temple', offDays: [0, 6] },
  activities: DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
  days: {
    '2026-11-12': day('2026-11-12', {
      log: { japa: 128 * 60, read: 45 * 60 },
      wakeAt: '04:20',
      sleepAt: '22:10',
      japaRounds: 17,
      morningProgram: { mangala: true, japaSession: true, guruPuja: false, bhagavatam: false, minutes: 150 },
      blooped: true,
      bloopNote: 'Late, tired',
      legacyScores: { overall: 67.14 },
    }),
    '2026-11-13': day('2026-11-13', { type: 'ek', off: true, gymOff: true, log: { japa: 188 * 60 }, japaRounds: 25 }),
  },
  journal: [NOTE],
}

describe('the backup file', () => {
  it('names itself by the day it was written', () => {
    expect(backupName(new Date('2026-12-08T11:00:00Z'))).toBe('anchor-backup-2026-12-08.json')
  })

  it('reads back as exactly what went in', () => {
    const text = JSON.stringify(buildBackup(SNAPSHOT))
    expect(looksLikeAnchorBackup(text)).toBe(true)
    const back = importAnchorBackup(text).snapshot
    expect(back.days).toEqual(SNAPSHOT.days)
    expect(back.journal).toEqual(SNAPSHOT.journal)
    expect(back.config).toEqual(SNAPSHOT.config)
    expect(back.activities).toEqual(SNAPSHOT.activities)
  })

  it('restores rather than duplicating, however many times it is read', () => {
    const text = JSON.stringify(buildBackup(SNAPSHOT))
    const once = importAnchorBackup(text).snapshot
    const twice = importAnchorBackup(JSON.stringify(buildBackup(once))).snapshot
    expect(twice).toEqual(once)
    expect(Object.keys(twice.days)).toHaveLength(2)
    expect(twice.journal).toHaveLength(1)
  })

  it('repairs a hand-edited file instead of trusting it', () => {
    const text = JSON.stringify({
      app: 'anchor',
      version: 1,
      snapshot: {
        config: { theme: 'chartreuse', devoteeType: 'temple', offDays: [0, 9, 3], checkInHours: 4 },
        activities: [{ id: 'japa', name: 'Japa', category: 'zzz', minWork: 5000 }],
        days: {
          ok: { date: '2026-11-12', log: { japa: 9999999, read: -5 }, japaRounds: 900, wakeAt: '25:00' },
          bad: { date: 'whenever' },
        },
        journal: [{ id: '', at: 'not a time' }],
      },
    })
    const { snapshot, skipped } = importAnchorBackup(text)

    expect(snapshot.config.theme).toBe('system')
    expect(snapshot.config.devoteeType).toBe('temple')
    expect(snapshot.config.offDays).toEqual([0, 3])
    expect(snapshot.activities[0]!.category).toBe('s')
    expect(snapshot.activities[0]!.minWork).toBe(900)

    const kept = snapshot.days['2026-11-12']!
    expect(kept.log.japa).toBe(900 * 60)
    expect(kept.log.read).toBeUndefined()
    expect(kept.japaRounds).toBe(200)
    expect(kept.wakeAt).toBeNull()

    expect(Object.keys(snapshot.days)).toEqual(['2026-11-12'])
    expect(snapshot.journal).toHaveLength(0)
    expect(skipped).toHaveLength(2)
  })

  it('refuses a file that is not one', () => {
    expect(() => importAnchorBackup('{"app":"something else"}')).toThrow(/not an Anchor backup/)
  })
})

describe('the CSV exports', () => {
  it('writes one row a day, in minutes, with the boxes as columns', () => {
    const rows = parseCsvRows(daysCsv(SNAPSHOT))
    expect(rows).toHaveLength(2)
    expect(rows[0]!.date).toBe('2026-11-12')
    expect(rows[0]!.japa_minutes).toBe('128')
    expect(rows[0]!.read_minutes).toBe('45')
    expect(rows[0]!.shloka_minutes).toBe('0')
    expect(rows[0]!.day_type).toBe('regular')
    expect(rows[0]!.mangala).toBe('yes')
    expect(rows[0]!.program_minutes).toBe('150')
    expect(rows[1]!.program_minutes).toBe('')
    expect(rows[0]!.japa_session).toBe('yes')
    expect(rows[0]!.guru_puja).toBe('')
    expect(rows[0]!.blooped).toBe('yes')
    expect(rows[1]!.day_type).toBe('ekadasi')
    expect(rows[1]!.non_work).toBe('yes')
    expect(rows[1]!.gym_rest).toBe('yes')
  })

  it('keeps the commas and quotation marks of a note intact', () => {
    const rows = parseCsvRows(journalCsv([NOTE]))
    expect(rows[0]!.body).toBe(NOTE.body)
    expect(rows[0]!.tags).toBe('#japa #morning')
    expect(rows[0]!.pinned).toBe('yes')
  })

  it('says what each minimum was, so the numbers can be read later', () => {
    const rows = parseCsvRows(activitiesCsv(SNAPSHOT))
    expect(rows).toHaveLength(13)
    expect(rows[0]!.id).toBe('japa')
    expect(rows[0]!.min_work).toBe('120')
  })

  it('hands over four files, named by date', () => {
    const files = exportFiles(SNAPSHOT, new Date('2026-12-08T11:00:00Z'))
    expect(files.map((f) => f.name)).toEqual([
      'anchor-backup-2026-12-08.json',
      'anchor-days-2026-12-08.csv',
      'anchor-journal-2026-12-08.csv',
      'anchor-boxes-2026-12-08.csv',
    ])
  })

  it('names files by the local date, not the UTC one', () => {
    // 01:00 on 11 December where the reader is; in India that is still the
    // 10th in UTC. (Run with TZ=Asia/Kolkata to see the difference bite.)
    const late = new Date(2026, 11, 11, 1, 0)
    expect(backupName(late)).toBe('anchor-backup-2026-12-11.json')
    expect(exportFiles(SNAPSHOT, late)[1]!.name).toBe('anchor-days-2026-12-11.csv')
  })

  it('marks the spreadsheets as UTF-8 for Excel, and still reads them back', () => {
    const [, days, journal, boxes] = exportFiles(SNAPSHOT)
    for (const f of [days!, journal!, boxes!]) {
      expect(f.text.charCodeAt(0)).toBe(0xfeff)
      expect(f.type).toBe('text/csv;charset=utf-8')
    }
    expect(parseCsvRows(boxes!.text)[0]!.id).toBe('japa')
  })

  it('keeps a note that starts like a formula from running as one', () => {
    const risky: Snapshot = {
      ...SNAPSHOT,
      journal: [
        { ...NOTE, id: 'a', body: '- chanted 16' },
        { ...NOTE, id: 'b', body: '=HYPERLINK("http://example.com")' },
        { ...NOTE, id: 'c', body: '@home, +1 round' },
      ],
    }
    const bodies = parseCsvRows(journalCsv(risky.journal)).map((r) => r.body)
    expect(bodies).toEqual(["'- chanted 16", '\'=HYPERLINK("http://example.com")', "'@home, +1 round"])
    // Numbers keep their sign.
    expect(parseCsvRows(daysCsv(SNAPSHOT))[0]!.japa_rounds).toBe('17')
  })

  it('describes itself before the button is pressed', () => {
    expect(describeExport(SNAPSHOT)).toBe('2 days · 1 note · 6h 01m logged')
  })
})

describe('working out what a dropped file is', () => {
  it('knows each of the three by its contents, not its name', () => {
    expect(detect(fixture('sadhana-sample.csv'))).toBe('sadhana')
    expect(detect(fixture('timebox-sample.json'))).toBe('timebox')
    expect(detect(JSON.stringify(buildBackup(SNAPSHOT)))).toBe('anchor')
    expect(detect('name,age\nAda,36')).toBeNull()
    expect(detect('')).toBeNull()
  })

  it('says what the sādhana export would do, before doing it', () => {
    const preview = previewImport('Sadhana_YTD_2026.csv', fixture('sadhana-sample.csv'), {})!
    expect(preview.kind).toBe('sadhana')
    expect(preview.mode).toBe('merge')
    expect(preview.plan!.added).toHaveLength(preview.read)
    expect(preview.plan!.conflicts).toHaveLength(0)
    expect(preview.summary).toMatch(/^adds \d+ days, updates 0 days, and finds nothing to disagree about$/)
  })

  it('says what the two exports together would do, in the right order', () => {
    const sadhana = previewImport('s.csv', fixture('sadhana-sample.csv'), {})!
    const held: Record<string, Day> = {}
    for (const d of sadhana.plan!.added) held[d.date] = d

    const timebox = previewImport('t.json', fixture('timebox-sample.json'), held)!
    expect(timebox.kind).toBe('timebox')
    // The two apps overlap, and on the overlap they agree — the whole reason
    // the merge rule could be as simple as it is.
    expect(timebox.plan!.conflicts).toHaveLength(0)
    expect(timebox.read).toBe(10)
    // Only 8 December is new; the sādhana year already covers the rest.
    expect(timebox.plan!.added.map((d) => d.date)).toEqual(['2026-12-08'])
    expect(timebox.plan!.updated).toHaveLength(8)
    // 29 November is the one day Timebox logged nothing at all, so there is
    // nothing of it to take: it is left exactly as the sādhana import left it.
    expect(timebox.plan!.unchanged).toEqual(['2026-11-29'])
    expect(timebox.activities).toHaveLength(12)
  })

  it('leaves a file it does not recognise alone', () => {
    expect(previewImport('mystery.csv', 'a,b\n1,2', {})).toBeNull()
  })
})
