import { describe, expect, it } from 'vitest'
import { blankDay, isLocked, isTracked } from '../../src/lib/day'
import { safeDay } from '../../src/lib/limits'
import { mergeDay } from '../../src/lib/import/merge'
import type { Day } from '../../src/lib/types'

/** Made-up days only. */
describe('days marked as entered', () => {
  it('says nothing about the lock or whether anything was kept', () => {
    const d = { ...blankDay('2026-12-10'), entered: true }
    expect(isLocked(d, '2026-12-10')).toBe(false)
    expect(isTracked(d)).toBe(false)
  })

  it('reads a day kept before the mark existed as not marked', () => {
    const old = blankDay('2026-12-10')
    delete (old as Partial<Day>).entered
    expect(safeDay(old).entered ?? false).toBe(false)
    expect(safeDay({ ...old, entered: 'yes' as unknown as boolean }).entered).toBe(false)
    expect(safeDay({ ...old, entered: true }).entered).toBe(true)
  })

  it('keeps a mark from either copy when two are merged', () => {
    const plain = blankDay('2026-12-10')
    const marked = { ...plain, entered: true }
    expect(mergeDay(plain, marked).day.entered).toBe(true)
    expect(mergeDay(marked, plain).day.entered).toBe(true)
    expect(mergeDay(plain, plain).day.entered ?? false).toBe(false)
  })
})
