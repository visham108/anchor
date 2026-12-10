import { describe, expect, it } from 'vitest'
import { carryDeclined, carryIsEmpty, carryKey, declineCarry, planCarry } from '../../src/lib/carry'
import { blankDay, withMinutes } from '../../src/lib/day'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, type Day, type JournalEntry } from '../../src/lib/types'
import type { Snapshot } from '../../src/lib/backends/types'

/**
 * Signing in must never cost anyone the days they kept before it. These are
 * the cases that decide whether bringing them up is safe to offer at all.
 */

function snap(days: Day[], journal: JournalEntry[] = []): Snapshot {
  return {
    config: DEFAULT_CONFIG,
    activities: DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
    days: Object.fromEntries(days.map((d) => [d.date, d])),
    journal,
  }
}

const note = (id: string): JournalEntry => ({
  id, at: '2026-11-01T06:00:00.000Z', date: '2026-11-01', title: id, body: '', tags: [],
  mood: null, pinned: false, createdAt: '2026-11-01T06:00:00.000Z', updatedAt: '2026-11-01T06:00:00.000Z',
})

describe('bringing the device record into the account', () => {
  it('adds the days an account lacks, even one that already holds today', () => {
    // The case that went wrong: sign in, log today, and the old history was
    // never offered again because the account was no longer empty.
    const account = snap([withMinutes(blankDay('2026-12-09'), 'arati', 45)])
    const device = snap([
      { ...blankDay('2026-01-01'), japaRounds: 16, wakeAt: '04:30' },
      withMinutes(blankDay('2026-01-02'), 'read', 40),
    ])
    const plan = planCarry(account, device)
    expect(plan.added).toBe(2)
    expect(plan.days.map((d) => d.date)).toEqual(['2026-01-01', '2026-01-02'])
    expect(carryIsEmpty(plan)).toBe(false)
  })

  it('fills what the account left empty and keeps its own figure where they differ', () => {
    const account = snap([{ ...withMinutes(blankDay('2026-02-01'), 'hear', 30), japaRounds: 16 }])
    const device = snap([{ ...withMinutes(blankDay('2026-02-01'), 'hear', 50), japaRounds: 16, wakeAt: '05:00' }])
    const plan = planCarry(account, device)
    expect(plan.filled).toBe(1)
    expect(plan.kept).toBe(1)
    const merged = plan.days[0]!
    expect(merged.log.hear).toBe(30 * 60)
    expect(merged.wakeAt).toBe('05:00')
  })

  it('offers nothing when the device holds nothing new', () => {
    const d = { ...blankDay('2026-03-03'), japaRounds: 16 }
    const plan = planCarry(snap([d]), snap([d, blankDay('2026-03-04')]))
    expect(carryIsEmpty(plan)).toBe(true)
  })

  it('brings notes the account does not hold, by id', () => {
    const plan = planCarry(snap([], [note('a')]), snap([], [note('a'), note('b')]))
    expect(plan.notes.map((n) => n.id)).toEqual(['b'])
  })

  it('remembers a dismissal only until there is something new to offer', () => {
    const one = planCarry(snap([]), snap([{ ...blankDay('2026-04-01'), japaRounds: 1 }]))
    const two = planCarry(snap([]), snap([{ ...blankDay('2026-04-01'), japaRounds: 1 }, { ...blankDay('2026-04-02'), japaRounds: 2 }]))
    expect(carryKey(one)).not.toBe(carryKey(two))
  })

  it('keeps "Leave them here" per account, and offers again when the device has more', () => {
    const kept = new Map<string, string>()
    const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }
    const one = planCarry(snap([]), snap([{ ...blankDay('2026-04-01'), japaRounds: 1 }]))
    const two = planCarry(snap([]), snap([{ ...blankDay('2026-04-01'), japaRounds: 1 }, { ...blankDay('2026-04-02'), japaRounds: 2 }]))

    expect(carryDeclined('a', one, store)).toBe(false)
    declineCarry('a', one, store)
    // Settings opened again: the same offer stays away…
    expect(carryDeclined('a', one, store)).toBe(true)
    // …another account on this device is still asked…
    expect(carryDeclined('b', one, store)).toBe(false)
    // …and a day logged on the device since brings it back.
    expect(carryDeclined('a', two, store)).toBe(false)
  })

  it('treats storage that refuses as nothing remembered', () => {
    const refusing = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    const one = planCarry(snap([]), snap([{ ...blankDay('2026-04-01'), japaRounds: 1 }]))
    expect(() => declineCarry('a', one, refusing)).not.toThrow()
    expect(carryDeclined('a', one, refusing)).toBe(false)
  })
})
