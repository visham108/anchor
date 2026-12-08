import { describe, it, expect } from 'vitest'
import {
  blankDay, target, mins, met, prog, budget, extra, logged, toward,
  openMinutes, isTracked, allMet, isOffDay, ekadasiJapaMinutes, withMinutes, byCategory,
} from '../../src/lib/day'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Config, type Day } from '../../src/lib/types'
import { hm, addDays, daysBetween, weekStart, keysBetween } from '../../src/lib/date'

const acts = DEFAULT_ACTIVITIES
const cfg: Config = DEFAULT_CONFIG
const day = (over: Partial<Day> = {}): Day => ({ ...blankDay('2026-12-07'), ...over })

describe('daily budgets from SPEC §2', () => {
  it('a work day asks for 10h 28m', () => {
    expect(budget(acts, day(), cfg)).toBe(628)
    expect(hm(628)).toBe('10h 28m')
  })

  it('a non-work day also asks for 10h 28m', () => {
    expect(budget(acts, day({ off: true }), cfg)).toBe(628)
  })

  it('Ekādaśī asks for 11h 28m under the 25-round target', () => {
    expect(ekadasiJapaMinutes(cfg)).toBe(188)
    expect(budget(acts, day({ type: 'ek' }), cfg)).toBe(688)
    expect(hm(688)).toBe('11h 28m')
  })

  it('a rest day drops the gym box out of the budget', () => {
    expect(budget(acts, day({ gymOff: true }), cfg)).toBe(628 - 45)
    const gym = acts.find((a) => a.id === 'gym')!
    expect(target(gym, day({ gymOff: true }), cfg)).toBe(0)
  })

  it('a disabled box drops out entirely', () => {
    const without = acts.map((a) => (a.id === 'pod' ? { ...a, enabled: false } : a))
    expect(budget(without, day(), cfg)).toBe(628 - 30)
  })
})

describe('non-work days', () => {
  it('uses the weekday default when no explicit choice is made', () => {
    const sundays: Config = { ...cfg, offDays: [0] }
    expect(isOffDay(day({ date: '2026-12-06' }), sundays)).toBe(true) // a Sunday
    expect(isOffDay(day({ date: '2026-12-07' }), sundays)).toBe(false)
  })

  it('always lets an explicit choice win', () => {
    const sundays: Config = { ...cfg, offDays: [0] }
    expect(isOffDay(day({ date: '2026-12-06', off: false }), sundays)).toBe(false)
    expect(isOffDay(day({ date: '2026-12-07', off: true }), sundays)).toBe(true)
  })

  it('moves the work box from 2h to 30m', () => {
    const work = acts.find((a) => a.id === 'work')!
    expect(target(work, day(), cfg)).toBe(120)
    expect(target(work, day({ off: true }), cfg)).toBe(30)
  })
})

describe('progress against a minimum', () => {
  const hear = acts.find((a) => a.id === 'hear')!

  it('caps progress at the minimum', () => {
    const d = day({ log: { hear: 90 * 60 } })
    expect(mins(hear, d)).toBe(90)
    expect(prog(hear, d, cfg)).toBe(1)
    expect(met(hear, d, cfg)).toBe(true)
  })

  it('counts time over the minimum as beyond, not toward', () => {
    const d = day({ log: { hear: 50 * 60 } })
    expect(toward(acts, d, cfg)).toBe(30)
    expect(extra(acts, d, cfg)).toBe(20)
    expect(logged(acts, d)).toBe(50)
    expect(openMinutes(acts, d, cfg)).toBe(628 - 30)
  })

  it('never counts an off box as met', () => {
    const gym = acts.find((a) => a.id === 'gym')!
    expect(met(gym, day({ gymOff: true, log: { gym: 99 * 60 } }), cfg)).toBe(false)
  })

  it('reports all minimums met only when every live box is met', () => {
    const full: Record<string, number> = {}
    for (const a of acts) full[a.id] = target(a, day(), cfg) * 60
    expect(allMet(acts, day({ log: full }), cfg)).toBe(true)
    delete full.shloka
    expect(allMet(acts, day({ log: full }), cfg)).toBe(false)
  })
})

describe('tracked days', () => {
  it('an empty day is not tracked', () => {
    expect(isTracked(blankDay('2026-12-07'))).toBe(false)
    expect(isTracked(undefined)).toBe(false)
  })

  it('any logged minute makes it tracked', () => {
    expect(isTracked(day({ log: { hear: 60 } }))).toBe(true)
  })

  it('a sādhana-only entry counts as tracked', () => {
    expect(isTracked(day({ japaRounds: 17 }))).toBe(true)
    expect(isTracked(day({ wakeAt: '04:20' }))).toBe(true)
  })
})

describe('writing minutes', () => {
  it('clamps to the input range and stores seconds', () => {
    expect(withMinutes(day(), 'hear', 45).log.hear).toBe(2700)
    expect(withMinutes(day(), 'hear', -5).log.hear).toBe(0)
    expect(withMinutes(day(), 'hear', 5000).log.hear).toBe(900 * 60)
  })
})

describe('category totals', () => {
  it('sums minutes by category', () => {
    const d = day({ log: { japa: 120 * 60, work: 60 * 60, teach: 30 * 60, gym: 45 * 60 } })
    expect(byCategory(acts, d)).toEqual({ s: 120, m: 60, f: 30, b: 45 })
  })
})

describe('date helpers', () => {
  it('formats durations the way both apps do', () => {
    expect(hm(128)).toBe('2h 08m')
    expect(hm(628)).toBe('10h 28m')
    expect(hm(45)).toBe('45m')
    expect(hm(0)).toBe('0m')
  })

  it('crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
  })

  it('counts whole days regardless of daylight saving', () => {
    expect(daysBetween('2026-03-28', '2026-03-29')).toBe(1)
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2)
    expect(daysBetween('2026-01-01', '2026-12-07')).toBe(340)
  })

  it('starts weeks on Monday', () => {
    expect(weekStart('2026-12-07')).toBe('2026-12-07') // a Monday
    expect(weekStart('2026-12-06')).toBe('2026-11-30') // a Sunday
  })

  it('lists an inclusive range', () => {
    expect(keysBetween('2026-12-05', '2026-12-08')).toEqual(['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'])
  })
})
