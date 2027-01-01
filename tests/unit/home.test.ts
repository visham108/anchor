import { describe, expect, it } from 'vitest'
import { addDays } from '../../src/lib/date'
import { blankDay, budget, toward } from '../../src/lib/day'
import { percent } from '../../src/lib/percent'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Day } from '../../src/lib/types'
import { boxLedgers } from '../../src/lib/insights/catchup'
import { rangeDays, resolveRange } from '../../src/lib/insights/range'
import { dayRows } from '../../src/lib/insights/routine'
import { sadhanaSeries, sadhanaSummary } from '../../src/lib/insights/sadhana'
import {
  bloopFreeRun, bloopStatus, immersionWindow, japaRun, japaRunSaid, lastBloopSaid, lastBloop, kpis, overview, standouts, todayState, weekStrip, windows,
} from '../../src/lib/home'

const TODAY = '2026-12-10'
const live = DEFAULT_ACTIVITIES
const C = DEFAULT_CONFIG

function lookup(entries: Record<string, Partial<Day>>): (date: string) => Day {
  return (date) => ({ ...blankDay(date), ...(entries[date] ?? {}) })
}
const log = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v * 60]))
/** The same days as the store holds them. */
const kept = (entries: Record<string, Partial<Day>>): Record<string, Day> =>
  Object.fromEntries(Object.entries(entries).map(([d, e]) => [d, { ...blankDay(d), ...e }]))
const back = (n: number) => addDays(TODAY, -n)

describe('the two windows', () => {
  it('ends the window on today and puts the same number of days just before it', () => {
    const w = windows(TODAY, 7)
    expect(w.now).toMatchObject({ from: '2026-12-03', to: TODAY })
    expect(w.before).toMatchObject({ from: '2026-11-26', to: '2026-12-02' })
  })
})

describe('the headline figures', () => {
  // Five days at the target with early mornings now; the week before, two
  // days at half the rounds and later mornings.
  const entries: Record<string, Partial<Day>> = {}
  for (let i = 1; i <= 5; i++) entries[back(i)] = { japaRounds: 16, wakeAt: '04:00', log: log({ read: 30 }) }
  entries[back(9)] = { japaRounds: 8, wakeAt: '05:30' }
  entries[back(10)] = { japaRounds: 8, wakeAt: '05:30', blooped: true }
  const dayFor = lookup(entries)
  const w = windows(TODAY, 7)
  const now = sadhanaSeries(live, dayFor, C, w.now, TODAY)
  const before = sadhanaSeries(live, dayFor, C, w.before, TODAY)
  const k = kpis(now, before, dayFor, C, TODAY)

  it('counts japa target days in each window, and the run as it stands', () => {
    expect(k.days).toBe(7)
    expect(k.japa.value).toBe(5)
    expect(k.japa.before).toBe(0)
    expect(k.japa.runNow).toBe(5)
  })

  it('reads waking as the middle morning, now against before', () => {
    expect(k.wake.value).toBe(4 * 60)
    expect(k.wake.before).toBe(5 * 60 + 30)
  })

  it('gives the score a tier, and a spark of one point a past day with gaps for silence', () => {
    expect(k.score.value).not.toBeNull()
    expect(k.score.before).not.toBeNull()
    expect(k.score.value!).toBeGreaterThan(k.score.before!)
    expect(k.score.tier).not.toBeNull()
    expect(k.score.spark).toHaveLength(7)
    expect(k.score.spark[0]).toBeNull()
  })

  it('says sādhana a day over every past day, an unlogged one as zero', () => {
    // 16 rounds at 7.5 minutes and 30 of reading, on five of six days.
    expect(k.sadhana.value).toBeCloseTo(((120 + 30) * 5) / 7, 5)
    expect(k.sadhana.share).toBe(100)
  })

  it('counts the bloops in each window and the clear run', () => {
    expect(k.bloops.inWindow).toBe(0)
    expect(k.bloops.before).toBe(1)
    expect(k.bloops.now).toEqual({ blooping: false, days: 10, last: back(10) })
  })

  it('has nothing to say over a window with nothing in it', () => {
    const empty = lookup({})
    const e = kpis(sadhanaSeries(live, empty, C, w.now, TODAY), sadhanaSeries(live, empty, C, w.before, TODAY), empty, C, TODAY)
    expect(e.score.value).toBeNull()
    expect(e.japa.value).toBeNull()
    expect(e.wake.value).toBeNull()
    expect(e.sadhana.value).toBeNull()
  })
})

describe('the runs', () => {
  it('counts today once it meets the target, and stops at a day that did not', () => {
    const dayFor = lookup({ [TODAY]: { japaRounds: 16 }, [back(1)]: { japaRounds: 16 }, [back(2)]: { japaRounds: 4 } })
    expect(japaRun(dayFor, C, TODAY)).toBe(2)
  })

  it('follows a run for as long as it is, past a year and more', () => {
    const entries: Record<string, Partial<Day>> = { [back(900)]: { blooped: true } }
    for (let i = 1; i <= 800; i++) entries[back(i)] = { japaRounds: 16, type: i % 11 ? 'reg' : 'ek', ...(i % 11 ? {} : { japaRounds: 25 }) }
    const dayFor = lookup(entries)
    expect(japaRun(dayFor, C, TODAY)).toBe(800)
    expect(lastBloop(dayFor, TODAY)).toBe(back(900))
    expect(bloopFreeRun(dayFor, TODAY)).toBe(900)
  })

  it('says which day a run of one was', () => {
    const said = (entries: Record<string, Partial<Day>>) => {
      const dayFor = lookup(entries)
      const j = kpis(sadhanaSeries(live, dayFor, C, windows(TODAY, 7).now, TODAY), [], dayFor, C, TODAY).japa
      return japaRunSaid(j.runNow, j.metToday)
    }
    expect(said({ [back(1)]: { japaRounds: 16 } })).toBe('Met yesterday')
    expect(said({ [TODAY]: { japaRounds: 16 } })).toBe('Met today')
    expect(said({ [TODAY]: { japaRounds: 16 }, [back(1)]: { japaRounds: 16 } })).toBe('2 days running')
    expect(said({ [TODAY]: { japaRounds: 4 } })).toBe('No run going')
  })

  it('draws japa against each day\'s own target, so a full Ekādaśī sits level with a full day', () => {
    const dayFor = lookup({ [back(1)]: { japaRounds: 25, type: 'ek' }, [back(2)]: { japaRounds: 16 }, [back(3)]: { japaRounds: 8 } })
    const rows = sadhanaSeries(live, dayFor, C, windows(TODAY, 7).now, TODAY)
    const spark = kpis(rows, [], dayFor, C, TODAY).japa.spark
    expect(spark.at(-1)).toBe(1)
    expect(spark.at(-2)).toBe(1)
    expect(spark.at(-3)).toBe(0.5)
  })

  it('reads Ekādaśī against its own target', () => {
    const dayFor = lookup({ [back(1)]: { japaRounds: 16, type: 'ek' } })
    expect(japaRun(dayFor, C, TODAY)).toBe(0)
  })

  it('counts the days since the last bloop, unlogged days included, and zero when today is one', () => {
    const dayFor = lookup({ [back(1)]: { wakeAt: '04:00' }, [back(2)]: { blooped: true } })
    expect(bloopFreeRun(dayFor, TODAY)).toBe(2)
    expect(bloopFreeRun(lookup({ [back(1)]: { wakeAt: '04:00' }, [back(6)]: { blooped: true } }), TODAY)).toBe(6)
    expect(bloopFreeRun(lookup({ [TODAY]: { blooped: true }, [back(1)]: { wakeAt: '04:00' } }), TODAY)).toBe(0)
  })

  it('says a run of bloops while it lasts, and the days since once it ends', () => {
    const three = { [back(3)]: { blooped: true }, [back(2)]: { blooped: true }, [back(1)]: { blooped: true } }
    // Today is still open, so the run stands; marked as entered without one, it has ended.
    expect(bloopStatus(lookup(three), TODAY)).toEqual({ blooping: true, days: 3, last: back(1) })
    expect(lastBloopSaid({ blooping: true, days: 3, last: back(1) }, TODAY)).toBe('Up to yesterday')
    expect(bloopStatus(lookup({ ...three, [TODAY]: { entered: true } }), TODAY)).toEqual({ blooping: false, days: 1, last: back(1) })
    expect(bloopStatus(lookup({ ...three, [TODAY]: { blooped: true } }), TODAY)).toEqual({ blooping: true, days: 4, last: TODAY })
    // One bloop yesterday is a day since, not a run; one today is where a run starts.
    expect(bloopStatus(lookup({ [back(1)]: { blooped: true } }), TODAY)).toEqual({ blooping: false, days: 1, last: back(1) })
    expect(bloopStatus(lookup({ [TODAY]: { blooped: true } }), TODAY)).toEqual({ blooping: true, days: 1, last: TODAY })
    // A day not filled in ends a run without being one.
    expect(bloopStatus(lookup({ [back(3)]: { blooped: true }, [back(1)]: { blooped: true }, [TODAY]: { blooped: true } }), TODAY)!.days).toBe(2)
    expect(bloopStatus(lookup({ [back(3)]: { wakeAt: '04:00' } }), TODAY)).toEqual({ blooping: false, days: 4, last: null })
    expect(bloopStatus(lookup({}), TODAY)).toBeNull()
  })

  it('counts from the first day kept when there is no bloop, and says nothing with no record', () => {
    expect(bloopFreeRun(lookup({ [back(3)]: { wakeAt: '04:00' } }), TODAY)).toBe(4)
    expect(bloopFreeRun(lookup({}), TODAY)).toBeNull()
    expect(lastBloop(lookup({ [back(3)]: { wakeAt: '04:00' } }), TODAY)).toBeNull()
  })
})

describe('what stands out', () => {
  const w = windows(TODAY, 7)
  const over = (e: Record<string, Partial<Day>>) => overview(live, kept(e), lookup(e), C, w, TODAY)

  it('names the biggest mover and the box left longest', () => {
    const entries: Record<string, Partial<Day>> = {}
    for (let i = 8; i <= 13; i++) entries[back(i)] = { log: log({ read: 60, gym: 15 }) }
    for (let i = 1; i <= 6; i++) entries[back(i)] = { log: log({ read: 20 }) }
    const s = standouts(live, kept(entries), lookup(entries), C, over(entries), null, TODAY)
    const mover = s.find((x) => x.kind === 'mover')
    expect(mover).toMatchObject({ name: 'Reading' })
    expect(mover && mover.kind === 'mover' && mover.delta).toBeLessThan(0)
    // Gym was last kept eight days ago, before this window began, and is named all the same.
    expect(s.find((x) => x.kind === 'quiet')).toMatchObject({ name: 'Fitness and yoga', days: 8 })
  })

  it('says nothing when nothing moved', () => {
    expect(standouts(live, {}, lookup({}), C, over({}), null, TODAY)).toEqual([])
  })
})

describe('the week', () => {
  it('is the last seven days, today last, with a score only where something was kept', () => {
    const week = weekStrip(live, lookup({ [back(2)]: { japaRounds: 16, blooped: true } }), C, TODAY)
    expect(week.map((d) => d.date)).toEqual([6, 5, 4, 3, 2, 1, 0].map(back))
    expect(week[6]!.isToday).toBe(true)
    expect(week[4]).toMatchObject({ logged: true, blooped: true })
    expect(week[4]!.score).toBeGreaterThan(0)
    expect(week[3]).toMatchObject({ logged: false, score: null })
  })
})

describe('today', () => {
  it('starts, continues and completes', () => {
    expect(todayState(live, blankDay(TODAY), C).state).toBe('start')
    const some = todayState(live, { ...blankDay(TODAY), japaRounds: 4 }, C)
    expect(some.state).toBe('continue')
    // The share is of the time asked, as Today's ring reads it, not of the boxes.
    const day = { ...blankDay(TODAY), japaRounds: 4, log: log({ japa: 30 }) }
    expect(todayState(live, day, C).pct).toBe(percent(toward(live, day, C), budget(live, day, C)))
    expect(some.met).toBe(0)
    const full = Object.fromEntries(live.filter((a) => a.enabled).map((a) => [a.id, 900 * 60]))
    expect(todayState(live, { ...blankDay(TODAY), log: full, japaRounds: 120 }, C).state).toBe('complete')
  })
})

describe('where the day goes', () => {
  // Seven past days, six of them filled in: japa on six, reading on four, the
  // gym begun two days ago; a week before with one day at half rounds.
  const entries: Record<string, Partial<Day>> = {}
  for (let i = 1; i <= 6; i++) entries[back(i)] = { japaRounds: 16 }
  for (let i = 1; i <= 4; i++) entries[back(i)] = { ...entries[back(i)], wakeAt: '04:00', log: log({ read: 30, ...(i <= 2 ? { gym: 60 } : {}) }) }
  for (let i = 2; i <= 5; i++) entries[back(i)] = { ...entries[back(i)], sleepAt: '22:00' }
  entries[back(9)] = { japaRounds: 8 }
  const w = windows(TODAY, 7)
  const o = overview(live, kept(entries), lookup(entries), C, w, TODAY)!

  it('counts every past day, one not filled in as nothing given', () => {
    expect(o).toMatchObject({ days: 7, filled: 6 })
    // 720 of japa, 120 of reading and 120 at the gym, over seven days.
    expect(o.perDay).toBeCloseTo(960 / 7)
    const japa = o.sadhana.find((b) => b.activity.id === 'japa')!
    expect(japa.perDay).toBeCloseTo(720 / 7)
    expect(japa).toMatchObject({ metDays: 6, askedDays: 7 })
    // Japa began on the second-last day of the week before, so that is the stretch it is read over.
    expect(japa.before).toBeCloseTo(60 / 2)
  })

  it('gives the same sādhana a day as the card at the top of the page', () => {
    const rows = sadhanaSeries(live, lookup(entries), C, w.now, TODAY)
    expect(kpis(rows, [], lookup(entries), C, TODAY).sadhana.value).toBeCloseTo(o.categories.find((c) => c.key === 's')!.perDay)
    const spiritual = rows.filter((r) => !r.isToday)
    expect(o.perDay).toBeCloseTo(spiritual.reduce((s, r) => s + r.totalMinutes, 0) / spiritual.length)
  })

  it('averages a box from the day it began', () => {
    expect(o.routine[0]).toMatchObject({ perDay: 60, before: null, askedDays: 2, metDays: 2 })
    expect(o.routine[0]!.activity.id).toBe('gym')
    // Its category is a day in seven, so the parts still add up to the whole.
    expect(o.categories.find((c) => c.key === 'b')!.perDay).toBeCloseTo(120 / 7)
    expect(o.categories.reduce((s, c) => s + c.perDay, 0)).toBeCloseTo(o.perDay + o.shared)
  })

  it('meets and misses minimums on the same days as Catch up', () => {
    const range = resolveRange('7', TODAY)
    for (const l of boxLedgers(live, kept(entries), lookup(entries), C, range, TODAY)) {
      const b = [...o.sadhana, ...o.routine].find((x) => x.activity.id === l.activity.id)!
      expect([l.activity.id, b.metDays, b.askedDays]).toEqual([l.activity.id, l.metDays, l.askedDays])
    }
  })

  it('counts a full Ekādaśī as met', () => {
    const e = { [back(1)]: { type: 'ek' as const, japaRounds: 25 } }
    expect(overview(live, kept(e), lookup(e), C, w, TODAY)!.sadhana[0]).toMatchObject({ metDays: 1, askedDays: 1 })
  })

  it('counts time done in two boxes at once a single time in the total', () => {
    const e = { [back(1)]: { log: log({ read: 60, gym: 60 }), parallel: { gym: 'all' as const } } }
    const p = overview(live, kept(e), lookup(e), C, w, TODAY)!
    expect(p.perDay).toBeCloseTo(60 / 7)
    expect(p.shared).toBeCloseTo(60 / 7)
  })

  it('reads sleep as the middle night, and the minimums met as a share', () => {
    expect(o.sleep).toBe(6 * 60)
    expect(o.metShare).toBeGreaterThan(0)
    expect(o.metShare).toBeLessThan(100)
  })

  it('says the same sādhana, share and immersion in every figure', () => {
    // Hearing at the gym, reading and hearing at once, a gap, and a night that cannot be one.
    const e: Record<string, Partial<Day>> = {
      [back(1)]: { japaRounds: 17, log: log({ hear: 60, gym: 45, work: 90 }), parallel: { hear: 'all' }, wakeAt: '04:00' },
      [back(2)]: { japaRounds: 8, log: log({ hear: 90, read: 90 }), parallel: { hear: 'all', read: 'all' }, wakeAt: '05:00', sleepAt: '22:00' },
      [back(3)]: { wakeAt: '04:00' },
      [back(4)]: { log: log({ japa: 60, work: 30 }), wakeAt: '04:30', sleepAt: '13:00' },
      [back(5)]: { sleepAt: '21:30' },
    }
    for (const basis of ['day', 'waking'] as const) {
      const cfg = { ...C, immersionBasis: basis }
      const dayFor = lookup(e)
      const rows = sadhanaSeries(live, dayFor, cfg, w.now, TODAY)
      const k = kpis(rows, [], dayFor, cfg, TODAY)
      const p = overview(live, kept(e), dayFor, cfg, w, TODAY)!
      const days = dayRows(live, dayFor, cfg, rangeDays(w.now), TODAY).filter((r) => !r.isToday)
      const total = (pick: (r: (typeof days)[number]) => number) => days.reduce((t, r) => t + pick(r), 0)
      expect(p.sadhanaPerDay).toBeCloseTo(k.sadhana.value!, 9)
      expect(total((r) => r.spiritual) / 7).toBeCloseTo(k.sadhana.value!, 9)
      expect((total((r) => r.spiritual) / total((r) => r.minutes)) * 100).toBeCloseTo(k.sadhana.share!, 9)
      expect(p.perDay).toBeCloseTo(total((r) => r.minutes) / 7, 9)
      expect(immersionWindow(rows, []).avg!.sadhana).toBeCloseTo(sadhanaSummary(rows).meanImmersion, 9)
      expect(immersionWindow(rows, []).avg!.minutes).toBeCloseTo(p.perDay, 9)
      for (const r of days) {
        expect(r.spiritual).toBeLessThanOrEqual(r.minutes)
        expect(r.spiritual + r.rest).toBeCloseTo(r.minutes, 9)
      }
      // Nights of 6 and 7 hours; 13:00 to the next waking is 15, a slip, and left out.
      expect(p.sleep).toBe(6.5 * 60)
    }
  })

  it('says nothing with nothing kept', () => {
    expect(overview(live, {}, lookup({}), C, w, TODAY)).toBeNull()
  })
})
