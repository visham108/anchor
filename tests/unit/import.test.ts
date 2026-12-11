import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { importSadhanaCsv } from '../../src/lib/import/sadhana'
import { importTimeboxJson } from '../../src/lib/import/timebox'
import { applyPlan, planMerge } from '../../src/lib/import/merge'
import { parseCsv } from '../../src/lib/import/csv'
import { detect, isAnchorSpreadsheet, previewImport } from '../../src/lib/import/detect'
import { exportFiles } from '../../src/lib/export'
import { blankDay } from '../../src/lib/day'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Day } from '../../src/lib/types'

const fixture = (n: string) => readFileSync(resolve(__dirname, '../fixtures/', n), 'utf8')

describe('CSV reader', () => {
  it('handles quotes, commas and a BOM', () => {
    const rows = parseCsv('﻿a,b\n1,"x, y"\n2,"say ""hi"""\n')
    expect(rows).toEqual([['a', 'b'], ['1', 'x, y'], ['2', 'say "hi"']])
  })

  it('reads the quoted descriptions in the activities export', () => {
    const rows = parseCsv(fixture('timebox-activities.csv'))
    expect(rows[0][0]).toBe('id')
    const hear = rows.find((r) => r[0] === 'hear')!
    expect(hear[2]).toBe('Lectures, kīrtana, kathā')
  })
})

describe('Timebox JSON import', () => {
  const result = importTimeboxJson(fixture('timebox-sample.json'))

  it('reads every day with no losses', () => {
    expect(result.skipped).toEqual([])
    expect(result.days.length).toBe(10)
    expect(result.days[0].date).toBe('2026-11-29')
  })

  it('reads the twelve activities with their categories', () => {
    expect(result.activities).toHaveLength(12)
    expect(result.activities!.find((a) => a.id === 'japa')!.category).toBe('s')
    expect(result.activities!.find((a) => a.id === 'gym')!.category).toBe('b')
    expect(result.activities!.find((a) => a.id === 'work')!.minOff).toBe(30)
  })

  it('rounds the stray fractional seconds', () => {
    const d = result.days.find((x) => x.date === '2026-11-30')!
    // teach was exported as 7.261 seconds.
    expect(Number.isInteger(d.log.teach)).toBe(true)
    expect(d.log.japa).toBe(7680)
  })

  it('carries the Ekādaśī flag', () => {
    const ek = result.days.filter((d) => d.type === 'ek')
    expect(ek.map((d) => d.date)).toEqual(['2026-12-04'])
  })

  it('carries rest days and non-work days', () => {
    expect(result.days.some((d) => d.gymOff)).toBe(true)
    expect(result.days.some((d) => d.off === true)).toBe(true)
  })

  it('reads the settings block, leaving out check-ins, which Anchor does not send', () => {
    expect(result.settings).toEqual({ japaEkadasiMinutes: 195, offDays: [] })
  })
})

describe('Sādhana CSV import', () => {
  const sadhana = importSadhanaCsv(fixture('sadhana-sample.csv'))

  it('reads every row of the export', () => {
    expect(sadhana.days).toHaveLength(341)
    expect(sadhana.skipped).toEqual([])
  })

  it('derives the japa box from the rounds, at the app’s own rate', () => {
    const day = sadhana.days.find((d) => d.date === '2026-01-01')!
    expect(day.japaRounds).toBe(18)
    expect(Math.round(day.log.japa / 60)).toBe(135)
  })

  it('agrees with what Timebox logged on the days they share', () => {
    const timebox = importTimeboxJson(fixture('timebox-sample.json'))
    const byDate = new Map(timebox.days.map((d) => [d.date, d]))
    let compared = 0
    for (const mine of sadhana.days) {
      const theirs = byDate.get(mine.date)
      if (!theirs || !theirs.log.japa || !mine.log.japa) continue
      compared++
      expect(Math.round(mine.log.japa / 60)).toBe(Math.round(theirs.log.japa / 60))
    }
    // Nine dates overlap; on 2026-11-29 Timebox logged no japa at all, so
    // eight are actually comparable — and all eight agree to the minute.
    expect(compared).toBe(8)
  })

  it('leaves the japa box alone when no rounds were recorded', () => {
    const none = importSadhanaCsv('date,japa_rounds\n2026-01-01,0\n')
    expect(none.days[0].log.japa).toBeUndefined()
    expect(none.days[0].japaRounds).toBe(0)
  })
})

describe('merging the two exports', () => {
  const sadhana = importSadhanaCsv(fixture('sadhana-sample.csv'))
  const timebox = importTimeboxJson(fixture('timebox-sample.json'))

  it('produces one clean history with no conflicts', () => {
    const plan = planMerge({}, [...sadhana.days, ...timebox.days])
    // 2026-01-01 … 12-07 from sādhana, plus 12-08 from Timebox.
    expect(plan.added.length).toBe(342)
    expect(plan.conflicts).toEqual([])
  })

  it('fills the one date Timebox left empty', () => {
    const existing: Record<string, Day> = {}
    for (const d of timebox.days) existing[d.date] = d
    const plan = planMerge(existing, sadhana.days)
    const nov29 = plan.updated.find((d) => d.date === '2026-11-29')!
    expect(nov29.japaRounds).toBe(17)
  })

  it('keeps the Ekādaśī marking when sādhana data is layered on top', () => {
    const existing: Record<string, Day> = {}
    for (const d of timebox.days) existing[d.date] = d
    const plan = planMerge(existing, sadhana.days)
    const dec4 = plan.updated.find((d) => d.date === '2026-12-04')!
    expect(dec4.type).toBe('ek')
    expect(dec4.japaRounds).toBe(26)
    expect(Math.round(dec4.log.japa / 60)).toBe(195)
  })

  it('notices a genuine disagreement instead of picking', () => {
    const mine: Record<string, Day> = {}
    const base = timebox.days.find((d) => d.date === '2026-12-07')!
    mine[base.date] = { ...base, log: { ...base.log, hear: 99 * 60 } }
    const plan = planMerge(mine, sadhana.days.filter((d) => d.date === '2026-12-07'))
    expect(plan.conflicts).toHaveLength(1)
    expect(plan.conflicts[0]).toMatchObject({ date: '2026-12-07', field: 'hear', mine: '99m', theirs: '40m' })
  })
})

describe('what an import brings in', () => {
  const HEADER = 'date,wake_time,sleep_time,hearing_minutes,reading_minutes,seva_minutes,japa_rounds,mangala_arati,japa,guru_puja,bhagavatam,blooped'

  it('keeps rounds whole and in range, and boxes within fifteen hours', () => {
    const csv = [HEADER, '2026-03-01,,,2000,,,16.4,,,,,', '2026-03-02,,,,,,-3,,,,,', '2026-03-03,,,,,,999,,,,,'].join('\n')
    const days = importSadhanaCsv(csv).days
    expect(days.map((d) => d.japaRounds)).toEqual([16, 0, 200])
    expect(days[0]!.log.hear).toBe(900 * 60)
  })

  it('takes Ekādaśī from the calendar for a file that never says', () => {
    const csv = [HEADER, '2026-03-01,,,,,,25,,,,,', '2026-03-02,,,,,,16,,,,,'].join('\n')
    const preview = previewImport('s.csv', csv, {}, { isEkadasi: (d) => d === '2026-03-01' })!
    expect(preview.ekadasiFromCalendar).toBe(1)
    const days = applyPlan({}, preview.plan!)
    expect(days['2026-03-01']!.type).toBe('ek')
    expect(days['2026-03-02']!.type).toBe('reg')
    // Without a calendar, nothing is guessed.
    expect(previewImport('s.csv', csv, {})!.ekadasiFromCalendar).toBe(0)
  })

  it('turns an already imported ordinary day into Ekādaśī when brought in again', () => {
    const csv = [HEADER, '2026-03-01,,,,,,25,,,,,'].join('\n')
    const first = applyPlan({}, previewImport('s.csv', csv, {})!.plan!)
    expect(first['2026-03-01']!.type).toBe('reg')
    const again = previewImport('s.csv', csv, first, { isEkadasi: () => true })!
    expect(applyPlan(first, again.plan!)['2026-03-01']!.type).toBe('ek')
  })

  it("does not mistake Anchor's own spreadsheets for a Sādhana tracker file", () => {
    const snapshot = {
      config: DEFAULT_CONFIG,
      activities: DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
      days: { '2026-03-01': { ...blankDay('2026-03-01'), japaRounds: 16 } },
      journal: [],
    }
    for (const f of exportFiles(snapshot).slice(1)) {
      expect(isAnchorSpreadsheet(f.text)).toBe(true)
      expect(detect(f.text)).toBeNull()
    }
    expect(isAnchorSpreadsheet(fixture('sadhana-sample.csv'))).toBe(false)
    expect(detect(fixture('sadhana-sample.csv'))).toBe('sadhana')
  })

  it('carries a Timebox file’s settings into the preview', () => {
    const preview = previewImport('t.json', fixture('timebox-sample.json'), {})!
    expect(preview.settings?.japaEkadasiMinutes).toBe(195)
  })
})
