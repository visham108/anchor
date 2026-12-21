import { describe, expect, it } from 'vitest'
import { blankDay, minutesReader, withMinutes, withParallel } from '../../src/lib/day'
import { safeParallel } from '../../src/lib/limits'
import { engagedPerDay } from '../../src/lib/insights/boxes'
import { resolveRange } from '../../src/lib/insights/range'
import { dayRows } from '../../src/lib/insights/routine'
import {
  immersionParts, immersionSplit, overlapMinutes, parallelPart, routineMinutes, sadhanaMinutes, spiritualMinutes,
} from '../../src/lib/sadhana/immersion'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Day } from '../../src/lib/types'

/** Made-up days only. */
const boxes = DEFAULT_ACTIVITIES.map((a) => ({ ...a }))
const config = { ...DEFAULT_CONFIG, minutesPerRound: 7.5 }

function day(minutes: Record<string, number>, rounds: number | null = null): Day {
  let d: Day = { ...blankDay('2026-12-10'), japaRounds: rounds }
  for (const [id, m] of Object.entries(minutes)) d = withMinutes(d, id, m)
  return d
}

const read = (d: Day) => {
  const of = minutesReader(boxes, d)
  const total = routineMinutes(d, config, of, boxes)
  const sadhana = sadhanaMinutes({ japaRounds: d.japaRounds, spiritualMinutes: spiritualMinutes(boxes, of), minutesPerRound: config.minutesPerRound })
  return { total, sadhana, overlap: overlapMinutes(d, config, of, boxes), split: immersionSplit(sadhana, total, 1440), parts: immersionParts(d, config, of, boxes) }
}

describe('time done in parallel', () => {
  it('counts hearing during the gym once in the time given, and in full for sādhana', () => {
    const plain = day({ hear: 50, gym: 60 }, 16)
    expect(read(plain).total).toBe(120 + 50 + 60)

    const marked = withParallel(plain, 'hear', 'all')
    const r = read(marked)
    expect(r.overlap).toBe(50)
    expect(r.total).toBe(120 + 60)
    expect(r.sadhana).toBe(170)
    // The rest is what the clock held outside sādhana: the gym's ten minutes alone.
    expect(r.split.restMinutes).toBe(10)
    // Each box still holds all its own minutes in the breakdown, and says how many were shared.
    const hear = r.parts.sadhana.find((p) => p.id === 'hear')!
    expect(hear).toMatchObject({ minutes: 50, parallel: 50 })
    expect(r.parts.rest.find((g) => g.key === 'b')!.boxes[0]).toMatchObject({ id: 'gym', minutes: 60, parallel: 0 })
    expect(r.parts.overlap).toBe(50)
  })

  it('takes part of a box: the rest of it was done on its own', () => {
    const r = read(withParallel(day({ hear: 50, gym: 60 }), 'hear', 20))
    expect(r.overlap).toBe(20)
    expect(r.total).toBe(90)
    expect(r.sadhana).toBe(50)
  })

  it('"all of it" follows the box as its minutes change', () => {
    let d = withParallel(day({ hear: 30, gym: 60 }), 'hear', 'all')
    expect(read(d).overlap).toBe(30)
    d = withMinutes(d, 'hear', 45)
    expect(read(d).overlap).toBe(45)
  })

  it('never shares more than a box holds, nor takes the day below its largest box', () => {
    // 80 marked of a 50-minute box: 50.
    expect(parallelPart(withParallel(day({ hear: 50 }), 'hear', 80), 'hear', 50)).toBe(50)
    // Hearing for 50 alongside a 30-minute gym: at least the 50 minutes were lived.
    expect(read(withParallel(day({ hear: 50, gym: 30 }), 'hear', 'all')).total).toBe(50)
    // Both marked: the longer still stands.
    let both = withParallel(day({ hear: 50, gym: 60 }), 'hear', 'all')
    both = withParallel(both, 'gym', 'all')
    expect(read(both).total).toBe(60)
    // Alone in the day, a parallel box has nothing to share with.
    expect(read(withParallel(day({ hear: 50 }), 'hear', 'all')).total).toBe(50)
  })

  it('works for japa kept as rounds', () => {
    const d = withParallel(day({ gym: 60 }, 8), 'japa', 'all')
    expect(read(d).overlap).toBe(60)
    expect(read(d).total).toBe(60)
    expect(read(d).sadhana).toBe(60)
  })

  it('unmarks, and keeps only sane values', () => {
    const d = withParallel(withParallel(day({ hear: 50, gym: 60 }), 'hear', 'all'), 'hear', null)
    expect(d.parallel).toEqual({})
    expect(read(d).total).toBe(110)
    expect(withParallel(day({}), 'hear', 25).parallel).toEqual({ hear: 1500 })
    expect(safeParallel({ a: 'all', b: 600, c: 0, d: -5, e: 'some', f: Number.NaN, g: 10 ** 9 })).toEqual({ a: 'all', b: 600, g: 54000 })
    expect(safeParallel(null)).toEqual({})
  })

  it('reads a day kept before parallel existed as having none', () => {
    const old = day({ hear: 50, gym: 60 })
    delete (old as Partial<Day>).parallel
    expect(read(old).total).toBe(110)
  })

  it('counts shared time once in the Insights day, keeping each box whole', () => {
    const d = withParallel(day({ hear: 50, gym: 60 }, 16), 'hear', 'all')
    const lookup = (date: string) => (date === '2026-12-10' ? d : blankDay(date))
    const [row] = dayRows(boxes, lookup, config, ['2026-12-10'], '2026-12-21')
    expect(row).toMatchObject({ minutes: 180, spiritual: 170, rest: 10, shared: 50 })
    expect(row!.byBox).toMatchObject({ hear: 50, gym: 60, japa: 120 })

    const totals = engagedPerDay(boxes, lookup, config, resolveRange('7', '2026-12-13'), '2026-12-13')
    const tenth = totals.find((t) => t.date === '2026-12-10')!
    // Japa here is its box's minutes (none logged), so the day is hearing and gym, shared once.
    expect(tenth.minutes).toBe(60)
  })
})
