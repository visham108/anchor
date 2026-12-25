import { describe, it, expect } from 'vitest'
import {
  scoreWake, scoreSleep, scoreMinutes, scoreSeva, scoreJapa, beyondRounds,
  scoreMorningProgram, scoreSection, scoreInputs, barometerTier, PROGRAM_SECTIONS,
} from '../../src/lib/sadhana/scoring'
import {
  immersionBase, immersionInputs, immersionPct, sadhanaMinutes, wakingMinutes,
} from '../../src/lib/sadhana/immersion'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, EMPTY_PROGRAM, readProgram, type Config } from '../../src/lib/types'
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
    [50, 'Consistent'], [49.9, 'Rebuilding'], [0, 'Rebuilding'],
  ])('%s is %s', (score, want) => expect(barometerTier(score as number)).toBe(want))
  it('is null without a score', () => expect(barometerTier(null)).toBeNull())
})

describe('immersion', () => {
  const inputs = { japaRounds: 18, spiritualMinutes: 40, minutesPerRound: 7.5 }

  it('counts rounds and spiritual minutes against the whole day', () => {
    // 18 × 7.5 + 40 = 175 minutes of 1440.
    expect(immersionPct(inputs)).toBeCloseTo(12.15, 2)
  })

  it('counts every spiritual minute, not only hearing, reading and sevā', () => {
    // Half an hour of kīrtana and ten minutes of śloka are sādhana too.
    const withKirtana = { ...inputs, spiritualMinutes: 40 + 30 + 10 }
    expect(sadhanaMinutes(withKirtana)).toBe(18 * 7.5 + 80)
    expect(immersionPct(withKirtana)).toBeGreaterThan(immersionPct(inputs))
  })

  describe('on a whole day', () => {
    const minutes = (log: Record<string, number>) => (id: string) => log[id] ?? 0
    const sixteen = { ...blankDay('2026-12-07'), japaRounds: 16 }
    const of = (day: typeof sixteen, log: Record<string, number> = {}, config: Config = DEFAULT_CONFIG) =>
      immersionPct(immersionInputs(day, config, minutes(log), DEFAULT_ACTIVITIES), immersionBase(day, config))

    it('takes japa from its rounds, never from its box', () => {
      // The box holds the same time as the rounds; reading both would double it.
      expect(of(sixteen, { japa: 120 })).toBeCloseTo((120 / 1440) * 100, 6)
    })

    it('leaves the morning program to the score', () => {
      // Two and a half hours at the program, japa session included. The
      // rounds already are that japa, so the program's own record adds nothing.
      const attended = {
        ...sixteen,
        morningProgram: program({ mangala: true, japaSession: true, guruPuja: true, bhagavatam: true, minutes: 150 }),
      }
      expect(of(attended)).toBe(of(sixteen))
      // Nor do the old app's 45-minute allowances for an unrecorded morning.
      expect(of({ ...sixteen, morningProgram: program({ mangala: true, guruPuja: true }) })).toBe(of(sixteen))
    })

    it('counts the Ārati box like any other spiritual box', () => {
      // Ticking Maṅgala Ārati fills the box; what the box holds is kīrtana time.
      const withArati = { ...sixteen, morningProgram: program({ mangala: true }) }
      expect(of(withArati, { arati: 45 }) - of(sixteen)).toBeCloseTo((45 / 1440) * 100, 6)
    })

    it('can be a share of the hours awake instead', () => {
      const awake = { ...sixteen, wakeAt: '04:00', sleepAt: '21:30' }
      const waking = { ...DEFAULT_CONFIG, immersionBasis: 'waking' as const }
      expect(immersionBase(awake, waking)).toBe(1050)
      expect(immersionBase(awake, DEFAULT_CONFIG)).toBe(1440)
      // Without both times there is no waking day to measure, so the whole day stands.
      expect(immersionBase(sixteen, waking)).toBe(1440)
      expect(of(awake, {}, waking)).toBeCloseTo((120 / 1050) * 100, 6)
    })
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
