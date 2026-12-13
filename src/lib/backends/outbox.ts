import type { Activity, Config, Day, JournalEntry } from '../types'
import type { Snapshot } from './types'
import { done, idbAll, idbClear, idbKeys } from './idb'

/**
 * Writes on their way to the server.
 *
 * Every change is written here first and sent from here, one at a time, in
 * the order it was made. Order is the whole point: clearing a day and then
 * filling it again must not arrive the other way round. Writing first means a
 * change made just before the app is closed is already safe on the device,
 * whether or not its request got out.
 *
 * A change the server refuses for good — a value past a database limit, a
 * row it will never accept — is taken out of the line and kept in `refused`
 * with the reason, so one bad row cannot hold back every change behind it.
 * The queue does not merge, reorder or rewrite writes otherwise.
 */

export type Pending = (
  | { op: 'config'; config: Config }
  | { op: 'activities'; activities: Activity[] }
  | { op: 'day'; day: Day }
  | { op: 'deleteDay'; date: string }
  | { op: 'entry'; entry: JournalEntry }
  | { op: 'deleteEntry'; id: string; /** Its pictures, to take out of the account too. */ photos?: string[] }
  | { op: 'photo'; id: string; type: string }
  | { op: 'dropPhotos'; ids: string[] }
  | { op: 'many'; days: Day[]; entries: JournalEntry[] }
  | { op: 'replaceAll'; snapshot: Snapshot }
) & {
  /** When the change was made on this device; older queues have none. */
  at?: string
}

/** A change the server would not take, and why. */
export interface Refused {
  item: Pending
  reason: string
  at: string
}

const STORE = 'outbox' as const
/** Wide enough that the keys sort as numbers for longer than the app will live. */
const WIDTH = 12

/** Thrown by a sender to say: this will never succeed, stop retrying it. */
export class Permanent extends Error {
  constructor(message: string, readonly code = '') {
    super(message)
    this.name = 'Permanent'
  }
}

export class Outbox {
  constructor(private readonly db: IDBDatabase) {}

  /**
   * Appends one change. The key is read and used inside one transaction, so
   * two changes made at the same moment can never share a number.
   */
  async add(item: Pending): Promise<void> {
    const tx = this.db.transaction(STORE, 'readwrite')
    const os = tx.objectStore(STORE)
    const last = os.openCursor(null, 'prev')
    last.onsuccess = () => {
      const n = last.result ? Number(last.result.key) : 0
      os.put(item, String((Number.isFinite(n) ? n : 0) + 1).padStart(WIDTH, '0'))
    }
    await done(tx)
  }

  async size(): Promise<number> {
    return (await idbKeys(this.db, STORE)).length
  }

  /** Everything waiting, oldest first. */
  async items(): Promise<Pending[]> {
    return idbAll<Pending>(this.db, STORE)
  }

  /** The oldest change waiting, with its key. */
  private async head(): Promise<[string, Pending] | null> {
    const tx = this.db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).openCursor()
    let head: [string, Pending] | null = null
    req.onsuccess = () => {
      const c = req.result
      if (c) head = [String(c.key), c.value as Pending]
    }
    await done(tx)
    return head
  }

  private async take(key: string, refused?: Refused): Promise<void> {
    const tx = this.db.transaction(refused ? [STORE, 'refused'] : [STORE], 'readwrite')
    tx.objectStore(STORE).delete(key)
    if (refused) tx.objectStore('refused').put(refused, key)
    await done(tx)
  }

  /**
   * Sends everything waiting, oldest first, including changes added while it
   * runs. A failure that may pass — no network, a server error — stops it,
   * leaving that change and everything after it in place. A `Permanent`
   * failure moves that one change to `refused` and carries on.
   *
   * Returns how many were sent.
   */
  async drain(send: (item: Pending) => Promise<void>): Promise<number> {
    let sent = 0
    for (;;) {
      const head = await this.head()
      if (!head) return sent
      const [key, item] = head
      try {
        await send(item)
      } catch (e) {
        if (!(e instanceof Permanent)) throw e
        await this.take(key, { item, reason: e.message, at: new Date().toISOString() })
        continue
      }
      await this.take(key)
      sent += 1
    }
  }

  async clear(): Promise<void> {
    await idbClear(this.db, STORE)
  }

  async refused(): Promise<Refused[]> {
    return idbAll<Refused>(this.db, 'refused')
  }

  async forgetRefused(): Promise<void> {
    await idbClear(this.db, 'refused')
  }
}

/** Puts a waiting change back into a record read from the server. */
export function overlay(snap: Snapshot, items: Pending[]): Snapshot {
  let out: Snapshot = { ...snap, days: { ...snap.days }, journal: [...snap.journal] }
  const putEntry = (e: JournalEntry) => {
    out.journal = [e, ...out.journal.filter((x) => x.id !== e.id)]
  }
  for (const item of items) {
    switch (item.op) {
      case 'config':
        out.config = item.config
        break
      case 'activities':
        out.activities = item.activities
        break
      case 'day':
        out.days[item.day.date] = item.day
        break
      case 'deleteDay':
        delete out.days[item.date]
        break
      case 'entry':
        putEntry(item.entry)
        break
      case 'deleteEntry':
        out.journal = out.journal.filter((e) => e.id !== item.id)
        break
      case 'many':
        for (const d of item.days) out.days[d.date] = d
        for (const e of item.entries) putEntry(e)
        break
      case 'replaceAll':
        out = { ...item.snapshot, days: { ...item.snapshot.days }, journal: [...item.snapshot.journal] }
        break
      case 'photo':
      case 'dropPhotos':
        // Bytes, not record: what the note shows is already in its own change.
        break
    }
  }
  return out
}
