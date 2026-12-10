import { describe, expect, it } from 'vitest'
import { blankDay } from '../../src/lib/day'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Activity, type Day } from '../../src/lib/types'
import { boxStats, byWeekday, categorySplit, engagedPerDay } from '../../src/lib/insights/boxes'
import { resolveRange, settledDays, spanLabel } from '../../src/lib/insights/range'
import { nightMinutes, median, sadhanaSeries, sadhanaSummary } from '../../src/lib/insights/sadhana'
import { buildFindings, compareSplit, enough, MIN_DAYS } from '../../src/lib/insights/together'

const TODAY = '2026-12-08'

/** Two boxes is enough to test the arithmetic, and keeps the sums readable. */
const BOXES: Activity[] = [
  { id: 'read', name: 'Reading', description: '', category: 's', minWork: 30, minOff: 60, position: 1, enabled: true },
  { id: 'gym', name: 'Gym', description: '', category: 'b', minWork: 45, minOff: 45, position: 2, enabled: true },
]

function days(entries: Record<string, Partial<Day>>): (date: string) => Day {
  return (date) => ({ ...blankDay(date), ...(entries[date] ?? {}) })
}

describe('ranges', () => {
  it('counts a window back from today, today included', () => {
    const r = resolveRange('7', TODAY)
    expect(r.from).toBe('2026-12-02')
    expect(r.to).toBe(TODAY)
  })

  it('starts the month and the year where they start', () => {
    expect(resolveRange('month', TODAY).from).toBe('2026-12-01')
    expect(resolveRange('year', TODAY).from).toBe('2026-01-01')
  })

  it('never lets a custom range run past today, or backwards', () => {
    expect(resolveRange('custom', TODAY, { to: '2027-05-01' }).to).toBe(TODAY)
    const back = resolveRange('custom', TODAY, { from: '2026-12-05', to: '2026-12-01' })
    expect(back.from <= back.to).toBe(true)
  })

  it('says each part of a custom range once', () => {
    expect(spanLabel('2026-11-10', '2026-11-16')).toBe('10–16 November 2026')
    expect(spanLabel('2026-11-10', '2026-12-16')).toBe('10 Nov – 16 Dec 2026')
    expect(spanLabel('2025-12-28', '2026-01-04')).toBe('28 Dec 2025 – 4 Jan 2026')
    expect(spanLabel('2026-11-10', '2026-11-10')).toBe('10 November 2026')
  })

  it('gives the custom preset that same phrase', () => {
    expect(resolveRange('custom', TODAY, { from: '2026-11-10', to: '2026-11-16' }).label)
      .toBe('10–16 November 2026')
  })

  it('leaves today out of the settled days', () => {
    const settled = settledDays(resolveRange('7', TODAY), TODAY)
    expect(settled).toHaveLength(6)
    expect(settled).not.toContain(TODAY)
  })
})

describe('box statistics', () => {
  const range = resolveRange('7', TODAY)

  it('counts a minimum as met only when it was reached', () => {
    const lookup = days({
      '2026-12-02': { log: { read: 30 * 60 } },
      '2026-12-03': { log: { read: 29 * 60 } },
      '2026-12-04': { log: { read: 60 * 60 } },
    })
    const [reading] = boxStats(BOXES, lookup, DEFAULT_CONFIG, range, TODAY)
    expect(reading.metDays).toBe(2)
    expect(reading.askedDays).toBe(6)
    expect(reading.totalMinutes).toBe(119)
    expect(reading.beyondMinutes).toBe(30)
  })

  it('shows today but never counts it', () => {
    const lookup = days({ [TODAY]: { log: { read: 60 * 60 } } })
    const [reading] = boxStats(BOXES, lookup, DEFAULT_CONFIG, range, TODAY)
    expect(reading.cells).toHaveLength(7)
    expect(reading.cells[6].isToday).toBe(true)
    expect(reading.metDays).toBe(0)
    expect(reading.askedDays).toBe(6)
  })

  it('does not let a rest day break a run', () => {
    const lookup = days({
      '2026-12-02': { log: { gym: 45 * 60 } },
      '2026-12-03': { gymOff: true },
      '2026-12-04': { log: { gym: 45 * 60 } },
      '2026-12-05': { log: { gym: 45 * 60 } },
      '2026-12-06': { log: { gym: 45 * 60 } },
      '2026-12-07': { log: { gym: 45 * 60 } },
    })
    const gym = boxStats(BOXES, lookup, DEFAULT_CONFIG, range, TODAY)[1]
    expect(gym.currentRun).toBe(5)
    expect(gym.longestRun).toBe(5)
    expect(gym.cells[1].state).toBe('resting')
  })

  it('tells a day with nothing recorded from a day with a zero', () => {
    const lookup = days({ '2026-12-02': { log: { gym: 10 * 60 } } })
    const [reading] = boxStats(BOXES, lookup, DEFAULT_CONFIG, range, TODAY)
    // The 2nd is tracked because the gym was logged, so reading reads as empty.
    expect(reading.cells[0].state).toBe('empty')
    expect(reading.cells[1].state).toBe('untracked')
  })

  it('honours the non-work minimum when a day is marked non-work', () => {
    const lookup = days({ '2026-12-02': { off: true, log: { read: 45 * 60 } } })
    const [reading] = boxStats(BOXES, lookup, DEFAULT_CONFIG, range, TODAY)
    expect(reading.cells[0].target).toBe(60)
    expect(reading.cells[0].state).toBe('partial')
  })

  it('splits the time by category, to a whole', () => {
    const lookup = days({ '2026-12-02': { log: { read: 60 * 60, gym: 20 * 60 } } })
    const split = categorySplit(boxStats(BOXES, lookup, DEFAULT_CONFIG, range, TODAY))
    const spiritual = split.find((s) => s.key === 's')!
    const body = split.find((s) => s.key === 'b')!
    expect(spiritual.minutes).toBe(60)
    expect(body.minutes).toBe(20)
    expect(spiritual.share + body.share).toBeCloseTo(1, 10)
  })

  it('averages by weekday over tracked days only', () => {
    // 2026-12-02 is a Wednesday.
    const lookup = days({ '2026-12-02': { log: { read: 40 * 60 } } })
    const totals = engagedPerDay(BOXES, lookup, DEFAULT_CONFIG, range, TODAY)
    const wed = byWeekday(totals).find((w) => w.name === 'Wed')!
    expect(wed.days).toBe(1)
    expect(wed.average).toBe(40)
    expect(byWeekday(totals).find((w) => w.name === 'Thu')!.days).toBe(0)
  })

  it('reads the day budget, not a fixed one, when Ekādaśī moves it', () => {
    const lookup = days({ '2026-12-04': { type: 'ek' } })
    const totals = engagedPerDay(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range, TODAY)
    const normal = totals.find((t) => t.date === '2026-12-03')!
    const ekadasi = totals.find((t) => t.date === '2026-12-04')!
    // 25 rounds at 7.5 minutes is 188, against the regular 120.
    expect(ekadasi.budget - normal.budget).toBe(68)
  })
})

describe('sādhana statistics', () => {
  const range = resolveRange('7', TODAY)

  it('reads a bedtime after midnight as late, not early', () => {
    expect(nightMinutes('23:00')).toBe(23 * 60)
    expect(nightMinutes('00:30')).toBe(24 * 60 + 30)
    expect(nightMinutes('11:59')).toBe(35 * 60 + 59)
    expect(nightMinutes(null)).toBeNull()
  })

  it('takes the middle of an even list as the mean of the two', () => {
    expect(median([1, 2, 3])).toBe(2)
    expect(median([1, 2, 3, 4])).toBe(2.5)
    expect(median([])).toBeNull()
  })

  it('counts an unlogged past day as zero, and leaves today out', () => {
    const lookup = days({
      '2026-12-02': { wakeAt: '04:00', japaRounds: 16, log: { hear: 60 * 60 } },
      '2026-12-07': { wakeAt: '04:00', japaRounds: 16, log: { hear: 60 * 60 } },
      [TODAY]: { wakeAt: '04:00', japaRounds: 16 },
    })
    const rows = sadhanaSeries(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range, TODAY)
    const summary = sadhanaSummary(rows)
    expect(summary.days).toBe(6)
    expect(summary.loggedDays).toBe(2)
    // Hearing scored 100 on two of six past days, zero on the other four.
    expect(summary.component.hearing).toBeCloseTo(200 / 6, 10)
  })

  it('takes medians over the logged days alone', () => {
    const lookup = days({
      '2026-12-02': { wakeAt: '04:00', japaRounds: 10 },
      '2026-12-03': { wakeAt: '06:00', japaRounds: 20 },
      '2026-12-04': { wakeAt: '05:00', japaRounds: 16 },
    })
    const summary = sadhanaSummary(sadhanaSeries(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range, TODAY))
    expect(summary.medianWake).toBe('05:00')
    expect(summary.medianRounds).toBe(16)
  })

  it('counts the bloop-free run back from the latest logged day', () => {
    const lookup = days({
      '2026-12-04': { japaRounds: 16, blooped: true },
      '2026-12-05': { japaRounds: 16 },
      '2026-12-06': { japaRounds: 16 },
      '2026-12-07': { japaRounds: 16 },
    })
    const summary = sadhanaSummary(sadhanaSeries(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range, TODAY))
    expect(summary.bloopDays).toBe(1)
    expect(summary.bloopFreeRun).toBe(3)
  })

  it('moves the round target on Ekādaśī', () => {
    const lookup = days({ '2026-12-04': { type: 'ek', japaRounds: 16 } })
    const rows = sadhanaSeries(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range, TODAY)
    const ek = rows.find((r) => r.date === '2026-12-04')!
    expect(ek.roundTarget).toBe(25)
    expect(ek.score.components.japa).toBe(50)
  })
})

describe('comparing two halves of the record', () => {
  const rows = [
    { on: true, v: 10 },
    { on: true, v: 20 },
    { on: false, v: 4 },
    { on: null as boolean | null, v: 99 },
    { on: true, v: null as number | null },
  ]

  it('drops the days where either side is unknown', () => {
    const split = compareSplit(rows, (r) => r.on, (r) => r.v)
    expect(split.a).toEqual({ n: 2, value: 15 })
    expect(split.b).toEqual({ n: 1, value: 4 })
  })

  it('needs enough days on both sides', () => {
    expect(enough(compareSplit(rows, (r) => r.on, (r) => r.v))).toBe(false)
    const plenty = Array.from({ length: 2 * MIN_DAYS }, (_, i) => ({ on: i % 2 === 0, v: i }))
    expect(enough(compareSplit(plenty, (r) => r.on, (r) => r.v))).toBe(true)
  })

  it('says why a comparison is not shown rather than hiding it', () => {
    const range = resolveRange('30', TODAY)
    const lookup = days(
      Object.fromEntries(
        Array.from({ length: 20 }, (_, i) => {
          const d = `2026-11-${String(i + 10).padStart(2, '0')}`
          return [d, { wakeAt: '08:00', japaRounds: 16 }]
        }),
      ),
    )
    const sadhana = sadhanaSeries(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range, TODAY)
    const totals = engagedPerDay(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range, TODAY)
    const { shown, withheld } = buildFindings({ sadhana, totals, wroteOn: new Set() })

    expect(shown).toHaveLength(0)
    const early = withheld.find((w) => w.id === 'early-japa')!
    expect(early.reason).toBe('no day in range was up by 05:15')
    expect(withheld.find((w) => w.id === 'ekadasi-immersion')?.reason).toBe('no day in range was Ekādaśī')
  })

  it('writes every withheld reason as a sentence, whatever the count', () => {
    const range = resolveRange('30', TODAY)

    /** Builds a record where `n` days carry a note and the rest do not. */
    function reasons(noteDays: number): string[] {
      const entries: Record<string, Partial<Day>> = {}
      const wroteOn = new Set<string>()
      for (let i = 0; i < 20; i++) {
        const d = `2026-11-${String(i + 10).padStart(2, '0')}`
        entries[d] = { wakeAt: '08:00', japaRounds: 16 }
        if (i < noteDays) wroteOn.add(d)
      }
      const lookup = days(entries)
      const sadhana = sadhanaSeries(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range, TODAY)
      const totals = engagedPerDay(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range, TODAY)
      return buildFindings({ sadhana, totals, wroteOn }).withheld.map((w) => w.reason)
    }

    // The frame changes with the count, and the verb has to follow it. The
    // old wording produced "no days in range were wrote a note".
    expect(reasons(0)).toContain('no day in range carried a note')
    expect(reasons(1)).toContain('only one day in range carried a note, and 5 are needed on each side')
    expect(reasons(3)).toContain('only 3 days in range carried a note, and 5 are needed on each side')

    // None of the seven may read as a broken sentence, on either side.
    for (const n of [0, 1, 3]) {
      for (const reason of reasons(n)) {
        expect(reason, reason).not.toMatch(/\bwere (wrote|did|full|blooped|Ekādaśī|part)\b/)
        expect(reason, reason).not.toMatch(/\bday (was|were) (wrote|did not)\b/)
        expect(reason, reason).toMatch(/^(no day in range|only (one day|\d+ days) in range) [a-zā-ž]/i)
      }
    }
  })

  it('states a finding with both sides and both counts', () => {
    const range = resolveRange('30', TODAY)
    const entries: Record<string, Partial<Day>> = {}
    for (let i = 0; i < 20; i++) {
      const d = `2026-11-${String(i + 10).padStart(2, '0')}`
      entries[d] = { wakeAt: i % 2 === 0 ? '04:30' : '08:00', japaRounds: i % 2 === 0 ? 16 : 8 }
    }
    const lookup = days(entries)
    const sadhana = sadhanaSeries(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range, TODAY)
    const totals = engagedPerDay(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range, TODAY)
    const { shown } = buildFindings({ sadhana, totals, wroteOn: new Set() })

    const early = shown.find((f) => f.id === 'early-japa')!
    expect(early.a).toEqual({ n: 10, value: 1 })
    expect(early.b).toEqual({ n: 10, value: 0 })
    expect(early.title).toContain('100%')
    expect(early.title).toContain('0%')
  })
})

describe('what the review found in Insights', () => {
  const range = resolveRange('7', TODAY)

  it('leaves today out of a box’s totals as well as its counts', () => {
    const lookup = days({ '2026-12-02': { log: { read: 40 * 60 } }, [TODAY]: { log: { read: 90 * 60 } } })
    const [reading] = boxStats(BOXES, lookup, DEFAULT_CONFIG, range, TODAY)
    expect(reading.totalMinutes).toBe(40)
    expect(reading.beyondMinutes).toBe(10)
  })

  it('measures a box against the minimum each day asked for', () => {
    // Two non-work days at 60, four work days at 30.
    const lookup = days({ '2026-12-02': { off: true }, '2026-12-03': { off: true } })
    const [reading] = boxStats(BOXES, lookup, DEFAULT_CONFIG, range, TODAY)
    expect(reading.askedMinimum).toBe(40)
  })

  it('pairs each night with the morning after it, not the one before', () => {
    const range30 = resolveRange('30', TODAY)
    const entries: Record<string, Partial<Day>> = {}
    // Early nights are followed by early mornings; the same date's own
    // morning says the opposite, so the old pairing reads it backwards.
    for (let i = 0; i < 24; i++) {
      const d = `2026-11-${String(i + 6).padStart(2, '0')}`
      const earlyNight = i % 2 === 0
      entries[d] = {
        sleepAt: earlyNight ? '21:30' : '23:30',
        wakeAt: earlyNight ? '06:30' : '04:00',
        japaRounds: 16,
      }
    }
    const lookup = days(entries)
    const sadhana = sadhanaSeries(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range30, TODAY)
    const totals = engagedPerDay(DEFAULT_ACTIVITIES, lookup, DEFAULT_CONFIG, range30, TODAY)
    const found = buildFindings({ sadhana, totals, wroteOn: new Set() }).shown.find((f) => f.id === 'bed-wake')
    expect(found?.title).toContain('04:00 on average after a night that began by 22:00')
  })
})
