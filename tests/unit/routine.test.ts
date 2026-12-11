import { describe, expect, it } from 'vitest'
import { blankDay } from '../../src/lib/day'
import { keysBetween } from '../../src/lib/date'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Day } from '../../src/lib/types'
import {
  bestDays, dayRows, habits, LOAD_MIN, routineLoad, typicalDay, whatChanged, whatMovesADay, windowBefore,
} from '../../src/lib/insights/routine'

const TODAY = '2026-12-10'
const live = DEFAULT_ACTIVITIES

function lookup(entries: Record<string, Partial<Day>>): (date: string) => Day {
  return (date) => ({ ...blankDay(date), ...(entries[date] ?? {}) })
}
/** Minutes into the seconds the log keeps. */
const log = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v * 60]))

describe('a typical day', () => {
  it('gives the middle day and the middle half, from settled recorded days only', () => {
    const entries: Record<string, Partial<Day>> = {
      '2026-12-06': { log: log({ read: 60 }) },
      '2026-12-07': { log: log({ read: 120 }) },
      '2026-12-08': { log: log({ read: 180 }) },
      '2026-12-09': { log: log({ read: 240 }) },
      // Today is still being lived, and is not the fullest day yet.
      [TODAY]: { log: log({ read: 600 }) },
    }
    const rows = dayRows(live, lookup(entries), DEFAULT_CONFIG, keysBetween('2026-12-01', TODAY), TODAY)
    const t = typicalDay(rows)!
    expect(t.days).toBe(4)
    expect(t.median).toBe(150)
    expect(t.low).toBe(105)
    expect(t.high).toBe(195)
    expect(t.fullest).toEqual({ date: '2026-12-09', minutes: 240 })
  })
})

describe('what changed', () => {
  const dates = keysBetween('2026-12-04', TODAY)
  it('takes the window before as the same number of days, ending the day before', () => {
    const before = windowBefore(dates)
    expect(before).toHaveLength(dates.length)
    expect(before[0]).toBe('2026-11-27')
    expect(before.at(-1)).toBe('2026-12-03')
  })

  it('sets a recorded day now against one before, box by box, and names a new box', () => {
    const entries: Record<string, Partial<Day>> = {
      '2026-11-28': { log: log({ read: 60 }) },
      '2026-11-29': { log: log({ read: 60, hear: 30 }) },
      '2026-12-05': { log: log({ read: 30, study: 120 }) },
    }
    const now = dayRows(live, lookup(entries), DEFAULT_CONFIG, dates, TODAY)
    const before = dayRows(live, lookup(entries), DEFAULT_CONFIG, windowBefore(dates), TODAY)
    const c = whatChanged(live, now, before)!
    expect(c.now).toBe(150)
    expect(c.before).toBe(75)
    expect(c.boxes[0]).toMatchObject({ now: 120, before: 0, delta: 120, isNew: true })
    expect(c.boxes[0]!.activity.id).toBe('study')
    const read = c.boxes.find((b) => b.activity.id === 'read')!
    expect(read.delta).toBe(-30)
    expect(c.boxes.at(-1)!.activity.id).toBe('read')
  })

  it('says nothing when the window before holds nothing', () => {
    const entries = { '2026-12-05': { log: log({ read: 30 }) } }
    const now = dayRows(live, lookup(entries), DEFAULT_CONFIG, dates, TODAY)
    const before = dayRows(live, lookup(entries), DEFAULT_CONFIG, windowBefore(dates), TODAY)
    expect(whatChanged(live, now, before)).toBeNull()
  })
})

describe('the fullest days against the thinnest', () => {
  it('waits for enough days, then compares the quarters', () => {
    const dates = keysBetween('2026-11-25', '2026-12-08')
    const entries: Record<string, Partial<Day>> = {}
    dates.forEach((d, i) => {
      // The fuller days woke earlier and carried more study.
      entries[d] = { wakeAt: i % 2 ? '04:00' : '06:00', log: log({ read: 30, study: i % 2 ? 180 : 20 }) }
    })
    const lookupFn = lookup(entries)
    expect(bestDays(live, dayRows(live, lookupFn, DEFAULT_CONFIG, dates.slice(0, 11), TODAY))).toBeNull()
    const b = bestDays(live, dayRows(live, lookupFn, DEFAULT_CONFIG, dates, TODAY))!
    expect(b.full.days).toBe(3)
    expect(b.full.minutes).toBe(210)
    expect(b.thin.minutes).toBe(50)
    expect(b.full.wake).toBe(240)
    expect(b.thin.wake).toBe(360)
    expect(b.boxes[0]!.activity.id).toBe('study')
    expect(b.boxes[0]!.delta).toBe(160)
  })
})

describe('what moves a day', () => {
  it('splits at the median wake, withholds thin sides, and leads with the largest gap', () => {
    const dates = keysBetween('2026-11-21', '2026-12-04')
    const entries: Record<string, Partial<Day>> = {}
    dates.forEach((d, i) => {
      entries[d] = { wakeAt: i < 7 ? '04:00' : '06:00', blooped: i === 3, log: log({ read: i < 7 ? 200 : 60 }) }
    })
    const moves = whatMovesADay(dayRows(live, lookup(entries), DEFAULT_CONFIG, dates, TODAY))
    const wake = moves.find((m) => m.id === 'wake')!
    expect(wake.a).toMatchObject({ label: 'Up by 04:00', days: 7, minutes: 200 })
    expect(wake.b).toMatchObject({ days: 7, minutes: 60 })
    expect(wake.enough).toBe(true)
    expect(moves[0]!.id).toBe('wake')
    // One bloop is not enough to compare against.
    expect(moves.find((m) => m.id === 'bloop')!.enough).toBe(false)
  })
})

describe('habits', () => {
  const dates = keysBetween('2026-12-01', TODAY)
  it('counts a habit as the box done at all, from the day it began', () => {
    const entries: Record<string, Partial<Day>> = {
      '2026-12-03': { log: log({ gym: 10 }) },
      '2026-12-04': { log: log({ gym: 45 }) },
      '2026-12-05': { log: log({ read: 30 }) },
      '2026-12-06': { log: log({ gym: 30 }) },
      '2026-12-07': { log: log({ gym: 30 }) },
      '2026-12-08': { log: log({ gym: 30 }) },
      '2026-12-09': { log: log({ read: 30 }) },
    }
    const h = habits(live, dayRows(live, lookup(entries), DEFAULT_CONFIG, dates, TODAY), TODAY).find((x) => x.activity.id === 'gym')!
    expect(h.since).toBe('2026-12-03')
    expect(h.doneDays).toBe(5)
    expect(h.longest).toBe(3)
    // The 9th went without, and today, still open, breaks nothing.
    expect(h.current).toBe(0)
    expect(h.lastDone).toBe('2026-12-08')
    expect(h.daysSince).toBe(2)
    expect(h.usual).toBe(30)
    expect(h.perWeek).toBeCloseTo((5 / 7) * 7, 6)
  })

  it('lets a rest day pass without breaking the run', () => {
    const entries: Record<string, Partial<Day>> = {
      '2026-12-07': { log: log({ gym: 30 }) },
      '2026-12-08': { gymOff: true, log: log({ read: 20 }) },
      '2026-12-09': { log: log({ gym: 30 }) },
    }
    const h = habits(live, dayRows(live, lookup(entries), DEFAULT_CONFIG, dates, TODAY), TODAY).find((x) => x.activity.id === 'gym')!
    expect(h.current).toBe(2)
  })

  it('has nothing to say of a box never used in range', () => {
    const h = habits(live, dayRows(live, lookup({}), DEFAULT_CONFIG, dates, TODAY), TODAY).find((x) => x.activity.id === 'teach')!
    expect(h).toMatchObject({ since: null, doneDays: 0, perWeek: null, lastDone: null, daysSince: null })
  })
})

describe('sādhana and the rest', () => {
  it('splits each day by category, japa read from its rounds', () => {
    const entries: Record<string, Partial<Day>> = {
      '2026-12-09': { japaRounds: 16, log: log({ japa: 30, read: 20, arati: 15, work: 90 }) },
    }
    const [row] = dayRows(live, lookup(entries), DEFAULT_CONFIG, ['2026-12-09'], TODAY)
    // 16 rounds at 7.5 minutes, not the 30 minutes in the box.
    expect(row!.spiritual).toBe(120 + 20 + 15)
    expect(row!.rest).toBe(90)
    expect(row!.minutes).toBe(row!.spiritual + row!.rest)
  })

  it('cuts the days since the rest began into thirds by routine, with the sādhana each kept', () => {
    const entries: Record<string, Partial<Day>> = {
      // Before any routine was recorded: left out, not read as a light day.
      '2026-11-28': { log: log({ read: 300 }) },
      '2026-11-29': { log: log({ read: 300 }) },
    }
    const work = [30, 60, 90, 200, 240, 280, 400, 450, 500]
    const read = [180, 170, 160, 120, 110, 100, 60, 50, 40]
    work.forEach((w, i) => { entries[`2026-12-0${i + 1}`] = { log: log({ work: w, read: read[i]! }) } })
    const rows = dayRows(live, lookup(entries), DEFAULT_CONFIG, keysBetween('2026-11-28', TODAY), TODAY)
    const load = routineLoad(rows)!
    expect(load.map((g) => g.days)).toEqual([3, 3, 3])
    expect(load[0]).toMatchObject({ from: 30, to: 90, rest: 60, spiritual: 170 })
    expect(load[2]).toMatchObject({ from: 400, to: 500, rest: 450, spiritual: 50 })
  })

  it('says nothing about thirds below LOAD_MIN days', () => {
    const entries: Record<string, Partial<Day>> = { '2026-12-09': { log: log({ work: 60 }) } }
    const rows = dayRows(live, lookup(entries), DEFAULT_CONFIG, keysBetween('2026-12-01', TODAY), TODAY)
    expect(LOAD_MIN).toBeGreaterThan(1)
    expect(routineLoad(rows)).toBeNull()
  })
})
