import { describe, expect, it } from 'vitest'
import { blankDay, mins } from '../../src/lib/day'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, EMPTY_PROGRAM, type Day } from '../../src/lib/types'
import { partWeek, resolveRange } from '../../src/lib/insights/range'
import {
  bloopRuns, contributions, COMPONENTS, periodFigures, sadhanaBuckets, sadhanaSeries, scoreByWeekday,
} from '../../src/lib/insights/sadhana'
import { bucketize, bucketKey, defaultGrain, extremes, trailingMean } from '../../src/lib/insights/trend'
import { routineMinutes, sadhanaMinutes, immersionInputs, sadhanaShare } from '../../src/lib/sadhana/immersion'

const TODAY = '2026-12-10'
const live = DEFAULT_ACTIVITIES

function lookup(entries: Record<string, Partial<Day>>): (date: string) => Day {
  return (date) => ({ ...blankDay(date), ...(entries[date] ?? {}) })
}
const minutesOf = (day: Day) => (id: string) => {
  const a = live.find((x) => x.id === id)
  return a ? mins(a, day) : 0
}

describe('total immersion', () => {
  it('counts every box once, japa from its rounds', () => {
    const day: Day = { ...blankDay('2026-12-01'), japaRounds: 16, log: { japa: 16 * 7.5 * 60, read: 1800, work: 7200 } }
    // 120 japa + 30 reading + 120 work: the japa box and the rounds are one thing.
    expect(routineMinutes(day, DEFAULT_CONFIG, minutesOf(day), live)).toBe(270)
  })

  it('falls back to the japa box when no rounds were entered', () => {
    const day: Day = { ...blankDay('2026-12-01'), log: { japa: 3600 } }
    expect(routineMinutes(day, DEFAULT_CONFIG, minutesOf(day), live)).toBe(60)
  })

  it('never puts sādhana above the total it is a part of', () => {
    const day: Day = { ...blankDay('2026-12-01'), japaRounds: 20, log: { japa: 9000, hear: 2400, gym: 2700 } }
    const sadhana = sadhanaMinutes(immersionInputs(day, DEFAULT_CONFIG, minutesOf(day), live))
    const total = routineMinutes(day, DEFAULT_CONFIG, minutesOf(day), live)
    expect(sadhana).toBe(190)
    expect(total).toBe(235)
    expect(sadhanaShare(sadhana, total)).toBeCloseTo(190 / 235)
    expect(sadhanaShare(0, 0)).toBeNull()
  })

  it('carries through to the series, as a share of the same base', () => {
    const rows = sadhanaSeries(live, lookup({
      '2026-12-09': { japaRounds: 16, log: { japa: 7200, work: 7200 } },
    }), DEFAULT_CONFIG, resolveRange('7', TODAY), TODAY)
    const r = rows.find((x) => x.date === '2026-12-09')!
    expect(r.totalMinutes).toBe(240)
    expect(r.totalImmersion).toBeCloseTo((240 / 1440) * 100)
    expect(r.immersion).toBeCloseTo((120 / 1440) * 100)
  })
})

describe('trend buckets', () => {
  it('starts weeks on Monday and names the first by its first day in range', () => {
    expect(bucketKey('2026-01-01', 'week')).toBe('2025-12-29')
    const b = bucketize([{ date: '2026-01-01' }, { date: '2026-01-04' }, { date: '2026-01-05' }], 'week')
    expect(b.map((x) => x.key)).toEqual(['2026-01-01', '2026-01-05'])
    expect(b[0].rows).toHaveLength(2)
  })

  it('cuts months and years at their first day', () => {
    expect(bucketKey('2026-03-17', 'month')).toBe('2026-03-01')
    expect(bucketKey('2026-03-17', 'year')).toBe('2026-01-01')
  })

  it('picks a grain that keeps a chart readable', () => {
    expect(defaultGrain(30)).toBe('day')
    expect(defaultGrain(343)).toBe('week')
    expect(defaultGrain(1200)).toBe('month')
  })

  it('finds the highest, the lowest and the mean, skipping gaps', () => {
    const e = extremes([3, null, 9, 1, 9])
    expect(e.high).toEqual({ index: 4, value: 9 })
    expect(e.low).toEqual({ index: 3, value: 1 })
    expect(e.mean).toBe(5.5)
    expect(extremes([null]).mean).toBeNull()
  })
})

describe('the sādhana lens figures', () => {
  const entries: Record<string, Partial<Day>> = {
    '2026-12-07': { japaRounds: 16, wakeAt: '04:00', sleepAt: '21:30', log: { hear: 3600, read: 3600, seva: 3600 }, morningProgram: { ...EMPTY_PROGRAM, mangala: true, japaSession: true, guruPuja: true, bhagavatam: true } },
    '2026-12-08': { japaRounds: 8, wakeAt: '06:00', sleepAt: '23:30', blooped: true, log: { hear: 900 } },
    '2026-12-09': { japaRounds: 16, wakeAt: '05:00', sleepAt: '22:00', log: { read: 1800 } },
  }
  const rows = sadhanaSeries(live, lookup(entries), DEFAULT_CONFIG, resolveRange('7', TODAY), TODAY)

  it('splits each day into parts that add up to its score exactly', () => {
    for (const r of rows.filter((x) => x.logged)) {
      const parts = contributions(r)
      const sum = COMPONENTS.reduce((s, k) => s + parts[k], 0)
      expect(sum).toBeCloseTo(r.score.overall ?? 0, 9)
    }
  })

  it('rolls days into buckets by the summary’s rules', () => {
    const [week] = sadhanaBuckets(rows.filter((r) => r.date >= '2026-12-07'), 'week')
    // Mon 7 to Thu 10; today is empty, so it is not counted.
    expect(week.days).toBe(3)
    expect(week.loggedDays).toBe(3)
    expect(week.bloops).toBe(1)
    expect(week.rounds).toBeCloseTo(40 / 3)
    const stacked = COMPONENTS.reduce((s, k) => s + week.contribution[k], 0)
    expect(stacked).toBeCloseTo(week.score, 9)
  })

  it('gives an average and a median of the period', () => {
    const avg = periodFigures(rows, 'average')
    const med = periodFigures(rows, 'median')
    expect(avg.wake).toBe(300)
    expect(med.wake).toBe(300)
    expect(med.rounds).toBe(16)
    expect(avg.bloops).toBe(1)
    expect(avg.bloopFree).toBe(2)
    expect(avg.bloopRate).toBeCloseTo(100 / 3)
    // Seven past days in range, four of them unlogged: the average counts those
    // as zero, the median reads only the logged three.
    expect(avg.hearing).toBeCloseTo((60 + 15) / 7)
    expect(med.hearing).toBe(15)
  })

  it('scores the days of the week Monday first', () => {
    const w = scoreByWeekday(rows)
    expect(w.map((x) => x.weekday)).toEqual([1, 2, 3, 4, 5, 6, 0])
    expect(w[0].days).toBe(1)
  })
})

describe('all time', () => {
  it('runs from the first day recorded to today', () => {
    const r = resolveRange('all', TODAY, undefined, '2026-01-01')
    expect(r).toMatchObject({ from: '2026-01-01', to: TODAY, label: 'all time' })
    expect(resolveRange('all', TODAY).from).toBe(TODAY)
  })
})

describe('axis labels never touch', () => {
  it('spaces labels by their width and always keeps the last', async () => {
    const { pickLabels } = await import('../../src/components/charts')
    const at = Array.from({ length: 30 }, (_, i) => i * 12)
    const labels = at.map((_, i) => `${i + 1} Nov`)
    const anchor = (i: number): 'start' | 'middle' | 'end' => (i === 0 ? 'start' : i === at.length - 1 ? 'end' : 'middle')
    const shown = [...pickLabels(at, labels, anchor)].sort((a, b) => a - b)
    expect(shown[shown.length - 1]).toBe(29)
    const width = (i: number) => labels[i]!.length * 6.4 + 10
    const span = (i: number) => {
      const a = anchor(i)
      const x = at[i]!
      return a === 'start' ? [x, x + width(i)] : a === 'end' ? [x - width(i), x] : [x - width(i) / 2, x + width(i) / 2]
    }
    for (let k = 1; k < shown.length; k++) {
      expect(span(shown[k]!)[0]).toBeGreaterThanOrEqual(span(shown[k - 1]!)[1])
    }
  })

  it('stands labels at even steps on a phone, however many points there are', async () => {
    const { pickLabels } = await import('../../src/components/charts')
    for (let n = 2; n <= 60; n++) {
      const at = Array.from({ length: n }, (_, i) => (i * 267) / (n - 1))
      const shown = [...pickLabels(at, at.map(() => '29 Dec'), (i) => (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'))]
      expect(shown.length).toBeGreaterThanOrEqual(n < 3 ? 2 : 3)
      expect(shown.at(-1)).toBe(n - 1)
      // Never more than a step's room left without a label at the start.
      expect(at[shown[0]!]).toBeLessThan(120)
      const gaps = shown.slice(1).map((x, k) => x - shown[k]!)
      const uneven = Math.max(...gaps) - Math.min(...gaps)
      expect(uneven).toBeLessThanOrEqual(Math.min(...gaps) >= 5 ? 1 : 0)
    }
  })

  it('copes with one point and with none', async () => {
    const { pickLabels } = await import('../../src/components/charts')
    expect([...pickLabels([10], ['1 Jan'], () => 'middle')]).toEqual([0])
    expect([...pickLabels([], [], () => 'middle')]).toEqual([])
  })
})

describe('bloop runs', () => {
  // 1–14 December: clear, clear, bloop, bloop, bloop, clear, (no entry), clear,
  // clear, clear, bloop, clear, clear. Today (10th) is not counted.
  const pattern: Array<boolean | null> = [false, false, true, true, true, false, null, false, false]
  const entries: Record<string, Partial<Day>> = {}
  pattern.forEach((b, i) => {
    if (b == null) return
    const date = `2026-12-0${i + 1}`
    entries[date] = { japaRounds: 16, blooped: b }
  })
  entries[TODAY] = { japaRounds: 16, blooped: true }
  const rows = sadhanaSeries(live, lookup(entries), DEFAULT_CONFIG, resolveRange('30', TODAY), TODAY)
  const runs = bloopRuns(rows)

  it('finds the longest stretch of bloops, with its dates', () => {
    expect(runs.longestBloop).toEqual({ length: 3, from: '2026-12-03', to: '2026-12-05' })
  })

  it('lets a day with no entry break a clear run rather than join it', () => {
    // 6 Dec alone, then 8–9 Dec after the gap: two runs, neither of three.
    expect(runs.longestFree).toEqual({ length: 2, from: '2026-12-01', to: '2026-12-02' })
  })

  it('leaves today out until it is over', () => {
    expect(runs.longestBloop?.to).not.toBe(TODAY)
  })

  it('says how long a slip lasts and whether bloops follow bloops', () => {
    expect(runs.typicalSlip).toBe(3)
    // After a bloop (3rd, 4th, 5th): two of three next days were bloops.
    expect(runs.afterBloop).toBeCloseTo((2 / 3) * 100, 6)
    // After a clear day with a logged next day (1st, 2nd, 8th): one bloop.
    expect(runs.afterClear).toBeCloseTo((1 / 3) * 100, 6)
  })
})

describe('each practice', () => {
  it('keeps every spiritual box’s minutes, Ārati and Śloka among them, japa from its rounds', () => {
    const entries: Record<string, Partial<Day>> = {
      '2026-12-08': { japaRounds: 16, log: { arati: 20 * 60, shloka: 10 * 60, hear: 30 * 60, work: 3600 } },
      '2026-12-09': { japaRounds: 8, log: { arati: 40 * 60 } },
    }
    const rows = sadhanaSeries(live, lookup(entries), DEFAULT_CONFIG, resolveRange('7', TODAY), TODAY)
    const day = rows.find((r) => r.date === '2026-12-08')!
    expect(day.practice).toMatchObject({ japa: 120, arati: 20, shloka: 10, hear: 30 })
    // Work is not a practice.
    expect(day.practice.work).toBeUndefined()

    // Ārati is in the period's figures though the score leaves it out.
    const med = periodFigures(rows, 'median')
    expect(med.practice.arati).toBe(30)
    expect(day.score.components).not.toHaveProperty('arati')

    const [week] = sadhanaBuckets(rows, 'week').filter((b) => b.loggedDays > 0)
    expect(week!.practice.arati).toBeGreaterThan(0)
  })
})

describe('lines over days and weeks', () => {
  it('averages each day with the ones before it, a day not filled in as nothing', () => {
    expect(trailingMean([10, 20, null, 30], 2)).toEqual([10, 15, 10, 15])
  })
  it('does not count the days before the record began', () => {
    expect(trailingMean([null, null, 12, 6], 7)).toEqual([null, null, 12, 9])
    expect(trailingMean([null, null], 7)).toEqual([null, null])
  })
  it('knows a week the range cuts, or that is not over', () => {
    const range = { from: '2026-12-02', to: '2026-12-31' }
    expect(partWeek('2026-11-30', range, '2026-12-31')).toBe(true) // begins before the range
    expect(partWeek('2026-12-07', range, '2026-12-31')).toBe(false)
    expect(partWeek('2026-12-28', range, '2026-12-31')).toBe(true) // still going
    expect(partWeek('2026-12-07', { from: '2026-12-02', to: '2026-12-13' }, '2026-12-31')).toBe(false) // ends with the range
    expect(partWeek('2026-12-07', { from: '2026-12-02', to: '2026-12-13' }, '2026-12-13')).toBe(true) // its Sunday is today
  })
})
