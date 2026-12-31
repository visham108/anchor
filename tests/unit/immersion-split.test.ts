import { describe, expect, it } from 'vitest'
import { immersionInputs, immersionParts, immersionSplit, dayGiven, routineMinutes, sadhanaMinutes, sadhanaOfDay } from '../../src/lib/sadhana/immersion'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Day } from '../../src/lib/types'
import { blankDay, minutesReader } from '../../src/lib/day'
import { immersionWindow } from '../../src/lib/home'
import type { SadhanaRow } from '../../src/lib/insights/sadhana'

describe('immersionSplit', () => {
  it('splits total immersion into sādhana and the rest, as shares of the base', () => {
    const s = immersionSplit(150, 375, 1440)
    expect(s.totalPct).toBeCloseTo(26.04, 2)
    expect(s.sadhanaPct).toBeCloseTo(10.42, 2)
    expect(s.restPct).toBeCloseTo(15.625, 5)
    expect(s.restMinutes).toBe(225)
    expect(s.share).toBeCloseTo(0.4, 5)
  })

  it('reads the waking basis the same way', () => {
    const s = immersionSplit(60, 120, 960)
    expect(s.totalPct).toBe(12.5)
    expect(s.sadhanaPct).toBe(6.25)
  })

  it('never lets the rest fall below nothing, nor the total below sādhana', () => {
    const s = immersionSplit(90, 60, 1440)
    expect(s.totalMinutes).toBe(90)
    expect(s.restMinutes).toBe(0)
    expect(s.share).toBe(1)
  })

  it('has nothing to share out when nothing was given', () => {
    const s = immersionSplit(0, 0, 1440)
    expect(s.totalPct).toBe(0)
    expect(s.share).toBeNull()
  })

  it('keeps a figure past the base rather than capping it', () => {
    expect(immersionSplit(120, 120, 60).totalPct).toBe(200)
  })
})

/** Only the fields immersionWindow reads. */
function row(date: string, logged: boolean, sadhana: number, total: number, isToday = false): SadhanaRow {
  return {
    date, isToday, logged,
    immersion: (sadhana / 1440) * 100,
    immersionMinutes: sadhana,
    totalImmersion: (total / 1440) * 100,
    totalMinutes: total,
    base: 1440,
  } as SadhanaRow
}

describe('immersionWindow', () => {
  it('averages the past days, an unlogged day as nothing, and leaves today out of it', () => {
    const now = [
      row('2026-12-07', true, 144, 288),
      row('2026-12-08', false, 0, 0),
      row('2026-12-09', true, 0, 144),
      row('2026-12-10', true, 1440, 1440, true),
    ]
    const w = immersionWindow(now, [])
    expect(w.avg!.total).toBeCloseTo(10, 5)
    expect(w.avg!.sadhana).toBeCloseTo(10 / 3, 5)
    expect(w.avg!.rest).toBeCloseTo(20 / 3, 5)
    expect(w.avg!.minutes).toBeCloseTo(144, 5)
    expect(w.before).toBeNull()
    // Every day is a column, today too; an empty day stays empty.
    expect(w.days).toHaveLength(4)
    expect(w.days[1]).toEqual({ date: '2026-12-08', logged: false, sadhanaPct: 0, restPct: 0 })
    expect(w.days[0]!.restPct).toBeCloseTo(10, 5)
  })

  it('says nothing for a window with nothing logged', () => {
    expect(immersionWindow([row('2026-12-08', false, 0, 0)], []).avg).toBeNull()
  })
})

describe('immersionParts', () => {
  const config = DEFAULT_CONFIG
  const parts = (over: Partial<Day>, activities = DEFAULT_ACTIVITIES) => {
    const day = { ...blankDay('2026-12-10'), ...over }
    const minutesOf = minutesReader(activities, day)
    return {
      parts: immersionParts(day, config, minutesOf, activities),
      sadhana: sadhanaMinutes(immersionInputs(day, config, minutesOf, activities)),
      total: routineMinutes(day, config, minutesOf, activities),
    }
  }
  const sum = (xs: Array<{ minutes: number }>) => xs.reduce((t, x) => t + x.minutes, 0)

  it('adds up to the same totals as sādhana and the routine', () => {
    const { parts: p, sadhana, total } = parts({
      japaRounds: 16,
      log: { read: 30 * 60, arati: 15 * 60, study: 60 * 60, idea: 20 * 60, gym: 45 * 60, teach: 25 * 60 },
    })
    expect(sum(p.sadhana)).toBe(sadhana)
    expect(sum(p.sadhana) + sum(p.rest)).toBe(total)
    for (const g of p.rest) expect(sum(g.boxes)).toBe(g.minutes)
  })

  it('counts japa kept in minutes, with no rounds, as sādhana', () => {
    const { parts: p, sadhana, total } = parts({ log: { japa: 60 * 60, gym: 30 * 60 } })
    expect(p.sadhana.map((x) => [x.name, x.minutes])).toEqual([['Japa', 60]])
    expect([sadhana, total]).toEqual([60, 90])
  })

  it('never counts two sādhana boxes done at once as more than the time given', () => {
    const day: Day = { ...blankDay('2026-12-10'), japaRounds: 16, log: { hear: 60 * 60, gym: 30 * 60 }, parallel: { hear: 'all' } }
    const of = minutesReader(DEFAULT_ACTIVITIES, day)
    // Alongside the gym it is sādhana in full: 180 of the 180 + 30 − 60 given.
    expect(routineMinutes(day, config, of, DEFAULT_ACTIVITIES)).toBe(150)
    expect(sadhanaOfDay(day, config, of, DEFAULT_ACTIVITIES)).toBe(150)
    const plain = { ...day, parallel: {} }
    expect(sadhanaOfDay(plain, config, of, DEFAULT_ACTIVITIES)).toBe(180)
  })

  it('gives the line and the ring one figure for the time given, a resting box and shared time included', () => {
    const day: Day = {
      ...blankDay('2026-12-10'), japaRounds: 16, gymOff: true,
      log: { hear: 30 * 60, gym: 40 * 60, work: 60 * 60 }, parallel: { hear: 'all' },
    }
    // 120 + 30 + 40 + 60, less the 30 shared; 120 + 30 + 60 of it went toward minimums.
    expect(dayGiven(DEFAULT_ACTIVITIES, day, config)).toEqual({ given: 220, beyond: 10 })
  })

  it('reads japa from its rounds and lists sādhana largest first', () => {
    const { parts: p } = parts({ japaRounds: 16, log: { read: 30 * 60, arati: 15 * 60 } })
    expect(p.sadhana.map((x) => [x.name, x.minutes])).toEqual([['Japa', 16 * config.minutesPerRound], ['Reading', 30], ['Ārati and kīrtana', 15]])
  })

  it('groups the rest by category, each with its boxes', () => {
    const { parts: p } = parts({ log: { study: 60 * 60, idea: 20 * 60, gym: 45 * 60 } })
    expect(p.rest.map((g) => [g.key, g.minutes])).toEqual([['m', 80], ['b', 45]])
    expect(p.rest[0].name).toBe('Professional and growth')
    expect(p.rest[0].boxes.map((b) => b.name)).toEqual(['Professional study', 'Ideation'])
  })

  it('leaves out disabled boxes and boxes with no time', () => {
    const acts = DEFAULT_ACTIVITIES.map((a) => (a.id === 'gym' ? { ...a, enabled: false } : a))
    const { parts: p } = parts({ log: { gym: 45 * 60, read: 0 } }, acts)
    expect(p).toEqual({ sadhana: [], rest: [], overlap: 0 })
  })
})
