import { describe, expect, it } from 'vitest'
import { percent, shares } from '../../src/lib/percent'
import { plural } from '../../src/lib/plural'
import { blankDay, isTracked, target, minutesReader } from '../../src/lib/day'
import { mergeDay, planMerge } from '../../src/lib/import/merge'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG } from '../../src/lib/types'

const japa = DEFAULT_ACTIVITIES.find((a) => a.id === 'japa')!

describe('percentages that do not overstate', () => {
  it('stays below 100 until the whole is reached', () => {
    expect(percent(647, 650)).toBe(99)
    expect(percent(650, 650)).toBe(100)
    expect(percent(1, 1000)).toBe(1)
    expect(percent(0, 650)).toBe(0)
    expect(percent(5, 0)).toBe(0)
  })

  it('splits a whole into shares that add up to exactly 100', () => {
    for (const parts of [[1, 1, 1], [2, 2, 2, 3], [10, 20, 30, 40], [1, 0, 0], [7, 13, 29, 31, 47]]) {
      const s = shares(parts)
      expect(s.reduce((a, b) => a + b, 0)).toBe(100)
    }
    expect(shares([0, 0])).toEqual([0, 0])
    expect(shares([1, 1, 1])).toEqual([34, 33, 33])
  })
})

it('counts agree with their nouns', () => {
  expect(plural(1, 'round')).toBe('1 round')
  expect(plural(2, 'round')).toBe('2 rounds')
  expect(plural(0, 'note')).toBe('0 notes')
})

describe('the japa box and the rounds give one answer', () => {
  it('asks for the round target at the configured pace, whatever the settings', () => {
    const config = { ...DEFAULT_CONFIG, japaRoundsTarget: 20, minutesPerRound: 8 }
    expect(target(japa, blankDay('2026-11-12'), config)).toBe(160)
    expect(target(japa, { ...blankDay('2026-11-12'), type: 'ek' }, config)).toBe(200)
  })

  it('does so on a non-work day too', () => {
    const config = { ...DEFAULT_CONFIG, offDays: [4] } // 12 Nov 2026 is a Thursday
    expect(target(japa, blankDay('2026-11-12'), config)).toBe(120)
  })
})

it('counts a day with only a bloop as recorded', () => {
  expect(isTracked({ ...blankDay('2026-11-12'), blooped: true })).toBe(true)
  expect(isTracked({ ...blankDay('2026-11-12'), bloopNote: 'Overslept' })).toBe(true)
  expect(isTracked(blankDay('2026-11-12'))).toBe(false)
})

it('reads nothing from a box that is switched off', () => {
  const acts = DEFAULT_ACTIVITIES.map((a) => (a.id === 'seva' ? { ...a, enabled: false } : a))
  const day = { ...blankDay('2026-11-12'), log: { seva: 3600, read: 1800 } }
  const read = minutesReader(acts, day)
  expect(read('seva')).toBe(0)
  expect(read('read')).toBe(30)
})

describe('the day type when two records meet', () => {
  const mine = { ...blankDay('2026-11-12'), log: { read: 600 } }
  const theirs = { ...blankDay('2026-11-12'), type: 'ek' as const }

  it('believes a file that marks Ekādaśī over one that cannot say', () => {
    expect(mergeDay(mine, theirs).day.type).toBe('ek')
  })

  it('keeps the account’s own type when carrying device days up, and says so', () => {
    const { day, conflicts } = mergeDay(mine, theirs, { dayType: 'keep-mine' })
    expect(day.type).toBe('reg')
    expect(conflicts.map((c) => c.field)).toEqual(['day type'])
  })

  it('takes the device’s type for a day the account has not recorded', () => {
    const plan = planMerge({}, [theirs], { dayType: 'keep-mine' })
    expect(plan.added[0]?.type).toBe('ek')
  })
})
