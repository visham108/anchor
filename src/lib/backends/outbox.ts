import type { Activity, Config, Day, JournalEntry } from '../types'
import type { Snapshot } from './types'
import { idbAll, idbDelete, idbKeys, idbPut } from './idb'

/**
 * Writes waiting for the network.
 *
 * Every change is applied to the screen and to this device immediately, then
 * sent. If sending fails — a tunnel, a plane, a dead café wifi — the change
 * is appended here and sent later, in the order it was made. Order is the
 * whole point: clearing a day and then filling it again must not arrive the
 * other way round.
 *
 * The queue is deliberately dumb. It does not merge, reorder or drop writes,
 * because every rule of that kind is a rule about which of two truths wins,
 * and those belong where a person can see them, not in a replay loop.
 */

export type Pending =
  | { op: 'config'; config: Config }
  | { op: 'activities'; activities: Activity[] }
  | { op: 'day'; day: Day }
  | { op: 'deleteDay'; date: string }
  | { op: 'entry'; entry: JournalEntry }
  | { op: 'deleteEntry'; id: string }
  | { op: 'many'; days: Day[]; entries: JournalEntry[] }
  | { op: 'replaceAll'; snapshot: Snapshot }

const STORE = 'outbox' as const
/** Wide enough that the keys sort as numbers for longer than the app will live. */
const WIDTH = 12

export class Outbox {
  /** The next key to use; set from what is already queued, on first touch. */
  private next: number | null = null

  constructor(private readonly db: IDBDatabase) {}

  private async nextKey(): Promise<string> {
    if (this.next == null) {
      const keys = await idbKeys(this.db, STORE)
      const last = keys.length ? Number(keys[keys.length - 1]) : 0
      this.next = Number.isFinite(last) ? last + 1 : 1
    }
    const key = String(this.next).padStart(WIDTH, '0')
    this.next += 1
    return key
  }

  async add(item: Pending): Promise<void> {
    await idbPut(this.db, STORE, await this.nextKey(), item)
  }

  async size(): Promise<number> {
    return (await idbKeys(this.db, STORE)).length
  }

  /**
   * Sends everything waiting, oldest first, and stops at the first failure —
   * leaving that write and everything after it in place. A half-replayed
   * queue is worse than an unreplayed one.
   *
   * Returns how many were sent.
   */
  async drain(send: (item: Pending) => Promise<void>): Promise<number> {
    const keys = await idbKeys(this.db, STORE)
    const items = await idbAll<Pending>(this.db, STORE)
    let sent = 0
    for (let i = 0; i < keys.length; i += 1) {
      const item = items[i]
      const key = keys[i]
      if (!item || !key) continue
      await send(item)
      await idbDelete(this.db, STORE, key)
      sent += 1
    }
    return sent
  }

  async clear(): Promise<void> {
    for (const key of await idbKeys(this.db, STORE)) await idbDelete(this.db, STORE, key)
    this.next = null
  }
}
