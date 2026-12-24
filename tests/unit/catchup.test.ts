import { describe, expect, it } from 'vitest'
import { blankDay } from '../../src/lib/day'
import { addDays, keysBetween } from '../../src/lib/date'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Config, type Day } from '../../src/lib/types'
import { resolveRange, type Range } from '../../src/lib/insights/range'
import { boxLedgers, catchUpPlan, pickBoxes, planCandidates } from '../../src/lib/insights/catchup'
import { extraLeft, planLink, readChoice, todaysExtras } from '../../src/lib/insights/catchupChoice'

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
function ledger(id: string, r: ReturnType<typeof record>, range: Range = resolveRange('7', TODAY), config = EVERY_DAY) {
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
    // Six settled days in "7 days": the 18th kept, the five after it missed.
    expect(l).toMatchObject({ asked: 180, given: 30, short: 150, owed: 150, metDays: 1, missedDays: 5, missedInARow: 5 })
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
    expect(l).toMatchObject({ asked: 180, given: 170, short: 10, owed: 10, metDays: 3, missedDays: 1, missedInARow: 0 })
  })

  it('is never short of less than nothing, and still says what was missed', () => {
    const l = ledger('read', record({ '2026-12-18': { m: { read: 400 } } }))!
    expect(l).toMatchObject({ given: 400, short: 0, owed: 0, missedDays: 5, missedInARow: 5 })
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
    expect(ledger('gym', r)).toMatchObject({ askedDays: 2, short: 0, owed: 0 })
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

  it('a range already past is credited with what was made up since', () => {
    const r = record({
      '2026-12-10': { m: { read: 30 } },
      '2026-12-11': { m: {} },
      '2026-12-15': { m: { read: 50 } },
    })
    const range: Range = { preset: 'custom', from: '2026-12-10', to: '2026-12-11', label: '' }
    expect(ledger('read', r, range)).toMatchObject({ short: 30, owed: 10 })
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

describe('the plan for making it up', () => {
  const plan = (r: ReturnType<typeof record>, perDay = 30, config = EVERY_DAY, range = resolveRange('7', TODAY)) =>
    catchUpPlan(planCandidates(boxLedgers(DEFAULT_ACTIVITIES, r.stored, r.dayFor, config, range, TODAY)), r.dayFor, config, TODAY, perDay)

  it('makes up 2h 30m of reading at half an hour a day over five days', () => {
    const p = plan(fiveSkipped())
    expect(p.days.map((d) => d.items.map((i) => i.extra))).toEqual([[30], [30], [30], [30], [30], [], []])
    expect(p.boxes[0]).toMatchObject({ owed: 150, planned: 150, left: 0, clearOn: '2026-12-28' })
  })

  it('a non-work day takes twice as much, and no box is more than doubled', () => {
    const p = plan(fiveSkipped(), 30, { ...DEFAULT_CONFIG, offDays: [6, 0] })
    // Sat and Sun were asked for an hour each, so 3h 30m is owed.
    expect(p.boxes[0]!.owed).toBe(210)
    expect(p.days.map((d) => d.items[0]?.extra ?? 0)).toEqual([30, 30, 60, 60, 30, 0, 0])
    for (const d of plan(fiveSkipped(), 60).days) for (const i of d.items) expect(i.extra).toBeLessThanOrEqual(i.minimum)
  })

  it('keeps every day inside its limit and says what the week cannot hold', () => {
    const r = record(Object.fromEntries(
      ['2026-12-17', '2026-12-18'].map((d) => [d, { japaRounds: 16, m: { japa: 120, read: 30, study: 120, seva: 30 } }]),
    ))
    const p = plan(r)
    for (const d of p.days) expect(d.items.reduce((s, i) => s + i.extra, 0)).toBeLessThanOrEqual(30)
    // Boxes take turns: japa, then the sādhana, then the rest.
    expect(p.days.slice(0, 4).map((d) => d.items.map((i) => i.activity.id))).toEqual([['japa'], ['read'], ['seva'], ['study']])
    const japa = p.boxes.find((b) => b.activity.id === 'japa')!
    expect(japa.clearOn).toBeNull()
    expect(japa.planned + japa.left).toBe(japa.owed)
    for (const b of p.boxes) expect(b.planned).toBeLessThanOrEqual(b.owed)
  })

  it('japa is made up in whole rounds', () => {
    const r = record({ ...Object.fromEntries(keysBetween('2026-12-17', '2026-12-22').map((d) => [d, { japaRounds: 16 }])), '2026-12-23': { japaRounds: 13 } })
    const p = plan(r, 15)
    expect(p.days.slice(0, 3).map((d) => (d.items[0]?.extra ?? 0) / DEFAULT_CONFIG.minutesPerRound)).toEqual([2, 1, 0])
    expect(p.boxes[0]!.clearOn).toBe(addDays(TODAY, 1))
  })

  it('the gym is never made up in minutes, and a box long untouched waits to be tapped in', () => {
    const r = record({ '2026-12-14': { m: { arati: 15 } }, '2026-12-18': { m: { gym: 45, read: 30 } } })
    const all = boxLedgers(DEFAULT_ACTIVITIES, r.stored, r.dayFor, EVERY_DAY, resolveRange('7', TODAY), TODAY)
    const ids = (put: Record<string, boolean>) => pickBoxes(all, put).map((l) => l.activity.id)
    expect(planCandidates(all).map((l) => l.activity.id).sort()).toEqual(['arati', 'read'])
    expect(ids({})).toEqual(['read'])
    expect(ids({ arati: true }).sort()).toEqual(['arati', 'read'])
    expect(ids({ read: false, gym: true })).toEqual([])
  })
})

describe('today’s share of the plan', () => {
  const extras = (r: ReturnType<typeof record>, raw: string | null = null) =>
    todaysExtras(DEFAULT_ACTIVITIES, r.stored, r.dayFor, EVERY_DAY, TODAY, readChoice(raw))

  it('asks over the last seven days until told otherwise, and follows the choice made', () => {
    expect(extras(fiveSkipped())).toMatchObject({ from: 'the last 7 days', items: [{ extra: 30, minimum: 30 }] })
    expect(extras(fiveSkipped(), '{"perDay":"15"}').items[0]!.extra).toBe(15)
    expect(extras(fiveSkipped(), '{"put":{"read":false}}').items).toEqual([])
    expect(extras(fiveSkipped(), '{"over":{"preset":"30"}}').from).toBe('the last 30 days')
  })

  it('stays put while today is filled in, and what goes beyond the minimum comes off it', () => {
    const r = fiveSkipped()
    for (const [minutes, left] of [[0, 30], [30, 30], [40, 20], [60, 0], [90, 0]] as const) {
      r.stored[TODAY] = { ...blankDay(TODAY), log: { read: minutes * 60 } }
      const item = extras(r).items[0]!
      expect(item.extra).toBe(30)
      expect(extraLeft(item)).toBe(left)
    }
  })

  it('a box begun again today is not handed extra the same day', () => {
    const r = record({ '2026-12-10': { m: { arati: 15 } }, [TODAY]: { m: { arati: 15 } } })
    expect(ledger('arati', r)!.lapsed).toBe(true)
    expect(extras(r).items).toEqual([])
  })

  it('reads nonsense as the usual choice, and links back to the same range', () => {
    for (const raw of ['nope', 'null', '{"perDay":"7","put":3,"over":{"preset":"x"}}']) {
      expect(readChoice(raw)).toEqual({ perDay: '30', put: {}, over: { preset: '7' } })
    }
    expect(planLink(readChoice(null))).toBe('/insights?lens=catchup&over=7')
    const custom = readChoice('{"over":{"preset":"custom","from":"2026-12-01","to":"2026-12-10"}}')
    expect(planLink(custom)).toBe('/insights?lens=catchup&over=custom&from=2026-12-01&to=2026-12-10')
  })
})
