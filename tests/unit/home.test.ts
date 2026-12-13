import { describe, expect, it } from 'vitest'
import { addDays } from '../../src/lib/date'
import { blankDay } from '../../src/lib/day'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Day } from '../../src/lib/types'
import { sadhanaSeries } from '../../src/lib/insights/sadhana'
import { badgeHistory } from '../../src/lib/sadhana/badges'
import {
  bloopFreeRun, japaRun, lastBloop, kpis, overview, sealsInReach, standouts, todayState, weekStrip, windows,
} from '../../src/lib/home'

const TODAY = '2026-12-10'
const live = DEFAULT_ACTIVITIES
const C = DEFAULT_CONFIG

function lookup(entries: Record<string, Partial<Day>>): (date: string) => Day {
  return (date) => ({ ...blankDay(date), ...(entries[date] ?? {}) })
}
const log = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v * 60]))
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
    expect(k.bloops.run).toBe(10)
    expect(k.bloops.last).toBe(back(10))
    expect(k.bloops.today).toBe(false)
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

  it('counts from the first day kept when there is no bloop, and says nothing with no record', () => {
    expect(bloopFreeRun(lookup({ [back(3)]: { wakeAt: '04:00' } }), TODAY)).toBe(4)
    expect(bloopFreeRun(lookup({}), TODAY)).toBeNull()
    expect(lastBloop(lookup({ [back(3)]: { wakeAt: '04:00' } }), TODAY)).toBeNull()
  })
})

describe('what stands out', () => {
  const w = windows(TODAY, 7)

  it('names the biggest mover and the box left longest', () => {
    const entries: Record<string, Partial<Day>> = {}
    for (let i = 8; i <= 13; i++) entries[back(i)] = { log: log({ read: 60, gym: 15 }) }
    for (let i = 1; i <= 6; i++) entries[back(i)] = { log: log({ read: 20 }) }
    const s = standouts(live, lookup(entries), C, null, w, TODAY)
    const mover = s.find((x) => x.kind === 'mover')
    expect(mover).toMatchObject({ name: 'Reading' })
    expect(mover && mover.kind === 'mover' && mover.delta).toBeLessThan(0)
    // Gym was last kept eight days ago, which is outside this window: a box
    // not used in it at all is not counted as quiet.
    expect(s.find((x) => x.kind === 'quiet')).toBeUndefined()
  })

  it('says nothing when nothing moved', () => {
    expect(standouts(live, lookup({}), C, null, w, TODAY)).toEqual([])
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
    expect(todayState(live, { ...blankDay(TODAY), japaRounds: 4 }, C).state).toBe('continue')
    const full = Object.fromEntries(live.filter((a) => a.enabled).map((a) => [a.id, 900 * 60]))
    expect(todayState(live, { ...blankDay(TODAY), log: full, japaRounds: 120 }, C).state).toBe('complete')
  })
})

describe('seals within reach', () => {
  it('puts the run nearest its length first', () => {
    const stored: Record<string, Day> = {}
    for (let i = 1; i <= 5; i++) stored[back(i)] = { ...blankDay(back(i)), wakeAt: '04:00', japaRounds: 16 }
    const near = sealsInReach(badgeHistory(stored, live, C, TODAY), C, TODAY)
    expect(near.length).toBeGreaterThan(0)
    const ratio = near.map((s) => s.currentRun / s.def.days)
    expect([...ratio].sort((a, b) => b - a)).toEqual(ratio)
    expect(near.every((s) => s.currentRun < s.def.days)).toBe(true)
  })
})

describe('where the day goes', () => {
  // Six days of japa; reading on four; the routine kept only from two days
  // ago, so those two days alone speak for it; a week before at half rounds.
  const entries: Record<string, Partial<Day>> = {}
  for (let i = 1; i <= 6; i++) entries[back(i)] = { japaRounds: 16 }
  for (let i = 1; i <= 4; i++) entries[back(i)] = { ...entries[back(i)], wakeAt: '04:00', log: log({ read: 30, ...(i <= 2 ? { gym: 60 } : {}) }) }
  for (let i = 2; i <= 5; i++) entries[back(i)] = { ...entries[back(i)], sleepAt: '22:00' }
  entries[back(9)] = { japaRounds: 8 }
  const o = overview(live, lookup(entries), C, windows(TODAY, 7), TODAY)!

  it('averages sādhana over every day kept, against the stretch before', () => {
    expect(o.days).toBe(6)
    const japa = o.sadhana.find((b) => b.activity.id === 'japa')!
    expect(japa.perDay).toBe(120)
    expect(japa.before).toBe(60)
    expect(japa.metDays).toBe(6)
    expect(japa.askedDays).toBe(6)
    expect(o.sadhana.find((b) => b.activity.id === 'read')!.perDay).toBe(20)
  })

  it('averages the routine only from the day it was first kept', () => {
    expect(o.routine[0]).toMatchObject({ perDay: 60, before: null })
    expect(o.routine[0]!.activity.id).toBe('gym')
    expect(o.categories.find((c) => c.key === 's')!.perDay).toBe(140)
    expect(o.categories.find((c) => c.key === 'b')!.perDay).toBe(60)
    expect(o.perDay).toBe(200)
  })

  it('reads sleep as the middle night, and the minimums met as a share', () => {
    expect(o.sleep).toBe(6 * 60)
    expect(o.metShare).toBeGreaterThan(0)
    expect(o.metShare).toBeLessThan(100)
  })

  it('says nothing with nothing kept', () => {
    expect(overview(live, lookup({}), C, windows(TODAY, 7), TODAY)).toBeNull()
  })
})
