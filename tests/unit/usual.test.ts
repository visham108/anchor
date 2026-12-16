import { describe, expect, it } from 'vitest'
import { blankDay } from '../../src/lib/day'
import { addDays } from '../../src/lib/date'
import type { Day } from '../../src/lib/types'
import { USUAL_DAYS, USUAL_LOOKBACK, usualBed, usualRounds, usualWake } from '../../src/lib/sadhana/usual'
import { japaSummary, wakeBedSummary } from '../../src/lib/sadhana/summaries'
import { DEFAULT_CONFIG } from '../../src/lib/types'

const TODAY = '2026-03-20'

/** A made-up record: `days[i]` is the day i+1 days before TODAY. */
function store(days: Array<Partial<Day>>): (d: string) => Day {
  const map = new Map<string, Day>()
  days.forEach((p, i) => {
    const date = addDays(TODAY, -(i + 1))
    map.set(date, { ...blankDay(date), ...p })
  })
  return (d) => map.get(d) ?? blankDay(d)
}

describe('usual values', () => {
  it('is nothing on a record with nothing in it', () => {
    const dayFor = store([])
    expect(usualWake(TODAY, dayFor)).toBeNull()
    expect(usualBed(TODAY, dayFor)).toBeNull()
    expect(usualRounds(TODAY, dayFor, 'reg')).toBeNull()
  })

  it('takes the median wake time, not the mean, so one late morning does not move it', () => {
    const dayFor = store([{ wakeAt: '04:20' }, { wakeAt: '04:30' }, { wakeAt: '09:50' }])
    expect(usualWake(TODAY, dayFor)).toBe('04:30')
  })

  it('never reads the day it is for', () => {
    const map = new Map<string, Day>([[TODAY, { ...blankDay(TODAY), wakeAt: '07:00', japaRounds: 2 }]])
    const dayFor = (d: string) => map.get(d) ?? blankDay(d)
    expect(usualWake(TODAY, dayFor)).toBeNull()
    expect(usualRounds(TODAY, dayFor, 'reg')).toBeNull()
  })

  it('skips days that did not record the field', () => {
    const dayFor = store([{ wakeAt: '04:10' }, {}, {}, { wakeAt: '04:30' }])
    expect(usualWake(TODAY, dayFor)).toBe('04:20')
  })

  it('reads a bedtime after midnight as late, not early', () => {
    const dayFor = store([{ sleepAt: '23:30' }, { sleepAt: '00:30' }, { sleepAt: '23:50' }])
    expect(usualBed(TODAY, dayFor)).toBe('23:50')
    const late = store([{ sleepAt: '23:40' }, { sleepAt: '00:20' }])
    expect(usualBed(TODAY, late)).toBe('00:00')
  })

  it('uses only the latest 30 recorded days', () => {
    const recent = Array.from({ length: USUAL_DAYS }, () => ({ japaRounds: 16 }))
    const older = Array.from({ length: 20 }, () => ({ japaRounds: 4 }))
    expect(usualRounds(TODAY, store([...recent, ...older]), 'reg')).toBe(16)
  })

  it('stops looking after a long gap', () => {
    const gap = Array.from({ length: USUAL_LOOKBACK }, () => ({}))
    expect(usualWake(TODAY, store([...gap, { wakeAt: '04:00' }]))).toBeNull()
  })

  it('reads Ekādaśī rounds from Ekādaśī days alone', () => {
    const dayFor = store([
      { japaRounds: 16 }, { japaRounds: 16 }, { type: 'ek', japaRounds: 25 }, { japaRounds: 17 }, { type: 'ek', japaRounds: 27 },
    ])
    expect(usualRounds(TODAY, dayFor, 'reg')).toBe(16)
    expect(usualRounds(TODAY, dayFor, 'ek')).toBe(26)
  })

  it('rounds a median of rounds to a whole round', () => {
    expect(usualRounds(TODAY, store([{ japaRounds: 15 }, { japaRounds: 16 }]), 'reg')).toBe(16)
  })
})

describe('summaries with a usual value on offer', () => {
  it('says what is usual while nothing is recorded', () => {
    expect(wakeBedSummary(null, null, { wake: '04:30', bed: '21:45' })).toBe('Not recorded yet, usually up 04:30, in bed 21:45')
    expect(wakeBedSummary(null, null, { wake: '04:30', bed: null })).toBe('Not recorded yet, usually up 04:30')
    expect(japaSummary(blankDay(TODAY), DEFAULT_CONFIG, 16)).toBe('Not recorded yet, usually 16')
  })

  it('says what was recorded once anything is', () => {
    expect(wakeBedSummary('04:40', null, { wake: '04:30', bed: '21:45' })).toBe('Woke 04:40')
    expect(japaSummary({ ...blankDay(TODAY), japaRounds: 8 }, DEFAULT_CONFIG, 16)).toBe('8 of 16 rounds')
  })
})
