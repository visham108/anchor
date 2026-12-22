import { describe, expect, it } from 'vitest'
import { blankDay, isLocked } from '../../src/lib/day'
import { safeDay } from '../../src/lib/limits'
import type { Day } from '../../src/lib/types'

/** Made-up days only. */
describe('locked days', () => {
  it('locks every day before today, and today only by hand', () => {
    expect(isLocked(blankDay('2026-12-09'), '2026-12-10')).toBe(true)
    expect(isLocked(blankDay('2025-01-01'), '2026-12-10')).toBe(true)
    expect(isLocked(blankDay('2026-12-10'), '2026-12-10')).toBe(false)
    expect(isLocked({ ...blankDay('2026-12-10'), locked: true }, '2026-12-10')).toBe(true)
  })

  it('reads a day kept before the lock existed as not locked by hand', () => {
    const old = blankDay('2026-12-10')
    delete (old as Partial<Day>).locked
    expect(isLocked(old, '2026-12-10')).toBe(false)
    expect(safeDay(old).locked ?? false).toBe(false)
    expect(safeDay({ ...old, locked: 'yes' as unknown as boolean }).locked).toBe(false)
  })
})
