import { describe, expect, it } from 'vitest'
import { MINUTE_STEPS, niceScale } from '../../src/lib/insights/scale'

describe('niceScale', () => {
  it('covers the data', () => {
    for (const max of [0.4, 1, 3, 7, 23, 40, 97, 188, 1440]) {
      for (const intervals of [2, 4]) {
        expect(niceScale(max, intervals).top).toBeGreaterThanOrEqual(max)
      }
    }
  })

  it('emits one more tick than intervals, evenly spaced from zero', () => {
    const { ticks, top } = niceScale(23, 4)
    expect(ticks).toHaveLength(5)
    expect(ticks[0]).toBe(0)
    expect(ticks[ticks.length - 1]).toBe(top)
    const step = ticks[1]!
    ticks.forEach((t, i) => expect(t).toBeCloseTo(i * step, 10))
  })

  it('never repeats a whole-number label on an integer axis', () => {
    // The defect this exists for: three notes over two intervals used to give
    // ticks 0, 1.5, 3, which print as "0, 2, 3" — the middle label a lie.
    for (let max = 0; max <= 60; max++) {
      for (const intervals of [2, 4]) {
        const labels = niceScale(max, intervals, { integer: true }).ticks.map((t) => String(Math.round(t)))
        expect(new Set(labels).size, `max ${max} over ${intervals}`).toBe(labels.length)
      }
    }
  })

  it('keeps integer axes on whole steps', () => {
    expect(niceScale(3, 2, { integer: true })).toEqual({ top: 4, ticks: [0, 2, 4] })
    expect(niceScale(3, 4, { integer: true })).toEqual({ top: 4, ticks: [0, 1, 2, 3, 4] })
    expect(niceScale(0, 4, { integer: true }).ticks).toEqual([0, 1, 2, 3, 4])
  })

  it('reads cleanly on the scales the lenses actually use', () => {
    // Immersion percentages.
    expect(niceScale(23.4, 4).ticks).toEqual([0, 6, 12, 18, 24])
    // Japa rounds.
    expect(niceScale(30, 4, { integer: true }).ticks).toEqual([0, 8, 16, 24, 32])
    // Minutes in a long day.
    expect(niceScale(620, 4).top).toBe(640)
  })

  it('does not overshoot a value that already sits on the ladder', () => {
    expect(niceScale(100, 4).ticks).toEqual([0, 25, 50, 75, 100])
    expect(niceScale(60, 4).ticks).toEqual([0, 15, 30, 45, 60])
    expect(niceScale(8, 4, { integer: true }).ticks).toEqual([0, 2, 4, 6, 8])
  })

  it('survives a flat or empty series', () => {
    expect(niceScale(0, 4).top).toBeGreaterThan(0)
    expect(niceScale(0, 2, { integer: true })).toEqual({ top: 2, ticks: [0, 1, 2] })
  })
})

describe('niceScale on a duration ladder', () => {
  const minutes = { steps: MINUTE_STEPS }

  it('ticks on hours and halves, not on thirds of a third', () => {
    // 10h 20m of logged time used to tick every 3h 20m.
    expect(niceScale(620, 4, minutes).ticks).toEqual([0, 180, 360, 540, 720])
    expect(niceScale(203, 2, minutes).ticks).toEqual([0, 120, 240])
  })

  it('still covers the data, at every size a day can reach', () => {
    for (let max = 0; max <= 1440; max += 7) {
      const { top, ticks } = niceScale(max, 4, minutes)
      expect(top, `max ${max}`).toBeGreaterThanOrEqual(max)
      expect(new Set(ticks).size).toBe(ticks.length)
    }
  })

  it('does not leave more headroom than the decimal ladder would', () => {
    for (let max = 30; max <= 1440; max += 13) {
      const headroom = niceScale(max, 4, minutes).top / max
      expect(headroom, `max ${max}`).toBeLessThan(2)
    }
  })

  it('goes past a full day when it has to', () => {
    expect(niceScale(2000, 4, minutes).top).toBeGreaterThanOrEqual(2000)
  })
})
