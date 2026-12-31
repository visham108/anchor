import { describe, it, expect } from 'vitest'
import {
  blankDay, target, mins, met, budget, toward,
  openMinutes, isTracked, isOffDay, givenMinutes, withMinutes, withProgram, byCategory,
  withJapaRounds, withJapaMinutes, roundsForMinutes, exactMinutes,
} from '../../src/lib/day'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, EMPTY_PROGRAM, type Config, type Day } from '../../src/lib/types'
import { hm, addDays, daysBetween, weekStart, keysBetween } from '../../src/lib/date'

const acts = DEFAULT_ACTIVITIES
const cfg: Config = DEFAULT_CONFIG
const day = (over: Partial<Day> = {}): Day => ({ ...blankDay('2026-12-07'), ...over })

describe('daily budgets from SPEC §2', () => {
  // 650, where the SPEC says 628. Two deliberate departures: the japa box asks
  // for the 16 rounds that score 100 rather than 17, which took 8 minutes off,
  // and Project work was added afterwards, which put 30 on.
  it('a work day asks for 10h 50m', () => {
    expect(budget(acts, day(), cfg)).toBe(650)
    expect(hm(650)).toBe('10h 50m')
  })

  it('a non-work day also asks for 10h 50m', () => {
    expect(budget(acts, day({ off: true }), cfg)).toBe(650)
  })

  it('Ekādaśī asks for 11h 58m under the 25-round target', () => {
    const japa = acts.find((a) => a.id === 'japa')!
    expect(target(japa, day({ type: 'ek' }), cfg)).toBe(188)
    // Twenty-five rounds are 187.5 minutes: read by the same whole minute, they meet it.
    expect(givenMinutes(japa, day({ type: 'ek', japaRounds: 25 }), cfg)).toBe(188)
    expect(budget(acts, day({ type: 'ek' }), cfg)).toBe(718)
    expect(hm(718)).toBe('11h 58m')
  })

  it('the japa box is exactly the round target, so chanting it fills it', () => {
    const japa = acts.find((a) => a.id === 'japa')!
    expect(japa.minWork).toBe(Math.round(cfg.japaRoundsTarget * cfg.minutesPerRound))
    expect(japa.minWork).toBe(japa.minOff)
  })

  it('a rest day drops the gym box out of the budget', () => {
    expect(budget(acts, day({ gymOff: true }), cfg)).toBe(650 - 45)
    const gym = acts.find((a) => a.id === 'gym')!
    expect(target(gym, day({ gymOff: true }), cfg)).toBe(0)
  })

  it('Story time asks for 15 minutes from the day it joined, and leaves earlier days as they were', () => {
    const story = acts.find((a) => a.id === 'story')!
    expect(story).toMatchObject({ category: 'f', minWork: 15, minOff: 15, enabled: true })
    const before = { ...blankDay('2026-12-23'), log: { story: 20 * 60 } }
    expect(target(story, before, cfg)).toBe(0)
    expect(mins(story, before)).toBe(20)
    expect(budget(acts, blankDay('2026-12-23'), cfg)).toBe(650)
    expect(budget(acts, blankDay('2026-12-24'), cfg)).toBe(665)
    expect(new Set(acts.map((a) => a.position)).size).toBe(acts.length)
  })

  it('a disabled box drops out entirely', () => {
    const without = acts.map((a) => (a.id === 'pod' ? { ...a, enabled: false } : a))
    expect(budget(without, day(), cfg)).toBe(650 - 30)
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

  it('meets a minimum with time over it', () => {
    const d = day({ log: { hear: 90 * 60 } })
    expect(mins(hear, d)).toBe(90)
    expect(met(hear, d, cfg)).toBe(true)
  })

  it('counts time over the minimum as beyond, not toward', () => {
    const d = day({ log: { hear: 50 * 60 } })
    expect(toward(acts, d, cfg)).toBe(30)
    expect(openMinutes(acts, d, cfg)).toBe(650 - 30)
  })

  it('reads japa from its rounds, so a new pace in Settings never unmeets a day kept in full', () => {
    const japa = acts.find((a) => a.id === 'japa')!
    const kept = withJapaRounds(day(), 16, { ...cfg, minutesPerRound: 7.5 })
    const slower = { ...cfg, minutesPerRound: 8 }
    expect(met(japa, kept, slower)).toBe(true)
    expect(toward(acts, kept, slower)).toBe(128)
    expect(exactMinutes('japa', kept, slower)).toBe(128)
  })

  it('never counts an off box as met', () => {
    const gym = acts.find((a) => a.id === 'gym')!
    expect(met(gym, day({ gymOff: true, log: { gym: 99 * 60 } }), cfg)).toBe(false)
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
    expect(byCategory(acts, d)).toEqual({ s: 120, m: 60, f: 30, b: 45, p: 0 })
  })
})

describe('date helpers', () => {
  it('formats durations the way both apps do', () => {
    expect(hm(128)).toBe('2h 08m')
    expect(hm(650)).toBe('10h 50m')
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

describe('ārati fills itself from the morning program', () => {
  const on = { ...EMPTY_PROGRAM, mangala: true as const }
  const off = { ...EMPTY_PROGRAM }

  it('ticking Maṅgala Ārati puts the configured length in the box', () => {
    const d = withProgram(day(), on, cfg)
    expect(mins(acts.find((a) => a.id === 'arati')!, d)).toBe(45)
    expect(d.morningProgram.mangala).toBe(true)
  })

  it('un-ticking takes back exactly what it put there', () => {
    const d = withProgram(withProgram(day(), on, cfg), off, cfg)
    expect(d.log.arati).toBe(0)
  })

  it('leaves a longer entry alone, both ways', () => {
    const longer = { ...day({ log: { arati: 70 * 60 } }), morningProgram: off }
    const ticked = withProgram(longer, on, cfg)
    expect(ticked.log.arati).toBe(70 * 60)
    // And un-ticking does not take 45 off a figure it never wrote.
    expect(withProgram(ticked, off, cfg).log.arati).toBe(70 * 60)
  })

  it('tops a shorter entry up, because attending is at least the ārati', () => {
    const shorter = { ...day({ log: { arati: 10 * 60 } }), morningProgram: off }
    expect(withProgram(shorter, on, cfg).log.arati).toBe(45 * 60)
  })

  it('touches no box when another section is toggled', () => {
    const d = withProgram(day({ log: { arati: 12 * 60 } }), { ...EMPTY_PROGRAM, guruPuja: true }, cfg)
    expect(d.log.arati).toBe(12 * 60)
    expect(d.morningProgram.guruPuja).toBe(true)
  })

  it('does nothing at all when the length is set to zero', () => {
    const none: Config = { ...cfg, aratiMinutes: 0 }
    expect(withProgram(day(), on, none).log.arati).toBeUndefined()
  })
})

describe('japa: the box and the rounds are one answer', () => {
  const cfg = { ...DEFAULT_CONFIG, minutesPerRound: 7.5 }
  const d0 = blankDay('2026-11-12')

  it('rounds set the box to their time, to the second', () => {
    const d = withJapaRounds(d0, 17, cfg)
    expect(d.japaRounds).toBe(17)
    expect(d.log.japa).toBe(17 * 450)
    expect(exactMinutes('japa', d, cfg)).toBe(127.5)
  })

  it('minutes in the box become the nearest whole round', () => {
    expect(withJapaMinutes(d0, 100, cfg).japaRounds).toBe(13)
    expect(exactMinutes('japa', withJapaMinutes(d0, 100, cfg), cfg)).toBe(97.5)
    expect(withJapaMinutes(d0, 120, cfg).japaRounds).toBe(16)
    expect(withJapaMinutes(d0, 3, cfg).japaRounds).toBe(0)
    expect(roundsForMinutes(187.5, cfg)).toBe(25)
  })

  it('never writes more than a box may hold', () => {
    const d = withJapaRounds(d0, 200, cfg)
    expect(d.japaRounds).toBe(200)
    expect(d.log.japa).toBe(900 * 60)
  })

  it('clearing the count leaves the box alone', () => {
    const d = withJapaRounds(withJapaRounds(d0, 16, cfg), null, cfg)
    expect(d.japaRounds).toBeNull()
    expect(d.log.japa).toBe(16 * 450)
  })
})
