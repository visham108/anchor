/**
 * A part of a whole as a whole-number percentage that never overstates:
 * 647 of 650 is 99, not 100, and any part above nothing is at least 1.
 */
export function percent(part: number, whole: number): number {
  if (!(whole > 0) || !(part > 0)) return 0
  if (part >= whole) return Math.round((part / whole) * 100)
  const p = Math.round((part / whole) * 100)
  return Math.min(99, Math.max(1, p))
}

/**
 * Whole-number shares of a total that add up to exactly 100, by largest
 * remainder: each share is rounded down, and the points left over go to the
 * parts that lost the most in rounding.
 *
 * A pinned part keeps its own plain rounding and the others make up the rest:
 * for a share that is also said on its own elsewhere, so the two never differ.
 */
export function shares(values: number[], pin?: number): number[] {
  const total = values.reduce((s, v) => s + Math.max(0, v), 0)
  if (!(total > 0)) return values.map(() => 0)
  const exact = values.map((v) => (Math.max(0, v) / total) * 100)
  const out = exact.map((e, i) => (i === pin ? Math.round(e) : Math.floor(e)))
  let left = 100 - out.reduce((s, v) => s + v, 0)
  const order = exact
    .map((e, i) => [e - Math.floor(e), i] as const)
    .filter(([, i]) => i !== pin)
    .sort((a, b) => b[0] - a[0])
  for (const [, i] of order) {
    if (left <= 0) break
    out[i] = (out[i] ?? 0) + 1
    left -= 1
  }
  return out
}
