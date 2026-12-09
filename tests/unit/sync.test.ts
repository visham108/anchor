// @vitest-environment node
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Outbox, type Pending } from '../../src/lib/backends/outbox'
import { SupabaseBackend } from '../../src/lib/backends/supabaseBackend'
import { openDb } from '../../src/lib/backends/idb'
import { blankDay } from '../../src/lib/day'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG } from '../../src/lib/types'
import { withMinutes } from '../../src/lib/day'

/**
 * The sync layer is the one place in Anchor where a bug costs someone their
 * record rather than their patience, so it is tested against a server that
 * can be taken away mid-sentence.
 */

/** Which columns identify a row, per table, as the real schema does. */
const KEYS: Record<string, string[]> = {
  settings: ['user_id'],
  activities: ['user_id', 'id'],
  days: ['user_id', 'date'],
  journal_entries: ['user_id', 'id'],
}

type Row = Record<string, unknown>

/**
 * Just enough Postgres: upsert by primary key, delete by equality, read back.
 * `offline` makes every call fail the way a dead connection does.
 */
class FakeServer {
  tables: Record<string, Row[]> = { settings: [], activities: [], days: [], journal_entries: [] }
  offline = false
  /** Every write that reached the server, in the order it arrived. */
  log: string[] = []

  from(table: string) {
    return new FakeQuery(this, table)
  }

  asClient(): SupabaseClient {
    return this as unknown as SupabaseClient
  }
}

type Result = { data: Row[] | Row | null; error: { message: string } | null; count?: number }

class FakeQuery implements PromiseLike<Result> {
  private mode: 'select' | 'upsert' | 'delete' = 'select'
  private payload: Row[] = []
  private filters: Array<[string, unknown]> = []
  private notIn: [string, string[]] | null = null
  private single = false
  private head = false

  constructor(private readonly server: FakeServer, private readonly table: string) {}

  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    this.mode = 'select'
    this.head = Boolean(opts?.head)
    return this
  }

  upsert(rows: Row | Row[]) {
    this.mode = 'upsert'
    this.payload = Array.isArray(rows) ? rows : [rows]
    return this
  }

  delete() {
    this.mode = 'delete'
    return this
  }

  eq(column: string, value: unknown) {
    this.filters.push([column, value])
    return this
  }

  /** Only the one shape the backend uses: `not(id, in, ("a","b"))`. */
  not(column: string, _op: string, list: string) {
    const names = list.slice(1, -1).split(',').map((s) => s.replace(/^"|"$/g, ''))
    this.notIn = [column, names.filter(Boolean)]
    return this
  }

  range(from: number, to: number) {
    this.from_ = from
    this.to_ = to
    return this
  }
  private from_ = 0
  private to_ = Number.MAX_SAFE_INTEGER

  maybeSingle() {
    this.single = true
    return this
  }

  private matches(row: Row): boolean {
    for (const [c, v] of this.filters) if (row[c] !== v) return false
    if (this.notIn) {
      const [c, names] = this.notIn
      if (names.includes(String(row[c]))) return false
    }
    return true
  }

  private run(): Result {
    if (this.server.offline) return { data: null, error: { message: 'network' } }
    const rows = this.server.tables[this.table] ?? []

    if (this.mode === 'upsert') {
      const keys = KEYS[this.table] ?? ['id']
      for (const incoming of this.payload) {
        const at = rows.findIndex((r) => keys.every((k) => r[k] === incoming[k]))
        if (at >= 0) rows[at] = { ...rows[at], ...incoming }
        else rows.push({ ...incoming })
      }
      this.server.log.push(`upsert ${this.table} ${this.payload.length}`)
      return { data: null, error: null }
    }

    if (this.mode === 'delete') {
      const kept = rows.filter((r) => !this.matches(r))
      this.server.log.push(`delete ${this.table} ${rows.length - kept.length}`)
      this.server.tables[this.table] = kept
      return { data: null, error: null }
    }

    const found = rows.filter((r) => this.matches(r))
    if (this.head) return { data: null, error: null, count: found.length }
    if (this.single) return { data: found[0] ?? null, error: null }
    return { data: found.slice(this.from_, this.to_ + 1), error: null }
  }

  then<A = Result, B = never>(
    ok?: ((value: Result) => A | PromiseLike<A>) | null,
    bad?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve(this.run()).then(ok, bad)
  }
}

/** A window that only does what the backend asks of it. */
function stubWindow() {
  const listeners = new Map<string, Set<() => void>>()
  const host = {
    addEventListener(type: string, fn: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)?.add(fn)
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn)
    },
  }
  vi.stubGlobal('window', host)
  return {
    fire(type: string) {
      for (const fn of listeners.get(type) ?? []) fn()
    },
    count(type: string) {
      return listeners.get(type)?.size ?? 0
    },
  }
}

let n = 0
/** A fresh IndexedDB name per test, so one test's queue is never another's. */
const freshUser = () => `u${(n += 1)}-${Date.now()}`

describe('the outbox keeps the order changes were made in', () => {
  const item = (date: string): Pending => ({ op: 'deleteDay', date })

  it('hands writes back oldest first, past the first ten', async () => {
    const db = await openDb(`outbox-order-${freshUser()}`)
    const box = new Outbox(db)
    const dates = Array.from({ length: 12 }, (_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`)
    for (const d of dates) await box.add(item(d))

    expect(await box.size()).toBe(12)
    const seen: string[] = []
    const sent = await box.drain(async (p) => {
      if (p.op === 'deleteDay') seen.push(p.date)
    })
    // Twelve, not ten then two: the keys are padded so they sort as numbers.
    expect(sent).toBe(12)
    expect(seen).toEqual(dates)
    expect(await box.size()).toBe(0)
  })

  it('stops at the first write the server will not take, and keeps the rest', async () => {
    const db = await openDb(`outbox-stop-${freshUser()}`)
    const box = new Outbox(db)
    for (const d of ['2026-02-01', '2026-02-02', '2026-02-03']) await box.add(item(d))

    const seen: string[] = []
    await expect(
      box.drain(async (p) => {
        if (p.op !== 'deleteDay') return
        if (p.date === '2026-02-02') throw new Error('network')
        seen.push(p.date)
      }),
    ).rejects.toThrow('network')

    // The first went out; the one that failed and the one behind it waited.
    expect(seen).toEqual(['2026-02-01'])
    expect(await box.size()).toBe(2)
  })

  it('is emptied outright when the whole record is replaced', async () => {
    const db = await openDb(`outbox-clear-${freshUser()}`)
    const box = new Outbox(db)
    await box.add(item('2026-03-01'))
    await box.clear()
    expect(await box.size()).toBe(0)
    // And numbering starts again without colliding with what was there.
    await box.add(item('2026-03-02'))
    expect(await box.size()).toBe(1)
  })
})

describe('a signed-in day survives losing the network', () => {
  let win: ReturnType<typeof stubWindow>

  beforeEach(() => {
    win = stubWindow()
  })

  const day = (date: string, minutes: number) =>
    withMinutes(blankDay(date), 'hear', minutes)

  function backendFor(server: FakeServer, user: string) {
    const b = new SupabaseBackend(server.asClient(), user, 'someone@example.com')
    // The account starts seeded, as the signup trigger leaves it.
    server.tables.settings.push({ user_id: user, config: DEFAULT_CONFIG })
    for (const a of DEFAULT_ACTIVITIES) server.tables.activities.push({ user_id: user, ...a })
    return b
  }

  it('writes straight through while the server is there', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = backendFor(server, user)

    await b.saveDay(day('2026-04-01', 30))
    expect(server.tables.days).toHaveLength(1)
    expect(b.describe()).toContain('someone@example.com')
    expect(b.describe()).not.toContain('waiting')
  })

  it('holds the change and says how many are waiting', async () => {
    const server = new FakeServer()
    const b = backendFor(server, freshUser())

    server.offline = true
    await b.saveDay(day('2026-04-02', 45))
    await b.saveDay(day('2026-04-03', 15))

    expect(server.tables.days).toHaveLength(0)
    expect(b.describe()).toContain('2 changes waiting to sync')

    // Nothing was lost on the way: the mirror has it, so the screen does too.
    server.offline = false
    const sent = await b.flush()
    expect(sent).toBe(2)
    expect(server.tables.days).toHaveLength(2)
    expect(b.describe()).not.toContain('waiting')
  })

  it('does not let an older change land on top of a newer one', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = backendFor(server, user)

    // Logged at home.
    await b.saveDay(day('2026-04-10', 60))
    expect(server.tables.days).toHaveLength(1)

    // Cleared on a plane. This one waits.
    server.offline = true
    await b.deleteDay('2026-04-10')
    expect(await (b as unknown as { queue(): Promise<Outbox> }).queue().then((q) => q.size())).toBe(1)

    // Filled in again after landing, with the signal back. The delete was
    // made first and must be sent first; if the new value goes out ahead of
    // it, the replay deletes the day the person just wrote.
    server.offline = false
    await b.saveDay(day('2026-04-10', 90))

    expect(server.tables.days).toHaveLength(1)
    expect((server.tables.days[0] as { log: Record<string, number> }).log.hear).toBe(90 * 60)
    expect(b.describe()).not.toContain('waiting')
  })

  it('empties the queue when the network comes back on its own', async () => {
    const server = new FakeServer()
    const b = backendFor(server, freshUser())

    server.offline = true
    await b.saveDay(day('2026-04-20', 20))
    expect(server.tables.days).toHaveLength(0)
    expect(win.count('online')).toBe(1)

    // No further edit — just signal. Someone who logs on a plane and then
    // puts the phone away gets their day sent anyway.
    server.offline = false
    win.fire('online')
    await vi.waitFor(() => expect(server.tables.days).toHaveLength(1))

    b.dispose()
    expect(win.count('online')).toBe(0)
  })

  it('falls back to the last synced copy rather than an empty screen', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = backendFor(server, user)

    await b.saveDay(day('2026-05-01', 75))
    await b.load()

    server.offline = true
    const snap = await b.load()
    expect(Object.keys(snap.days)).toEqual(['2026-05-01'])
    expect(snap.days['2026-05-01']?.log.hear).toBe(75 * 60)
    expect(b.describe()).toContain('Offline')
  })

  it('reads Project work back as Projects, not Spiritual', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = new SupabaseBackend(server.asClient(), user, 'someone@example.com')
    server.tables.settings.push({ user_id: user, config: DEFAULT_CONFIG })
    server.tables.activities.push({
      user_id: user, id: 'proj', name: 'Project work', description: '', category: 'p',
      min_work: 30, min_off: 30, position: 13, enabled: true,
    })
    const snap = await b.load()
    expect(snap.activities.find((a) => a.id === 'proj')?.category).toBe('p')
  })

  it('adds many days and notes in one go, and holds them while offline', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = backendFor(server, user)
    const note = {
      id: 'n1', at: '2026-03-01T06:00:00.000Z', date: '2026-03-01', title: 'Kept', body: '',
      tags: [], mood: null, pinned: false, createdAt: '2026-03-01T06:00:00.000Z', updatedAt: '2026-03-01T06:00:00.000Z',
    }

    server.offline = true
    await b.saveMany([day('2026-03-01', 20), day('2026-03-02', 40)], [note])
    expect(server.tables.days).toHaveLength(0)
    expect(b.describe()).toContain('1 change waiting')

    server.offline = false
    await b.flush()
    expect(server.tables.days.map((d) => d.date).sort()).toEqual(['2026-03-01', '2026-03-02'])
    expect(server.tables.journal_entries.map((e) => e.id)).toEqual(['n1'])
    const snap = await b.load()
    expect(snap.days['2026-03-02']?.log.hear).toBe(40 * 60)
  })

  it('forgets queued edits to a record that no longer exists', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = backendFor(server, user)

    server.offline = true
    await b.saveDay(day('2026-06-01', 30))
    server.offline = false

    // A restore replaces everything. Replaying that edit afterwards would
    // put a day back that the restored record does not have.
    await b.replaceAll({
      config: DEFAULT_CONFIG,
      activities: DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
      days: { '2026-07-01': day('2026-07-01', 10) },
      journal: [],
    })

    expect(server.tables.days.map((d) => d.date)).toEqual(['2026-07-01'])
    expect(b.describe()).not.toContain('waiting')
  })
})
