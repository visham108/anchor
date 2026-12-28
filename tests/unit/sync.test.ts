// @vitest-environment node
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Outbox, Permanent, type Pending } from '../../src/lib/backends/outbox'
import { SupabaseBackend } from '../../src/lib/backends/supabaseBackend'
import { LocalBackend } from '../../src/lib/backends/localBackend'
import { openDb } from '../../src/lib/backends/idb'
import { blankDay } from '../../src/lib/day'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG } from '../../src/lib/types'
import { withMinutes } from '../../src/lib/day'
import { newEntry } from '../../src/lib/journal'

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
/** The tables whose rows carry an edit time, and keep the newer one. */
const STAMPED = new Set(['settings', 'days', 'journal_entries'])

type Row = Record<string, unknown>
type Err = { message: string; code: string }
type Result = { data: Row[] | Row | null; error: Err | null; status: number; count?: number }

const ok = (data: Row[] | Row | null = null, count?: number): Result => ({ data, error: null, status: 200, count })
const fail = (status: number, code: string, message: string): Result => ({ data: null, error: { message, code }, status })

/**
 * Just enough Postgres: upsert by primary key, delete by equality, read back,
 * and the rules the migrations add — the check constraints, the newer edit
 * winning, deleted notes staying deleted, and a replace that happens whole or
 * not at all. `offline` makes every call fail the way a dead connection does;
 * `down` fails only writes, as a struggling server does.
 */
class FakeServer {
  tables: Record<string, Row[]> = { settings: [], activities: [], days: [], journal_entries: [] }
  tombstones: Array<{ user_id: string; id: string; deleted_at: string }> = []
  offline = false
  down = false
  /** Rows a policy refuses, as row-level security would (42501). */
  refuse: (table: string, row: Row) => boolean = () => false
  /** Every write that reached the server, in the order it arrived. */
  log: string[] = []

  /** What reached the file store: each upload's path and the type it was sent as. */
  uploads: Array<{ path: string; type: string | undefined }> = []
  removed: string[] = []

  asClient(uid: string): SupabaseClient {
    return {
      from: (table: string) => new FakeQuery(this, table),
      storage: {
        from: () => ({
          upload: (path: string, _blob: Blob, opts: { contentType?: string }) => {
            if (this.offline) return Promise.resolve({ data: null, error: { message: 'network', statusCode: '0' } })
            this.uploads.push({ path, type: opts.contentType })
            return Promise.resolve({ data: { path }, error: null })
          },
          remove: (paths: string[]) => {
            this.removed.push(...paths)
            return Promise.resolve({ data: [], error: null })
          },
        }),
      },
      rpc: (name: string, args: { snap: Snap }) => Promise.resolve(this.rpc(uid, name, args)),
    } as unknown as SupabaseClient
  }

  /** The `check` constraints in supabase/migrations that a client can trip. */
  violates(table: string, row: Row): string | null {
    if (table === 'days') {
      const log = (row.log ?? {}) as Record<string, unknown>
      for (const v of Object.values(log)) {
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 54_000) return 'days_log_check'
      }
      const r = row.japa_rounds
      if (r != null && (typeof r !== 'number' || !Number.isInteger(r) || r < 0 || r > 200)) return 'days_japa_rounds_check'
    }
    if (table === 'journal_entries') {
      const m = row.mood
      if (m != null && (typeof m !== 'number' || m < 1 || m > 5)) return 'journal_entries_mood_check'
      if (Array.isArray(row.tags) && row.tags.length > 50) return 'journal_entries_tags_check'
    }
    return null
  }

  /** Checks a whole statement first: Postgres changes no row if one fails. */
  admit(table: string, rows: Row[]): Result | null {
    if (this.offline) return fail(0, '', 'network')
    if (this.down) return fail(503, '', 'unavailable')
    for (const row of rows) {
      if (this.refuse(table, row)) return fail(403, '42501', 'new row violates row-level security policy')
      const c = this.violates(table, row)
      if (c) return fail(400, '23514', `new row violates check constraint "${c}"`)
    }
    return null
  }

  upsert(table: string, incoming: Row[], keys: string[]): void {
    const rows = this.tables[table] ?? []
    for (const row of incoming) {
      const at = rows.findIndex((r) => keys.every((k) => r[k] === row[k]))
      if (at >= 0) {
        const held = rows[at] as Row
        // keep_newer(): an edit older than the stored one is ignored.
        if (STAMPED.has(table) && row.client_at && held.client_at && String(row.client_at) < String(held.client_at)) continue
        rows[at] = { ...held, ...row }
      } else {
        // journal_skip_deleted(): a note deleted after this save stays deleted.
        if (table === 'journal_entries') {
          const t = this.tombstones.find((x) => x.user_id === row.user_id && x.id === row.id)
          if (t && row.client_at && t.deleted_at >= String(row.client_at)) continue
        }
        rows.push({ ...row })
      }
    }
    this.tables[table] = rows
  }

  remove(table: string, keep: (r: Row) => boolean): number {
    const rows = this.tables[table] ?? []
    const gone = rows.filter((r) => !keep(r))
    this.tables[table] = rows.filter(keep)
    // journal_remember_delete()
    if (table === 'journal_entries') {
      const now = new Date().toISOString()
      for (const r of gone) this.tombstones.push({ user_id: String(r.user_id), id: String(r.id), deleted_at: now })
    }
    return gone.length
  }

  rpc(uid: string, name: string, { snap }: { snap: Snap }): Result {
    if (name !== 'replace_snapshot') return fail(404, 'PGRST202', `Could not find the function ${name}`)
    const mine = (rows: Row[]): Row[] => rows.map((r) => ({ ...r, user_id: uid }))
    const acts = mine(snap.activities)
    const days = mine(snap.days)
    const notes = mine(snap.journal)
    // One transaction: everything is checked before anything is touched.
    const bad = this.admit('activities', acts) ?? this.admit('days', days) ?? this.admit('journal_entries', notes)
    if (bad) return bad
    this.log.push(`replace ${days.length} days ${notes.length} notes`)
    const others = (r: Row) => r.user_id !== uid
    this.tables.settings = [...this.tables.settings.filter(others), { user_id: uid, config: snap.config }]
    this.tables.activities = [...this.tables.activities.filter(others), ...acts]
    this.tables.days = [...this.tables.days.filter(others), ...days]
    this.tables.journal_entries = [...this.tables.journal_entries.filter(others), ...notes]
    const ids = new Set(notes.map((n) => n.id))
    this.tombstones = this.tombstones.filter((t) => t.user_id !== uid || !ids.has(t.id))
    return ok()
  }
}

type Snap = { config: unknown; activities: Row[]; days: Row[]; journal: Row[] }

class FakeQuery implements PromiseLike<Result> {
  private mode: 'select' | 'upsert' | 'delete' = 'select'
  private payload: Row[] = []
  private conflict: string[] | null = null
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

  upsert(rows: Row | Row[], opts?: { onConflict?: string }) {
    this.mode = 'upsert'
    this.payload = Array.isArray(rows) ? rows : [rows]
    this.conflict = opts?.onConflict ? opts.onConflict.split(',') : null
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

  in(column: string, values: string[]) {
    this.oneOf = [column, values]
    return this
  }
  private oneOf: [string, string[]] | null = null

  is(column: string, value: null) {
    this.filters.push([column, value])
    return this
  }

  gt(column: string, value: string) {
    this.after = [column, value]
    return this
  }
  private after: [string, string] | null = null

  order(_column: string) {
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
    if (this.after && !(Date.parse(String(row[this.after[0]])) > Date.parse(this.after[1]))) return false
    if (this.oneOf && !this.oneOf[1].includes(String(row[this.oneOf[0]]))) return false
    if (this.notIn) {
      const [c, names] = this.notIn
      if (names.includes(String(row[c]))) return false
    }
    return true
  }

  private run(): Result {
    const s = this.server
    if (s.offline) return fail(0, '', 'network')

    if (this.mode === 'upsert') {
      const bad = s.admit(this.table, this.payload)
      if (bad) return bad
      // The real primary key, not whatever the caller names: a conflict
      // target that is not a unique key is an error in Postgres.
      const keys = KEYS[this.table] ?? ['id']
      if (this.conflict && this.conflict.join() !== keys.join()) {
        return fail(400, '42P10', 'there is no unique or exclusion constraint matching the ON CONFLICT specification')
      }
      s.upsert(this.table, this.payload, keys)
      s.log.push(`upsert ${this.table} ${this.payload.length}`)
      return ok()
    }

    if (this.mode === 'delete') {
      if (s.down) return fail(503, '', 'unavailable')
      const n = s.remove(this.table, (r) => !this.matches(r))
      s.log.push(`delete ${this.table} ${n}`)
      return ok()
    }

    const rows = s.tables[this.table] ?? []
    const found = rows.filter((r) => this.matches(r))
    if (this.head) return ok(null, found.length)
    if (this.single) return ok(found[0] ?? null)
    return ok(found.slice(this.from_, this.to_ + 1))
  }

  then<A = Result, B = never>(
    onOk?: ((value: Result) => A | PromiseLike<A>) | null,
    onBad?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve(this.run()).then(onOk, onBad)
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

  it('stops at the first write that fails for now, and keeps the rest', async () => {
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

  it('sets aside a write the server will never take, and sends the rest', async () => {
    const db = await openDb(`outbox-refuse-${freshUser()}`)
    const box = new Outbox(db)
    for (const d of ['2026-02-11', '2026-02-12', '2026-02-13']) await box.add(item(d))

    const seen: string[] = []
    const sent = await box.drain(async (p) => {
      if (p.op !== 'deleteDay') return
      if (p.date === '2026-02-12') throw new Permanent('violates check constraint', '23514')
      seen.push(p.date)
    })

    // One bad row no longer holds back every change made after it.
    expect(sent).toBe(2)
    expect(seen).toEqual(['2026-02-11', '2026-02-13'])
    expect(await box.size()).toBe(0)
    const refused = await box.refused()
    expect(refused).toHaveLength(1)
    expect(refused[0]?.item).toEqual(item('2026-02-12'))
    expect(refused[0]?.reason).toContain('check constraint')
    await box.forgetRefused()
    expect(await box.refused()).toHaveLength(0)
  })

  it('gives changes made at the same moment their own places', async () => {
    const db = await openDb(`outbox-race-${freshUser()}`)
    const box = new Outbox(db)
    const dates = Array.from({ length: 8 }, (_, i) => `2026-02-2${i}`)
    // Not awaited one by one: all eight are in flight together.
    await Promise.all(dates.map((d) => box.add(item(d))))
    expect(await box.size()).toBe(8)
    const seen = (await box.items()).map((p) => (p.op === 'deleteDay' ? p.date : ''))
    expect(seen.sort()).toEqual(dates)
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
    const b = new SupabaseBackend(server.asClient(user), user, 'someone@example.com')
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
    const b = new SupabaseBackend(server.asClient(user), user, 'someone@example.com')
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

  it('keeps to the database limits, so the server never has to refuse them', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = backendFor(server, user)

    const wild = { ...blankDay('2026-08-01'), log: { hear: 999_999, read: -5, chant: 12.6 }, japaRounds: 16.4 }
    await b.saveDay(wild)

    const row = server.tables.days[0] as { log: Record<string, number>; japa_rounds: number }
    expect(row.log).toEqual({ hear: 54_000, read: 0, chant: 13 })
    expect(row.japa_rounds).toBe(16)
    expect(b.describe()).not.toContain('not accepted')
  })

  it('sets a refused change aside, says so, and lets the next ones through', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = backendFor(server, user)
    server.refuse = (table, row) => table === 'days' && row.date === '2026-08-02'

    await b.saveDay(day('2026-08-02', 30))
    await b.saveDay(day('2026-08-03', 40))

    expect(server.tables.days.map((d) => d.date)).toEqual(['2026-08-03'])
    expect(b.describe()).toContain('1 change not accepted')
    expect(b.describe()).not.toContain('waiting')
    const refused = await b.refused()
    expect(refused).toHaveLength(1)
    expect(refused[0]?.reason).toContain('row-level security')
    await b.forgetRefused()
    expect(b.describe()).not.toContain('not accepted')
  })

  it('keeps waiting changes on screen after a reload', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = backendFor(server, user)

    // The server answers reads but cannot take writes.
    server.down = true
    await b.saveDay(day('2026-08-04', 55))
    const snap = await b.load()

    expect(server.tables.days).toHaveLength(0)
    expect(snap.days['2026-08-04']?.log.hear).toBe(55 * 60)
    expect(b.describe()).toContain('1 change waiting')
  })

  it('keeps the newer edit when an older one from another device arrives late', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const server = new FakeServer()
      const user = freshUser()
      const phone = backendFor(server, user)
      const laptop = new SupabaseBackend(server.asClient(user), user, 'someone@example.com')

      // The phone logs 20 minutes on a plane at nine…
      vi.setSystemTime(new Date('2026-08-05T09:00:00Z'))
      server.offline = true
      await phone.saveDay(day('2026-08-05', 20))

      // …the laptop logs 50 at ten, online…
      vi.setSystemTime(new Date('2026-08-05T10:00:00Z'))
      server.offline = false
      await laptop.saveDay(day('2026-08-05', 50))

      // …and the phone lands at eleven and sends its older edit.
      vi.setSystemTime(new Date('2026-08-05T11:00:00Z'))
      await phone.flush()

      const row = server.tables.days[0] as { log: Record<string, number> }
      expect(row.log.hear).toBe(50 * 60)
      expect(phone.describe()).not.toContain('waiting')
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not bring back a note deleted after a late save was made', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const server = new FakeServer()
      const user = freshUser()
      const phone = backendFor(server, user)
      const laptop = new SupabaseBackend(server.asClient(user), user, 'someone@example.com')
      const note = {
        id: '00000000-0000-4000-8000-000000000001', at: '2026-08-06T06:00:00.000Z', date: '2026-08-06',
        title: 'Draft', body: '', tags: [], mood: null, pinned: false,
        createdAt: '2026-08-06T06:00:00.000Z', updatedAt: '2026-08-06T06:00:00.000Z',
      }
      vi.setSystemTime(new Date('2026-08-06T08:00:00Z'))
      await laptop.saveEntry(note)

      vi.setSystemTime(new Date('2026-08-06T09:00:00Z'))
      server.offline = true
      await phone.saveEntry({ ...note, title: 'Edited offline' })

      vi.setSystemTime(new Date('2026-08-06T10:00:00Z'))
      server.offline = false
      await laptop.deleteEntry(note.id)

      vi.setSystemTime(new Date('2026-08-06T11:00:00Z'))
      await phone.flush()
      expect(server.tables.journal_entries).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets two accounts hold the same note', async () => {
    const server = new FakeServer()
    const one = freshUser()
    const two = freshUser()
    const note = {
      id: '00000000-0000-4000-8000-000000000002', at: '2026-08-07T06:00:00.000Z', date: '2026-08-07',
      title: 'Shared', body: '', tags: [], mood: null, pinned: false,
      createdAt: '2026-08-07T06:00:00.000Z', updatedAt: '2026-08-07T06:00:00.000Z',
    }
    await backendFor(server, one).saveEntry(note)
    await backendFor(server, two).saveEntry(note)
    expect(server.tables.journal_entries.map((e) => e.user_id).sort()).toEqual([one, two].sort())
  })

  it('replaces the whole record or none of it', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = backendFor(server, user)
    const note = {
      id: 'kept', at: '2026-08-08T06:00:00.000Z', date: '2026-08-08', title: 'Kept', body: '',
      tags: [], mood: null, pinned: false, createdAt: '2026-08-08T06:00:00.000Z', updatedAt: '2026-08-08T06:00:00.000Z',
    }
    await b.saveDay(day('2026-08-08', 30))
    await b.saveEntry(note)

    // One row in the file is refused: nothing at all may change.
    server.refuse = (table, row) => table === 'journal_entries' && row.id === 'bad'
    await b.replaceAll({
      config: DEFAULT_CONFIG,
      activities: DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
      days: { '2026-09-01': day('2026-09-01', 10) },
      journal: [{ ...note, id: 'bad' }],
    })
    expect(server.tables.days.map((d) => d.date)).toEqual(['2026-08-08'])
    expect(server.tables.journal_entries.map((e) => e.id)).toEqual(['kept'])
    expect(b.describe()).toContain('1 change not accepted')
  })

  it('takes boxes removed since out of the account on a restore', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = backendFor(server, user)
    server.tables.activities.push({ user_id: user, id: 'added-later', name: 'Added later', category: 'm' })

    await b.replaceAll({
      config: DEFAULT_CONFIG,
      activities: DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
      days: {},
      journal: [],
    })
    expect(server.tables.activities.some((a) => a.id === 'added-later')).toBe(false)
    expect(server.tables.activities).toHaveLength(DEFAULT_ACTIVITIES.length)
  })
})

describe('the record on this device', () => {
  it('is replaced whole or not at all', async () => {
    const local = new LocalBackend(`replace-${freshUser()}`)
    await local.saveDay(withMinutes(blankDay('2026-10-01'), 'hear', 30))

    // A value IndexedDB cannot store fails partway through the replace. The
    // clear before it must not be kept, or the device is left empty.
    const broken = { ...blankDay('2026-10-02'), log: { hear: () => 1 } } as unknown as ReturnType<typeof blankDay>
    await expect(
      local.replaceAll({
        config: DEFAULT_CONFIG,
        activities: DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
        days: { '2026-10-02': broken },
        journal: [],
      }),
    ).rejects.toThrow()

    const snap = await local.load()
    expect(Object.keys(snap.days)).toEqual(['2026-10-01'])
  })
})

describe('files on a note reach the account as what they are', () => {
  beforeEach(() => {
    stubWindow()
  })

  it('sends a PDF and a document under their own types, and keeps their names', async () => {
    const server = new FakeServer()
    const user = freshUser()
    const b = new SupabaseBackend(server.asClient(user), user, 'someone@example.com')
    server.tables.settings.push({ user_id: user, config: DEFAULT_CONFIG })

    const pdf = { id: crypto.randomUUID(), type: 'application/pdf', name: 'Reading plan.pdf', size: 12 }
    const doc = {
      id: crypto.randomUUID(),
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      name: 'Letter.docx',
      size: 9,
    }
    await b.savePhotos([
      { id: pdf.id, blob: new Blob(['%PDF-1.4 made up'], { type: 'application/pdf' }) },
      // As some systems hand a Word file over: with no type of its own.
      { id: doc.id, blob: new Blob(['made up']) },
    ])
    await b.saveEntry(newEntry(new Date('2026-12-08T09:00:00Z'), 'With files.', { photos: [pdf, doc] }))

    expect(server.uploads).toEqual(expect.arrayContaining([
      { path: `${user}/${pdf.id}`, type: 'application/pdf' },
      { path: `${user}/${doc.id}`, type: doc.type },
    ]))
    const row = server.tables.journal_entries[0] as { photos: unknown }
    expect(row.photos).toEqual([pdf, doc])

    // Taking one off the note takes it out of the account.
    const saved = (await b.load()).journal[0]
    await b.saveEntry({ ...saved, photos: [pdf], updatedAt: new Date().toISOString() })
    expect(server.removed).toEqual([`${user}/${doc.id}`])
  })
})

describe('what changed elsewhere while Anchor was open', () => {
  beforeEach(() => {
    stubWindow()
  })

  const nobody = () => false
  async function opened() {
    const server = new FakeServer()
    const user = freshUser()
    server.tables.settings.push({ user_id: user, config: DEFAULT_CONFIG })
    const row = (date: string, read: number, at: string) => ({
      user_id: user, date, day_type: 'reg', log: { read: read * 60 }, morning_program: {}, updated_at: at, client_at: at,
    })
    const put = (r: Row) => server.upsert('days', [r], ['user_id', 'date'])
    put(row('2026-12-01', 10, '2026-12-01T10:00:00Z'))
    put(row('2026-12-02', 20, '2026-12-02T10:00:00Z'))
    const b = new SupabaseBackend(server.asClient(user), user, 'someone@example.com')
    await b.load()
    return { server, user, b, row, put }
  }

  it('brings only what is new, and keeps it on this device', async () => {
    const { server, b, row, put } = await opened()
    put(row('2026-12-01', 45, '2026-12-03T09:00:00Z'))
    const news = await b.news(nobody)
    // The last few seconds before are read again, in case two changes crossed;
    // the store passes over a day that is the same.
    expect(news.days.find((d) => d.date === '2026-12-01')!.log.read).toBe(2700)
    put(row('2026-12-02', 21, '2026-12-03T09:30:00Z'))
    expect((await b.news(nobody)).days.map((d) => [d.date, d.log.read])).toContainEqual(['2026-12-02', 1260])
    put(row('2026-12-04', 5, '2026-12-04T09:30:00Z'))
    await b.news(nobody)
    expect((await b.news(nobody)).days.map((d) => d.date)).toEqual(['2026-12-04'])
    await new Promise((r) => setTimeout(r, 20))
    server.offline = true
    expect((await b.load()).days['2026-12-01']!.log.read).toBe(2700)
  })

  it('leaves alone a day being edited here, or still waiting to be sent', async () => {
    const { server, b, row, put } = await opened()
    put(row('2026-12-01', 45, '2026-12-03T09:00:00Z'))
    put(row('2026-12-02', 50, '2026-12-03T09:00:01Z'))
    expect((await b.news((k) => k === 'day:2026-12-01')).days.map((d) => d.date)).toEqual(['2026-12-02'])

    server.down = true
    await b.saveDay(withMinutes(blankDay('2026-12-02'), 'read', 5))
    put(row('2026-12-02', 55, '2026-12-03T09:00:02Z'))
    expect((await b.news(nobody)).days.map((d) => d.date)).not.toContain('2026-12-02')
  })

  it('says nothing when the account cannot be reached', async () => {
    const { server, b } = await opened()
    server.offline = true
    expect(await b.news(nobody)).toEqual({ days: [], entries: [], gone: [] })
  })

  it('brings settings and boxes changed elsewhere, unless they are being changed here', async () => {
    const { server, user, b } = await opened()
    const at = '2026-12-05T10:00:00Z'
    server.tables.settings = [{ user_id: user, config: { ...DEFAULT_CONFIG, japaRoundsTarget: 20 }, updated_at: at }]
    server.tables.activities = DEFAULT_ACTIVITIES.map((a) => ({
      user_id: user, id: a.id, name: a.id === 'gym' ? 'Strength' : a.name, description: a.description, category: a.category,
      min_work: a.minWork, min_off: a.minOff, position: a.position, enabled: a.enabled, updated_at: a.id === 'gym' ? at : '2026-01-01T00:00:00Z',
    }))
    const kept = await b.news((k) => k === 'config' || k === 'activities')
    expect([kept.config, kept.activities]).toEqual([undefined, undefined])
    server.tables.settings[0].updated_at = server.tables.activities.find((a) => a.id === 'gym')!.updated_at = '2026-12-05T11:00:00Z'
    const news = await b.news(nobody)
    expect(news.config).toMatchObject({ japaRoundsTarget: 20 })
    // The whole list comes, not only the box that changed.
    expect(news.activities).toHaveLength(DEFAULT_ACTIVITIES.length)
    expect(news.activities!.find((a) => a.id === 'gym')!.name).toBe('Strength')
  })

  it('takes away a note deleted elsewhere, but not one that is still in the account', async () => {
    const { server, user, b } = await opened()
    const [one, two] = ['One', 'Two'].map((t) => newEntry(new Date('2026-12-01T09:00:00Z'), t))
    await b.saveEntry(one!)
    await b.saveEntry(two!)
    server.tables.journal_tombstones = [one!, two!].map((e) => ({ user_id: user, id: e.id, deleted_at: '2026-12-05T10:00:00Z' }))
    server.tables.journal_entries = server.tables.journal_entries.filter((r) => r.id !== one!.id)
    expect((await b.news(nobody)).gone).toEqual([one!.id])
  })

  it('clears out what AI apps changed: old pictures when opened, all of it when the record is replaced', async () => {
    const { server, user, b } = await opened()
    const row = (id: string, at: Date, photo: string) => ({ user_id: user, id, what: 'note', now_stamp: null, at: at.toISOString(), photos: [{ id: photo }] })
    server.tables.connector_changes = [
      row('old', new Date(Date.now() - 31 * 86_400_000), 'p-old'), row('new', new Date(), 'p-new'), row('used', new Date(), 'p-used'),
      { user_id: user, id: 'day', what: 'day', now_stamp: 'x', at: new Date().toISOString() },
    ]
    await b.load()
    await vi.waitFor(() => expect(server.tables.connector_changes!.map((r) => r.id)).toEqual(['new', 'used', 'day']))
    expect(server.removed).toEqual([`${user}/p-old`])
    const note = newEntry(new Date('2026-12-01T09:00:00Z'), 'Kept', { photos: [{ id: 'p-used', type: 'image/png' }] })
    await b.replaceAll({ config: DEFAULT_CONFIG, activities: DEFAULT_ACTIVITIES.map((a) => ({ ...a })), days: {}, journal: [note] })
    expect(server.tables.connector_changes).toEqual([])
    expect(server.removed).toEqual([`${user}/p-old`, `${user}/p-new`])
  })
})
