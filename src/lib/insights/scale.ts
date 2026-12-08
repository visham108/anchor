/**
 * Axis scales.
 *
 * An axis label is rounded for display, so two ticks that differ by less than
 * the format's precision print the same text — an axis reading "0, 2, 2, 3, 3"
 * looks like a rendering fault and quietly misstates the values. The fix is to
 * choose the step first, from a ladder of numbers that read cleanly, and let
 * the top of the scale follow from it.
 */

// Close enough together that the top of a scale never sits far above the data:
// the widest gap is 2 → 2.5, so at worst a quarter of the plot is headroom.
const STEPS = [1, 1.2, 1.25, 1.5, 1.6, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10]

/**
 * Steps for an axis measured in minutes. A duration ladder is not the decimal
 * one: an axis that ticks every 3h 20m is arithmetically fine and reads as a
 * mistake, because nobody divides a day into thirds of a third.
 */
export const MINUTE_STEPS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720, 1440]

export interface Scale {
  /** The value at the top of the plot. */
  top: number
  /** Every tick from 0 to `top`, inclusive. */
  ticks: number[]
}

/**
 * Picks a step from a ladder so that `intervals` of them cover the data.
 * `integer` keeps the step whole — which is what a count of notes needs, since
 * half a note has no meaning and would print as a duplicate label. `steps`
 * replaces the decimal ladder, for a scale with its own habits: MINUTE_STEPS.
 */
export function niceScale(
  maxValue: number,
  intervals: number,
  opts: { integer?: boolean; steps?: number[] } = {},
): Scale {
  const raw = Math.max(maxValue, 1e-9) / intervals
  let step: number
  if (opts.steps) {
    step = opts.steps.find((s) => raw <= s) ?? Math.ceil(raw / 1440) * 1440
  } else {
    const pow = 10 ** Math.floor(Math.log10(raw))
    // The epsilon absorbs the float error in products like 7.5 × 0.1.
    step = (STEPS.find((s) => raw <= s * pow + 1e-12) ?? 10) * pow
  }
  if (opts.integer) step = Math.max(1, Math.ceil(step))
  const top = step * intervals
  return { top, ticks: Array.from({ length: intervals + 1 }, (_, i) => i * step) }
}
