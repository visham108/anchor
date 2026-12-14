import { describe, it, expect } from 'vitest'
import { groupSummary, japaStatus, japaSummary, programSummary, scoreSummary, wakeBedSummary } from '../../src/lib/sadhana/summaries'
import { DEFAULT_CONFIG, EMPTY_PROGRAM } from '../../src/lib/types'
import { blankDay } from '../../src/lib/day'

const day = (rounds: number | null, type: 'reg' | 'ek' = 'reg') => ({ ...blankDay('2026-03-02'), japaRounds: rounds, type })
const goal = DEFAULT_CONFIG.japaRoundsTarget

describe('japa status and summary', () => {
  it('says where the rounds stand', () => {
    expect(japaStatus(day(null), DEFAULT_CONFIG)).toBe(`Full marks at ${goal}`)
    expect(japaStatus(day(goal - 4), DEFAULT_CONFIG)).toBe(`4 to go of ${goal}`)
    expect(japaStatus(day(goal), DEFAULT_CONFIG)).toBe('Full marks')
    expect(japaStatus(day(goal + 2), DEFAULT_CONFIG)).toBe('Full marks, and 2 beyond')
  })

  it('folds to what was chanted', () => {
    expect(japaSummary(day(null), DEFAULT_CONFIG)).toBe('Not recorded yet')
    expect(japaSummary(day(12), DEFAULT_CONFIG)).toBe(`12 of ${goal} rounds`)
    expect(japaSummary(day(goal), DEFAULT_CONFIG)).toBe(`${goal} rounds, full marks`)
    expect(japaSummary(day(goal + 2), DEFAULT_CONFIG)).toBe(`${goal + 2} rounds, full marks, and 2 beyond`)
  })

  it('counts against the Ekādaśī target on an Ekādaśī', () => {
    const ek = DEFAULT_CONFIG.japaEkadasiRounds
    expect(japaSummary(day(4, 'ek'), DEFAULT_CONFIG)).toBe(`4 of ${ek} rounds`)
  })
})

describe('wake and bed summary', () => {
  it('names whichever half is known', () => {
    expect(wakeBedSummary('04:35', '21:50')).toBe('Woke 04:35, in bed 21:50')
    expect(wakeBedSummary('04:35', null)).toBe('Woke 04:35')
    expect(wakeBedSummary(null, '21:50')).toBe('In bed 21:50')
    expect(wakeBedSummary(null, null)).toBe('Not recorded yet')
    expect(wakeBedSummary('nonsense', undefined)).toBe('Not recorded yet')
  })
})

describe('morning program summary', () => {
  it('adds the points and the bloop', () => {
    expect(programSummary(EMPTY_PROGRAM, false)).toBe('0 of 100 points')
    expect(programSummary({ ...EMPTY_PROGRAM, mangala: true, guruPuja: true }, false)).toBe('70 of 100 points')
    expect(programSummary(EMPTY_PROGRAM, true)).toBe('0 of 100 points, bloop marked')
  })
})

describe('score summary', () => {
  it('gives the score and the immersion', () => {
    expect(scoreSummary(null, 0)).toBe('Nothing recorded yet')
    expect(scoreSummary(92.44, 18.21)).toBe('Score 92.4, sādhana immersion 18.2%')
    expect(scoreSummary(80, 0)).toBe('Score 80.0')
    expect(scoreSummary(null, 5)).toBe('Sādhana immersion 5.0%')
  })
})

describe('group summary', () => {
  it('leads with everything given, beyond the minimums included', () => {
    expect(groupSummary({ given: 65, got: 45, want: 45 })).toBe('1h 05m given, every minimum met')
    expect(groupSummary({ given: 45, got: 45, want: 45 })).toBe('45m given, every minimum met')
  })

  it('says what is still open when a minimum is not met', () => {
    expect(groupSummary({ given: 0, got: 0, want: 45 })).toBe('0m given, 45m still open')
    // One box over its minimum, another under it: the total is the hour and
    // more given, and what is open is the other box's shortfall.
    expect(groupSummary({ given: 95, got: 60, want: 75 })).toBe('1h 35m given, 15m still open')
  })

  it('names a resting day, with the time given on it', () => {
    expect(groupSummary({ given: 0, got: 0, want: 0 })).toBe('Resting today')
    expect(groupSummary({ given: 65, got: 0, want: 0 })).toBe('1h 05m given, resting today')
  })
})
