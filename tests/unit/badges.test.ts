import { describe, it, expect } from 'vitest'
import { badgesFor, evaluateBadge, evaluateBadges, type BadgeDay, type SealConfig } from '../../src/lib/sadhana/badges'
import { scoreInputs } from '../../src/lib/sadhana/scoring'
import { EMPTY_PROGRAM } from '../../src/lib/types'
import { addDays } from '../../src/lib/date'

const seals: SealConfig = { devoteeType: 'grhastha', japaRoundsTarget: 16 }
const BADGES = badgesFor(seals)
const byId = (id: string) => BADGES.find((b) => b.id === id)!

function mk(date: string, over: Partial<BadgeDay> = {}): BadgeDay {
  const japaRounds = over.japaRounds ?? 16
  return {
    date,
    japaRounds,
    hearingMinutes: over.hearingMinutes ?? 0,
    readingMinutes: over.readingMinutes ?? 0,
    sevaMinutes: over.sevaMinutes ?? 0,
    wakeAt: over.wakeAt ?? '06:00',
    morningProgramScore: over.morningProgramScore ?? 0,
    score: over.score ?? scoreInputs({
      wakeAt: over.wakeAt ?? '06:00',
      sleepAt: '22:00',
      hearingMinutes: over.hearingMinutes ?? 0,
      readingMinutes: over.readingMinutes ?? 0,
      sevaMinutes: over.sevaMinutes ?? 0,
      japaRounds,
      morningProgram: EMPTY_PROGRAM,
      roundTarget: 16,
      devoteeType: 'grhastha',
    }),
  }
}

function run(from: string, n: number, over: Partial<BadgeDay> = {}): BadgeDay[] {
  return Array.from({ length: n }, (_, i) => mk(addDays(from, i), over))
}

describe('consistent chanter', () => {
  const def = byId('consistent-chanter')

  it('needs fourteen days in a row', () => {
    const days = run('2026-11-01', 13)
    const s = evaluateBadge(def, days, seals, '2026-11-13')
    expect(s.currentRun).toBe(13)
    expect(s.active).toBe(false)
    expect(s.timesWon).toBe(0)
  })

  it('is won on the fourteenth', () => {
    const days = run('2026-11-01', 14)
    const s = evaluateBadge(def, days, seals, '2026-11-14')
    expect(s.active).toBe(true)
    expect(s.timesWon).toBe(1)
    expect(s.wonOn).toEqual(['2026-11-14'])
  })

  it('does not win again every day the streak continues', () => {
    const days = run('2026-11-01', 40)
    const s = evaluateBadge(def, days, seals, '2026-12-10')
    expect(s.timesWon).toBe(1)
    expect(s.bestRun).toBe(40)
  })

  it('can be won twice once the streak breaks and a new one completes', () => {
    const days = [
      ...run('2026-01-01', 14),
      mk('2026-01-15', { japaRounds: 4 }), // breaks it
      ...run('2026-01-16', 14),
    ]
    const s = evaluateBadge(def, days, seals, '2026-01-29')
    expect(s.timesWon).toBe(2)
    expect(s.wonOn).toEqual(['2026-01-14', '2026-01-29'])
  })

  it('treats a missing day as a break, not a pause', () => {
    const days = [...run('2026-01-01', 7), ...run('2026-01-10', 7)]
    const s = evaluateBadge(def, days, seals, '2026-01-16')
    expect(s.timesWon).toBe(0)
    expect(s.bestRun).toBe(7)
  })
})

describe('consistent chanter follows the rounds set in Settings', () => {
  const won = (rounds: number, target: number) =>
    evaluateBadges(run('2026-11-01', 14, { japaRounds: rounds }), { ...seals, japaRoundsTarget: target }, '2026-11-14')
      .find((s) => s.def.id === 'consistent-chanter')!

  it('asks for the daily target, and says it', () => {
    expect(won(16, 16)).toMatchObject({ active: true, def: { description: 'Sixteen rounds or more, fourteen days running' } })
    expect(won(16, 20)).toMatchObject({ active: false, def: { description: '20 rounds or more, fourteen days running' } })
    expect(won(20, 20).active).toBe(true)
    expect(won(8, 8).active).toBe(true)
  })
})

describe('the one-day grace period', () => {
  const def = byId('consistent-chanter')

  it('stays active when the last entry was yesterday', () => {
    const days = run('2026-11-01', 20)
    expect(evaluateBadge(def, days, seals, '2026-11-21').active).toBe(true)
  })

  it('stays active at two days', () => {
    const days = run('2026-11-01', 20) // ends 2026-11-20
    expect(evaluateBadge(def, days, seals, '2026-11-22').active).toBe(true)
  })

  it('goes quiet at three', () => {
    const days = run('2026-11-01', 20)
    const s = evaluateBadge(def, days, seals, '2026-11-23')
    expect(s.active).toBe(false)
    expect(s.currentRun).toBe(0)
    // The lifetime win is still on the record.
    expect(s.timesWon).toBe(1)
  })
})

describe('sevā superstar follows the devotee type', () => {
  const def = byId('seva-superstar')
  const days = run('2026-05-01', 10, { sevaMinutes: 60 })

  it('is won by a gṛhastha at an hour a day', () => {
    expect(evaluateBadge(def, days, seals, '2026-05-10').active).toBe(true)
  })

  it('is not won by a temple devotee at the same hour', () => {
    expect(evaluateBadge(def, days, { ...seals, devoteeType: 'temple' }, '2026-05-10').active).toBe(false)
  })
})

describe('perfect week', () => {
  const def = byId('perfect-week')

  const flawless = (date: string): BadgeDay => {
    const program = { mangala: true as const, japaSession: true as const, guruPuja: true as const, bhagavatam: true as const, minutes: null }
    return {
      date,
      japaRounds: 16,
      hearingMinutes: 60,
      readingMinutes: 60,
      sevaMinutes: 60,
      wakeAt: '04:00',
      morningProgramScore: 100,
      score: scoreInputs({
        wakeAt: '04:00', sleepAt: '21:00', hearingMinutes: 60, readingMinutes: 60,
        sevaMinutes: 60, japaRounds: 16, morningProgram: program,
        roundTarget: 16, devoteeType: 'grhastha',
      }),
    }
  }

  it('needs all seven categories at 100 for seven days', () => {
    const days = Array.from({ length: 7 }, (_, i) => flawless(addDays('2026-06-01', i)))
    expect(evaluateBadge(def, days, seals, '2026-06-07').active).toBe(true)
  })

  it('is denied by a single imperfect category', () => {
    const days = Array.from({ length: 7 }, (_, i) => flawless(addDays('2026-06-01', i)))
    days[3] = { ...days[3], score: scoreInputs({
      wakeAt: '04:45', sleepAt: '21:00', hearingMinutes: 60, readingMinutes: 60,
      sevaMinutes: 60, japaRounds: 16,
      morningProgram: { mangala: true, japaSession: true, guruPuja: true, bhagavatam: true, minutes: null },
      roundTarget: 16, devoteeType: 'grhastha',
    }) }
    expect(evaluateBadge(def, days, seals, '2026-06-07').active).toBe(false)
  })

  it('is denied when a category was never recorded', () => {
    const days = Array.from({ length: 7 }, (_, i) => flawless(addDays('2026-06-01', i)))
    days[0] = { ...days[0], score: scoreInputs({
      wakeAt: null, sleepAt: '21:00', hearingMinutes: 60, readingMinutes: 60,
      sevaMinutes: 60, japaRounds: 16,
      morningProgram: { mangala: true, japaSession: true, guruPuja: true, bhagavatam: true, minutes: null },
      roundTarget: 16, devoteeType: 'grhastha',
    }) }
    expect(evaluateBadge(def, days, seals, '2026-06-07').active).toBe(false)
  })
})

describe('the whole set', () => {
  it('returns one status per badge, in display order', () => {
    const all = evaluateBadges(run('2026-01-01', 5), seals, '2026-01-05')
    expect(all).toHaveLength(8)
    expect(all.map((s) => s.def.id)).toEqual(BADGES.map((b) => b.id))
  })

  it('sorts days it is handed out of order', () => {
    const days = run('2026-01-01', 14).reverse()
    const s = evaluateBadges(days, seals, '2026-01-14').find((x) => x.def.id === 'consistent-chanter')!
    expect(s.timesWon).toBe(1)
  })

  it('awards the soldier for thirty unbroken days of anything', () => {
    const s = evaluateBadges(run('2026-02-01', 30, { japaRounds: 1 }), seals, '2026-03-02')
      .find((x) => x.def.id === 'sadhana-soldier')!
    expect(s.active).toBe(true)
    expect(s.timesWon).toBe(1)
  })
})
