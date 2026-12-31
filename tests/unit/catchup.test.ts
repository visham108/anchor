import { describe, expect, it } from 'vitest'
import { blankDay } from '../../src/lib/day'
import { keysBetween } from '../../src/lib/date'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Config, type Day } from '../../src/lib/types'
import { resolveRange, type Range } from '../../src/lib/insights/range'
import { boxLedgers, ledgerTimes, extraLeft, extraWord, todaysExtras } from '../../src/lib/insights/catchup'

// A Thursday. With no off days every day asks the work minimum.
const TODAY = '2026-12-24'
const EVERY_DAY: Config = { ...DEFAULT_CONFIG, offDays: [] }

function record(entries: Record<string, Partial<Day> & { m?: Record<string, number> }>) {
  const stored: Record<string, Day> = {}
  for (const [date, { m, ...rest }] of Object.entries(entries)) {
    stored[date] = {
      ...blankDay(date),
      log: Object.fromEntries(Object.entries(m ?? {}).map(([k, v]) => [k, v * 60])),
      ...rest,
    }
  }
  return { stored, dayFor: (d: string) => stored[d] ?? blankDay(d) }
}
/** The six finished days from the 18th, and today. */
const SIX_DAYS = resolveRange('custom', TODAY, { from: '2026-12-18', to: TODAY })
function ledger(id: string, r: ReturnType<typeof record>, range: Range = SIX_DAYS, config = EVERY_DAY) {
  return boxLedgers(DEFAULT_ACTIVITIES, r.stored, r.dayFor, config, range, TODAY).find((l) => l.activity.id === id)
}
/** Reading kept before the week, then skipped for the five days before today. */
const fiveSkipped = () => record({
  '2026-12-10': { m: { read: 30 } },
  '2026-12-18': { m: { read: 30 } },
})

describe('where each box stands', () => {
  it('thirty minutes skipped for five days is 2h 30m', () => {
    const l = ledger('read', fiveSkipped())!
    // The 18th kept, the five after it missed.
    expect(l).toMatchObject({ asked: 180, given: 30, short: 150, metDays: 1, missedDays: 5, missedInARow: 5 })
  })

  it('counts the days missed in a row past the start of the range, resting days aside', () => {
    const r = record({ '2026-12-01': { m: { read: 30, gym: 45 } }, '2026-12-20': { gymOff: true } })
    // Six days in the range, twenty-two since either was last touched.
    expect(ledger('read', r)).toMatchObject({ missedDays: 6, askedDays: 6, missedInARow: 22 })
    expect(ledger('gym', r)).toMatchObject({ missedDays: 5, missedInARow: 21 })
    // Any time at all ends the run, even short of the minimum.
    expect(ledger('read', record({ '2026-12-01': { m: { read: 30 } }, '2026-12-21': { m: { read: 5 } } }))!.missedInARow).toBe(2)
  })

  it('takes the time as a whole: a long day covers a missed one, before or after it', () => {
    const l = ledger('read', record({
      '2026-12-18': { m: { read: 90 } },
      '2026-12-19': { m: {} },
      '2026-12-20': { m: { read: 10 } },
      '2026-12-21': { m: { read: 30 } },
      '2026-12-22': { m: { read: 10 } },
      '2026-12-23': { m: { read: 30 } },
    }))!
    expect(l).toMatchObject({ asked: 180, given: 170, short: 10, metDays: 3, missedDays: 1, missedInARow: 0 })
  })

  it('is never short of less than nothing, and still says what was missed', () => {
    const l = ledger('read', record({ '2026-12-18': { m: { read: 400 } } }))!
    expect(l).toMatchObject({ given: 400, short: 0, missedDays: 5, missedInARow: 5 })
    expect(Math.round(l.share!)).toBe(222)
  })

  it('counts from the first day the box ever held time, and leaves out one never begun', () => {
    const r = record({ '2026-12-22': { m: { seva: 30 } } })
    expect(ledger('seva', r)).toMatchObject({ askedDays: 2, short: 30 })
    expect(ledger('idea', r)).toBeUndefined()
  })

  it('leaves today out, and a resting day asks for nothing', () => {
    const r = record({
      '2026-12-18': { m: { gym: 45 } },
      '2026-12-19': { gymOff: true },
      '2026-12-20': { gymOff: true },
      '2026-12-21': { m: { gym: 45 } },
      '2026-12-22': { gymOff: true },
      '2026-12-23': { gymOff: true },
      [TODAY]: { m: {} },
    })
    expect(ledger('gym', r)).toMatchObject({ askedDays: 2, short: 0 })
  })

  it('asks the non-work minimum on a non-work day, and reads japa from its rounds', () => {
    const r = record({
      '2026-12-18': { m: { read: 30 }, japaRounds: 16 },
      '2026-12-20': { japaRounds: 12 }, // a Sunday
    })
    const range: Range = { preset: 'custom', from: '2026-12-20', to: '2026-12-20', label: '' }
    const config = { ...DEFAULT_CONFIG, offDays: [0] }
    expect(ledger('read', r, range, config)!.short).toBe(60)
    expect(ledger('japa', r, range, config)!.short).toBe(4 * DEFAULT_CONFIG.minutesPerRound)
  })

  it('counts a full Ekādaśī as met: 25 rounds are the 188 minutes it asks', () => {
    const range: Range = { preset: 'custom', from: '2026-12-20', to: '2026-12-20', label: '' }
    const day = (japaRounds: number) => record({ '2026-12-20': { type: 'ek', japaRounds } })
    expect(ledger('japa', day(25), range)).toMatchObject({ asked: 188, given: 188, short: 0, metDays: 1 })
    expect(ledger('japa', day(24), range)).toMatchObject({ short: 8, metDays: 0 })
  })

  it('sets the share given against the window before', () => {
    const r = record({
      ...Object.fromEntries(keysBetween('2026-12-11', '2026-12-17').map((d) => [d, { m: { read: 30 } }])),
      '2026-12-18': { m: { read: 30 } },
    })
    const l = ledger('read', r)!
    expect(l.shareBefore).toBe(100)
    expect(Math.round(l.share!)).toBe(17)
  })
})

describe('a box’s times, as they are read together', () => {
  it('keeps the minutes under a hundred hours', () => {
    expect(ledgerTimes({ given: 1946, asked: 3600, short: 1654 })).toEqual({ given: '32h 26m', asked: '60h 00m', short: '27h 34m' })
  })
  it('turns to whole hours past a hundred, and what is short is the difference shown', () => {
    expect(ledgerTimes({ given: 397 * 60 + 56, asked: 724 * 60, short: 326 * 60 + 4 })).toEqual({ given: '398h', asked: '724h', short: '326h' })
    expect(ledgerTimes({ given: 397 * 60 + 30, asked: 724 * 60, short: 326 * 60 + 30 })).toEqual({ given: '398h', asked: '724h', short: '326h' })
  })
  it('never rounds a last few minutes away', () => {
    expect(ledgerTimes({ given: 181 * 60 - 20, asked: 181 * 60, short: 20 }).short).toBe('20m')
  })
})

describe('what today can make up', () => {
  const extras = (r: ReturnType<typeof record>, config = EVERY_DAY) =>
    todaysExtras(DEFAULT_ACTIVITIES, r.stored, r.dayFor, config, TODAY)
  const asks = (r: ReturnType<typeof record>, config = EVERY_DAY) => extras(r, config).map((i) => [i.activity.id, i.extra])

  it('asks for half an hour of the reading missed, on top of its minimum', () => {
    expect(extras(fiveSkipped())).toMatchObject([{ activity: { id: 'read' }, extra: 30, minimum: 30, soFar: 0 }])
  })

  it('asks for no more than is short, nor for a box that is not', () => {
    const most = Object.fromEntries(keysBetween('2026-12-17', '2026-12-22').map((d) => [d, { m: { read: 30 } }]))
    expect(asks(record({ ...most, '2026-12-23': { m: { read: 10 } } }))).toEqual([['read', 20]])
    expect(asks(record({ ...most, '2026-12-23': { m: { read: 30 } } }))).toEqual([])
  })

  it('a non-work day takes twice as much, and no box is more than doubled', () => {
    const r = record({ '2026-12-18': { m: { read: 30, arati: 15 } } })
    const thursdayOff = { ...DEFAULT_CONFIG, offDays: [4] }
    const items = extras(r, thursdayOff)
    expect(items.reduce((s, i) => s + i.extra, 0)).toBe(60)
    for (const i of items) expect(i.extra).toBeLessThanOrEqual(i.minimum)
    expect(items.map((i) => i.activity.id)).toEqual(['read', 'arati'])
    expect(asks(r)).toEqual([['read', 30]])
  })

  it('japa comes first, in whole rounds, then the sādhana, then the rest', () => {
    const r = record({
      ...Object.fromEntries(keysBetween('2026-12-17', '2026-12-22').map((d) => [d, { japaRounds: 16 }])),
      '2026-12-17': { japaRounds: 16, m: { read: 30, study: 120 } },
      '2026-12-23': { japaRounds: 14 },
    })
    const rounds = 2 * DEFAULT_CONFIG.minutesPerRound
    expect(asks(r)).toEqual([['japa', rounds], ['read', 15]])
    expect(extraWord('japa', rounds, DEFAULT_CONFIG.minutesPerRound)).toBe('2 rounds')
  })

  it('stays put while today is filled in, and what goes beyond the minimum comes off it', () => {
    const r = fiveSkipped()
    for (const [minutes, left] of [[0, 30], [30, 30], [40, 20], [60, 0], [90, 0]] as const) {
      r.stored[TODAY] = { ...blankDay(TODAY), log: { read: minutes * 60 } }
      const item = extras(r)[0]!
      expect(item.extra).toBe(30)
      expect(extraLeft(item)).toBe(left)
    }
  })

  it('never adds to the gym, nor to a box long untouched, begun again today or not', () => {
    const gone = { '2026-12-10': { m: { arati: 15 } }, '2026-12-18': { m: { gym: 45 } } }
    expect(asks(record(gone))).toEqual([])
    const again = record({ ...gone, [TODAY]: { m: { arati: 15 } } })
    expect(ledger('arati', again)!.lapsed).toBe(true)
    expect(asks(again)).toEqual([])
  })
})
