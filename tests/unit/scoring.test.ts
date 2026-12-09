import { describe, it, expect } from 'vitest'
import {
  scoreWake, scoreSleep, scoreMinutes, scoreSeva, scoreJapa, beyondRounds,
  scoreMorningProgram, scoreSection, scoreInputs, barometerTier, PROGRAM_SECTIONS,
} from '../../src/lib/sadhana/scoring'
import { immersionPct, sadhanaMinutes, wakingMinutes, programMinutes } from '../../src/lib/sadhana/immersion'
import { EMPTY_PROGRAM, readProgram } from '../../src/lib/types'
import { blankDay } from '../../src/lib/day'

const program = (p: Partial<typeof EMPTY_PROGRAM>) => ({ ...EMPTY_PROGRAM, ...p })

describe('wake score boundaries', () => {
  it.each([
    ['00:59', 0], ['01:00', 100], ['04:00', 100], ['04:01', 80], ['04:30', 80],
    ['04:31', 60], ['05:00', 60], ['05:01', 40], ['06:00', 40], ['06:01', 20],
    ['07:00', 20], ['07:01', 0], ['14:30', 0],
  ])('%s scores %i', (t, want) => expect(scoreWake(t)).toBe(want))

  it('is null when unknown', () => {
    expect(scoreWake(null)).toBeNull()
    expect(scoreWake('nonsense')).toBeNull()
  })
})

describe('sleep score boundaries', () => {
  it.each([
    ['18:59', 0], ['19:00', 100], ['21:30', 100], ['21:31', 80], ['22:00', 80],
    ['22:01', 60], ['22:30', 60], ['22:31', 40], ['23:00', 40], ['23:01', 20],
    ['23:59', 20], ['00:00', 0], ['03:00', 0],
  ])('%s scores %i', (t, want) => expect(scoreSleep(t)).toBe(want))
})

describe('hearing and reading', () => {
  it.each([[0, 0], [1, 20], [14, 20], [15, 40], [29, 40], [30, 60], [44, 60], [45, 80], [59, 80], [60, 100], [600, 100]])(
    '%i min scores %i', (m, want) => expect(scoreMinutes(m)).toBe(want),
  )
})

describe('sevā by devotee type', () => {
  it.each([[0, 0], [1, 20], [14, 20], [15, 40], [29, 40], [30, 60], [44, 60], [45, 80], [59, 80], [60, 100]])(
    'gṛhastha %i min scores %i', (m, want) => expect(scoreSeva(m, 'grhastha')).toBe(want),
  )
  it.each([[0, 0], [59, 20], [60, 40], [119, 40], [120, 60], [239, 60], [240, 80], [359, 80], [360, 100]])(
    'temple %i min scores %i', (m, want) => expect(scoreSeva(m, 'temple')).toBe(want),
  )
})

describe('japa, capped at 100', () => {
  it('reproduces the original tiers on a regular day', () => {
    expect(scoreJapa(0, 16)).toBe(0)
    expect(scoreJapa(1, 16)).toBe(10)
    expect(scoreJapa(3, 16)).toBe(10)
    expect(scoreJapa(4, 16)).toBe(25)
    expect(scoreJapa(7, 16)).toBe(25)
    expect(scoreJapa(8, 16)).toBe(50)
    expect(scoreJapa(15, 16)).toBe(50)
    expect(scoreJapa(16, 16)).toBe(100)
  })

  it('never exceeds 100, however many rounds', () => {
    for (const r of [17, 24, 25, 32, 108]) expect(scoreJapa(r, 16)).toBe(100)
  })

  it('reports the surplus as beyond instead of extra score', () => {
    expect(beyondRounds(17, 16)).toBe(1)
    expect(beyondRounds(30, 16)).toBe(14)
    expect(beyondRounds(12, 16)).toBe(0)
  })

  it('moves the bar to 25 on Ekādaśī', () => {
    expect(scoreJapa(24, 25)).toBe(50)
    expect(scoreJapa(25, 25)).toBe(100)
    expect(scoreJapa(26, 25)).toBe(100)
    expect(beyondRounds(26, 25)).toBe(1)
  })
})

describe('morning program', () => {
  it('gives full points for an untimed attendance', () => {
    expect(scoreMorningProgram(program({ mangala: true }))).toBe(50)
    expect(scoreMorningProgram(program({ mangala: true, japaSession: true, guruPuja: true, bhagavatam: true }))).toBe(100)
    expect(scoreMorningProgram(EMPTY_PROGRAM)).toBe(0)
  })

  it('scores a part by being there, with no arrival time to tier', () => {
    // Times were dropped: each part is worth its full points for attending.
    const spec = PROGRAM_SECTIONS.find((s) => s.key === 'guruPuja')!
    expect(scoreSection(true, spec)).toBe(20)
    expect(scoreSection(false, spec)).toBe(0)
    expect(PROGRAM_SECTIONS.reduce((n, s) => n + s.max, 0)).toBe(100)
  })

  it('does not let the total minutes change the score', () => {
    expect(scoreMorningProgram(program({ mangala: true, minutes: 200 }))).toBe(50)
    expect(scoreMorningProgram(program({ minutes: 90 }))).toBe(0)
  })

  it('reads an arrival time saved before times were dropped as attended', () => {
    const old = readProgram({ mangala: '04:28', japaSession: true, guruPuja: false, bhagavatam: '' })
    expect(old).toEqual({ mangala: true, japaSession: true, guruPuja: false, bhagavatam: false, minutes: null })
    expect(readProgram({ minutes: 95.4 }).minutes).toBe(95)
    expect(readProgram({ minutes: 0 }).minutes).toBeNull()
    expect(readProgram({ minutes: 5000 }).minutes).toBe(360)
    expect(readProgram(null)).toEqual(EMPTY_PROGRAM)
  })
})

describe('overall score', () => {
  const base = {
    wakeAt: '04:00', sleepAt: '21:00', hearingMinutes: 60, readingMinutes: 60,
    sevaMinutes: 60, japaRounds: 16, morningProgram: program({ mangala: true, japaSession: true, guruPuja: true, bhagavatam: true }),
    roundTarget: 16, devoteeType: 'grhastha' as const,
  }

  it('reaches exactly 100 on a flawless day and never more', () => {
    const s = scoreInputs(base)
    expect(s.overall).toBe(100)
    expect(s.missing).toEqual([])
  })

  it('stays at 100 when rounds go far beyond the target', () => {
    const s = scoreInputs({ ...base, japaRounds: 64 })
    expect(s.overall).toBe(100)
    expect(s.beyondRounds).toBe(48)
  })

  it('leaves missing inputs out of the mean rather than scoring them zero', () => {
    const s = scoreInputs({ ...base, wakeAt: null, sleepAt: null })
    expect(s.missing).toEqual(['wake', 'sleep'])
    expect(s.overall).toBe(100) // the five known components are all perfect
  })

  it('averages the components it has', () => {
    const s = scoreInputs({ ...base, hearingMinutes: 0, readingMinutes: 0 })
    expect(s.overall).toBeCloseTo((100 + 100 + 0 + 0 + 100 + 100 + 100) / 7, 6)
  })
})

describe('barometer tiers', () => {
  it.each([
    [100, 'Extraordinary'], [99.9, 'Excellent'], [90, 'Excellent'],
    [89.9, 'Good Standing'], [70, 'Good Standing'], [69.9, 'Consistent'],
    [50, 'Consistent'], [49.9, 'Needs Improvement'], [0, 'Needs Improvement'],
  ])('%s is %s', (score, want) => expect(barometerTier(score as number)).toBe(want))
  it('is null without a score', () => expect(barometerTier(null)).toBeNull())
})

describe('immersion', () => {
  const inputs = {
    japaRounds: 18, spiritualMinutes: 40, aratiMinutes: 0,
    morningProgram: EMPTY_PROGRAM, minutesPerRound: 7.5,
  }

  it('counts rounds and spiritual minutes against the whole day', () => {
    // 18 × 7.5 + 40 = 175 minutes of 1440.
    expect(immersionPct(inputs)).toBeCloseTo(12.15, 2)
  })

  it('counts every spiritual minute, not only hearing, reading and sevā', () => {
    // Half an hour of kīrtana and ten minutes of śloka are sādhana too.
    const withKirtana = { ...inputs, spiritualMinutes: 40 + 30 + 10, aratiMinutes: 30 }
    expect(sadhanaMinutes(withKirtana)).toBe(18 * 7.5 + 80)
    expect(immersionPct(withKirtana)).toBeGreaterThan(immersionPct(inputs))
  })

  it('adds 45 minutes each for maṅgala ārati and guru pūjā only', () => {
    expect(programMinutes(program({ mangala: true }))).toBe(45)
    expect(programMinutes(program({ mangala: true, guruPuja: true }))).toBe(90)
    // Japa session and Bhāgavatam are already counted through rounds and hearing.
    expect(programMinutes(program({ japaSession: true, bhagavatam: true }))).toBe(0)
  })

  it('does not count maṅgala ārati twice once the Ārati box records it', () => {
    // Attending fills the box, so the box is the record and the program adds
    // nothing on top of it.
    expect(programMinutes(program({ mangala: true }), 45)).toBe(0)
    expect(programMinutes(program({ mangala: true }), 60)).toBe(0)
    // Attended but nothing logged: the three quarters of an hour still count.
    expect(programMinutes(program({ mangala: true }), 0)).toBe(45)
  })

  it('counts the total when one is given, less the ārati the box holds', () => {
    // Two and a half hours at the program; ticking Maṅgala put 45 in the box.
    expect(programMinutes(program({ mangala: true, minutes: 150 }), 45)).toBe(105)
    // An evening kīrtana in the same box is not taken off the program.
    expect(programMinutes(program({ mangala: true, minutes: 150 }), 105)).toBe(105)
    // Not at Maṅgala Ārati: the box is someone else's time, the total stands.
    expect(programMinutes(program({ guruPuja: true, bhagavatam: true, minutes: 90 }), 30)).toBe(90)
    // A total replaces the estimates rather than adding to them.
    expect(programMinutes(program({ mangala: true, guruPuja: true, minutes: 60 }), 0)).toBe(60)
    // Logged less than it takes: the remainder is still immersion.
    expect(programMinutes(program({ mangala: true }), 20)).toBe(25)
    // An hour of kīrtana and maṅgala attended is an hour, not an hour and three quarters.
    const day = { ...inputs, spiritualMinutes: 60, aratiMinutes: 60, morningProgram: program({ mangala: true }) }
    expect(sadhanaMinutes(day)).toBe(18 * 7.5 + 60)
  })

  it('measures waking minutes across midnight', () => {
    const d = { ...blankDay('2026-12-07'), wakeAt: '08:00', sleepAt: '02:50' }
    expect(wakingMinutes(d)).toBe(1130)
    const e = { ...blankDay('2026-12-07'), wakeAt: '04:00', sleepAt: '21:30' }
    expect(wakingMinutes(e)).toBe(1050)
  })

  it('is null when either end of the day is unknown', () => {
    expect(wakingMinutes(blankDay('2026-12-07'))).toBeNull()
  })
})
