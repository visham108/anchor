import type { Snapshot } from './backends/types'
import type { Day, JournalEntry } from './types'
import { isTracked } from './day'
import { planMerge } from './import/merge'

/**
 * What this device holds that the account does not, worked out before
 * anything is written.
 *
 * Signing in starts from the account's record. Anything recorded here while
 * signed out stays in this device's own database, untouched, and this is the
 * only thing that reads it. It is offered to the account as a merge, never as
 * a replacement: a day the account lacks is added, a day both hold gains only
 * what the account left empty, and where the two disagree the account's
 * figure stands. That way the offer is safe to make however much the account
 * already holds, which is what makes it safe to make at all.
 */

export interface CarryPlan {
  /** Days to write: new to the account, or the account's day with gaps filled. */
  days: Day[]
  /** Notes the account does not hold. */
  notes: JournalEntry[]
  /** Days the account lacked entirely. */
  added: number
  /** Days both held where the device filled something in. */
  filled: number
  /** Figures where the two disagreed and the account's was kept. */
  kept: number
}

export function planCarry(account: Snapshot, device: Snapshot): CarryPlan {
  // A day opened on the device and left blank is not a record of anything.
  const incoming = Object.values(device.days).filter((d) => isTracked(d) || Object.values(d.log).some((s) => s > 0))
  const plan = planMerge(account.days, incoming, { dayType: 'keep-mine' })
  const held = new Set(account.journal.map((e) => e.id))
  const notes = device.journal.filter((e) => !held.has(e.id))
  return {
    days: [...plan.added, ...plan.updated],
    notes,
    added: plan.added.length,
    filled: plan.updated.length,
    kept: plan.conflicts.length,
  }
}

export function carryIsEmpty(plan: CarryPlan): boolean {
  return plan.days.length === 0 && plan.notes.length === 0
}

/**
 * A short fingerprint of what was offered, so that "not now" holds until the
 * device has something new to offer rather than for ever, or for a minute.
 */
export function carryKey(plan: CarryPlan): string {
  const last = plan.days.reduce((m, d) => (d.date > m ? d.date : m), '')
  return `${plan.days.length}:${plan.notes.length}:${last}`
}

/** The bit of browser storage this needs; a test passes its own. */
type Store = Pick<Storage, 'getItem' | 'setItem'>

/** Where "Leave them here" is remembered: one fingerprint per account, on this device. */
const LEFT = 'anchor.carry-left.'

/** True when this account was offered exactly this and said "Leave them here". */
export function carryDeclined(userId: string, plan: CarryPlan, store: Store = localStorage): boolean {
  try { return store.getItem(LEFT + userId) === carryKey(plan) } catch { return false }
}

/** Remembers "Leave them here" until the device has something new to offer. */
export function declineCarry(userId: string, plan: CarryPlan, store: Store = localStorage): void {
  // Private browsing can refuse storage; the offer then simply comes back.
  try { store.setItem(LEFT + userId, carryKey(plan)) } catch { /* nothing to do */ }
}

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** One sentence saying what bringing the device record up would do. */
export function describeCarry(plan: CarryPlan): string {
  const parts: string[] = []
  if (plan.added) parts.push(`${count(plan.added, 'day')} your account does not have`)
  if (plan.filled) parts.push(`${count(plan.filled, 'day')} it holds only in part`)
  if (plan.notes.length) parts.push(count(plan.notes.length, 'note'))
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] ?? 'nothing'
  return `This device holds ${list}.`
}
