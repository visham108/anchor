import { describe, expect, it } from 'vitest'
import { firstGymDay, gymStats } from '../../src/lib/insights/gym'
import { blankDay } from '../../src/lib/day'
import { keysBetween, weekStart } from '../../src/lib/date'
import { DEFAULT_ACTIVITIES, type Day } from '../../src/lib/types'

// A made-up fortnight, Monday 30 Nov to Sunday 13 Dec 2026; today is the 13th.
const TODAY = '2026-12-13'
type Entry = number | 'rest' | ['rest', number]
function record(entries: Record<string, Entry>): Record<string, Day> {
  const out: Record<string, Day> = {}
  for (const [date, e] of Object.entries(entries)) {
    const rest = e === 'rest' || Array.isArray(e)
    const minutes = typeof e === 'number' ? e : Array.isArray(e) ? e[1] : 0
    out[date] = { ...blankDay(date), gymOff: rest, log: minutes ? { gym: minutes * 60 } : {} }
  }
  return out
}
const stats = (days: Record<string, Day>, from = '2026-11-30', to = TODAY, activities = DEFAULT_ACTIVITIES) =>
  gymStats(activities, (d) => days[d] ?? blankDay(d), keysBetween(from, to), TODAY, firstGymDay(days))!

describe('gymStats', () => {
  it('counts only days not marked rest as planned, so a rest day never counts against you', () => {
    const s = stats(record({
      '2026-11-30': 60, '2026-12-01': 'rest', '2026-12-02': 45, '2026-12-03': 0,
      '2026-12-04': 50, '2026-12-05': 'rest', '2026-12-06': 'rest',
    }), '2026-11-30', '2026-12-06')
    // Seven days: three rest days, four planned, three of them trained.
    expect(s.planned).toBe(4)
    expect(s.kept).toBe(3)
    expect(s.consistency).toBe(75)
    expect(s.restDays).toBe(3)
    expect(s.sessions).toBe(3)
    expect(s.usual).toBe(50)
    expect(s.totalMinutes).toBe(155)
    expect(s.perWeek).toBeCloseTo(3, 5)
  })

  it('treats training on a rest day as a session, not a planned day kept', () => {
    const s = stats(record({ '2026-12-07': 40, '2026-12-08': ['rest', 30] }), '2026-12-07', '2026-12-08')
    expect(s.sessions).toBe(2)
    expect(s.onRest).toBe(1)
    expect(s.planned).toBe(1)
    expect(s.consistency).toBe(100)
  })

  it('leaves today open until it is trained, and days before the gym was first kept out', () => {
    // Nothing before 10 Dec, so 30 Nov to 9 Dec are not misses.
    const s = stats(record({ '2026-12-10': 45, '2026-12-11': 45 }))
    expect(s.days.find((d) => d.date === '2026-12-01')?.mark).toBe('before')
    expect(s.days.find((d) => d.date === TODAY)?.mark).toBe('open')
    // 10, 11 kept, 12 missed; today does not count yet.
    expect(s.planned).toBe(3)
    expect(s.kept).toBe(2)
  })

  it('runs: rest days neither add nor break; a miss breaks', () => {
    const s = stats(record({
      '2026-12-01': 45, '2026-12-02': 45, '2026-12-03': 45, '2026-12-04': 0,
      '2026-12-07': 45, '2026-12-08': 'rest', '2026-12-09': 45, '2026-12-10': 'rest', '2026-12-11': 45, '2026-12-12': 45,
    }))
    // 7 Dec, (rest), 9, (rest), 11, 12: four planned days kept in a row, and today is open.
    expect(s.current).toBe(4)
    expect(s.longest).toBe(4)
    expect(s.breakNow).toBe(0)
    // 4, 5 and 6 Dec were planned and missed.
    expect(s.longestBreak).toBe(3)
    expect(s.lastTrained).toBe('2026-12-12')
    expect(s.daysSince).toBe(1)
  })

  it('says how long a break has run when the last planned days were missed', () => {
    const s = stats(record({ '2026-12-08': 45, '2026-12-09': 'rest' }))
    // 10, 11 and 12 missed; 9 was rest; today open.
    expect(s.current).toBe(0)
    expect(s.breakNow).toBe(3)
    expect(s.daysSince).toBe(5)
  })

  it('follows a running streak back past the start of the window', () => {
    const days = record({ '2026-12-07': 45, '2026-12-08': 45, '2026-12-09': 45, '2026-12-10': 45, '2026-12-11': 45, '2026-12-12': 45 })
    const s = stats(days, '2026-12-11', TODAY)
    expect(s.current).toBe(6)
    // The longest is never shorter than the run going on now.
    expect(s.longest).toBe(6)
  })

  it('groups weeks from Monday and weekdays from Monday', () => {
    const s = stats(record({ '2026-11-30': 45, '2026-12-07': 45, '2026-12-08': 45 }))
    expect(s.weeks.map((w) => [w.start, w.sessions])).toEqual([['2026-11-30', 1], ['2026-12-07', 2]])
    expect(s.weekdays[0]).toEqual({ dow: 0, planned: 2, kept: 2 })
    expect(s.weekdays[1]).toEqual({ dow: 1, planned: 2, kept: 1 })
    expect(weekStart('2026-12-13')).toBe('2026-12-07')
  })

  it('has nothing to say without a gym box switched on, or before the gym was ever kept', () => {
    const off = DEFAULT_ACTIVITIES.map((a) => (a.id === 'gym' ? { ...a, enabled: false } : a))
    expect(gymStats(off, blankDay, ['2026-12-12'], TODAY, null)).toBeNull()
    const none = stats({})
    expect(none.planned).toBe(0)
    expect(none.consistency).toBeNull()
    expect(none.perWeek).toBeNull()
    expect(none.lastTrained).toBeNull()
  })
})
