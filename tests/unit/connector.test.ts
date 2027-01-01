import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { Client as OldClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport as OldTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Client as NewClient, StreamableHTTPClientTransport as NewTransport } from '@modelcontextprotocol/client'
import { ANN, BOB, openDb, type Db, type Who } from '../db/pg'
import { URL_, gateway, tokenFor } from '../db/gateway'
import { createHandler, plainSchema } from '../../src/connector/server'
import { TOOLS } from '../../src/connector/tools'
import { todayIn } from '../../src/connector/record'
import { addDays } from '../../src/lib/date'
import { unmarkedDays } from '../../src/lib/entered'
import { blankDay } from '../../src/lib/day'

/**
 * The connector end to end: official clients of the old and the new protocol,
 * the real server, and the real database rules behind it.
 */
const ENDPOINT = `${URL_}/functions/v1/mcp`
const KEY = 'anchor_' + 'k'.repeat(43)
const ann: Who = { sub: ANN }
const app = { sub: ANN, client_id: 'app-1' }
const today = todayIn('Asia/Kolkata')
const ago = (n: number) => addDays(today, -n)

let db: Db
let handle: (req: Request) => Promise<Response>
const calls: string[] = []

const allow = (figures: boolean, log: boolean, journal: boolean, set = false) =>
  db.as(ann, 'update connected_apps set see_figures = $1, can_log = $2, read_journal = $3, can_set = $4', [figures, log, journal, set])

type Said = { text: string; bad: boolean; data: any }

/** One call as the plainest possible client makes it. */
async function call(name: string, args: Record<string, unknown> = {}, auth = tokenFor(app)): Promise<Said> {
  const res = await handle(new Request(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  }))
  const body = (await res.json()) as { result?: { content: Array<{ text: string }>; isError?: boolean }; error?: { message: string } }
  if (!body.result) return { text: body.error?.message ?? '', bad: true, data: {} }
  const text = body.result.content[0]!.text
  const bad = body.result.isError === true
  return { text, bad, data: bad ? {} : JSON.parse(text) }
}

const row = async (date: string) =>
  (await db.as<Record<string, unknown>>(ann, 'select * from days where date = $1', [date]))[0]

beforeAll(async () => {
  db = await openDb()
  await db.as(ann, `insert into connected_apps (kind, name, client_id, see_figures) values ('app', 'Some AI', 'app-1', true)`)
  await db.as(ann, `insert into connected_apps (kind, name, key_hash, see_figures, expires_at)
    values ('key', 'Laptop', $1, true, now() + interval '1 year')`, [createHash('sha256').update(KEY).digest('hex')])
  handle = createHandler({ url: URL_, apikey: 'pk', fetch: gateway(db, calls) })
}, 60_000)

beforeEach(async () => {
  await db.root('delete from days')
  await db.root('delete from journal_entries')
  await db.as(ann, `insert into days (user_id, date, log, japa_rounds, entered, blooped, bloop_note) values
    ($1, $2, '{"read": 1800}', 16, true, false, ''),
    ($1, $3, '{"read": 600}', 8, false, true, 'private words'),
    ($1, $4, '{"read": 1200}', 4, false, false, '')`, [ANN, ago(5), ago(2), today])
  await allow(true, true, false)
})

describe('getting in', () => {
  it('sends a caller with no sign-in to where it can get one', async () => {
    for (const method of ['GET', 'POST']) {
      const res = await handle(new Request(ENDPOINT, { method, body: method === 'POST' ? '{}' : undefined }))
      expect(res.status).toBe(401)
      expect(res.headers.get('www-authenticate')).toContain(`resource_metadata="${ENDPOINT}/.well-known/oauth-protected-resource"`)
    }
    const meta = await (await handle(new Request(`${ENDPOINT}/.well-known/oauth-protected-resource`))).json()
    expect(meta).toMatchObject({ resource: ENDPOINT, authorization_servers: [`${URL_}/auth/v1`] })
    expect(meta.scopes_supported).toContain('offline_access')
  })

  it('takes neither Anchor’s own sign-in, nor a stranger’s, nor a made-up key', async () => {
    for (const bad of [tokenFor(ann!), tokenFor({ sub: BOB, client_id: 'app-1' }), tokenFor({ sub: ANN, client_id: 'x' }), 'anchor_' + 'z'.repeat(43), 'nonsense']) {
      const res = await handle(new Request(ENDPOINT, { method: 'POST', headers: { Authorization: `Bearer ${bad}` }, body: '{}' }))
      expect(res.status, bad).toBe(401)
    }
  })

  it('takes a personal key in either of the usual headers', async () => {
    for (const headers of [{ Authorization: `Bearer ${KEY}` }, { 'X-API-Key': KEY }] as Array<Record<string, string>>) {
      const res = await handle(new Request(ENDPOINT, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }))
      expect(res.status).toBe(200)
      expect((await res.json()).result.tools.length).toBeGreaterThan(5)
    }
  })

  it('says it is unavailable, not signed out, when the database is down', async () => {
    const down = createHandler({ url: URL_, apikey: 'pk', fetch: (async () => new Response('', { status: 502 })) as typeof fetch })
    expect((await down(new Request(ENDPOINT, { method: 'POST', headers: { Authorization: `Bearer ${KEY}` }, body: '{}' }))).status).toBe(503)
  })
})

describe('with the official clients', () => {
  const opts = () => ({ fetch: ((u: string | URL, i?: RequestInit) => handle(new Request(u, i))) as typeof fetch, requestInit: { headers: { Authorization: `Bearer ${tokenFor(app)}` } } })

  it('serves the older protocol', async () => {
    const c = new OldClient({ name: 't', version: '1' })
    await c.connect(new OldTransport(new URL(ENDPOINT), opts()))
    expect(c.getServerVersion()?.name).toBe('anchor')
    expect(c.getInstructions()).toContain('Past days are locked')
    expect((await c.listTools()).tools.map((t) => t.name)).toContain('log_time')
    const res = await c.callTool({ name: 'get_day', arguments: {} })
    expect(JSON.parse((res.content as Array<{ text: string }>)[0]!.text)).toMatchObject({ date: today, japa_rounds: 4 })
    await c.close()
  })

  it('serves the 2026 protocol', async () => {
    const c = new NewClient({ name: 't', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } })
    await c.connect(new NewTransport(new URL(ENDPOINT), opts()))
    expect((await c.listTools()).tools.map((t) => t.name)).toContain('log_time')
    const res = await c.callTool({ name: 'get_day', arguments: { date: 'today' } })
    expect(JSON.parse((res.content as Array<{ text: string }>)[0]!.text)).toMatchObject({ date: today })
    await c.close()
  })
})

describe('what is offered', () => {
  const names = async () => {
    const res = await handle(new Request(ENDPOINT, {
      method: 'POST', headers: { Authorization: `Bearer ${tokenFor(app)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }))
    return ((await res.json()).result.tools as Array<{ name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }>)
  }

  it('is only what was allowed', async () => {
    await allow(true, false, false)
    const read = await names()
    expect(read.every((t) => t.annotations.readOnlyHint)).toBe(true)
    expect(read.map((t) => t.name)).not.toContain('search_journal')
    await allow(true, true, false)
    expect((await names()).map((t) => t.name).filter((n) => /journal_note|change_|box/.test(n))).toEqual(['list_boxes', 'add_journal_note'])
    await allow(true, true, true, true)
    expect(await names()).toHaveLength(TOOLS.length)
    await allow(false, false, true)
    expect((await names()).map((t) => t.name).sort()).toEqual(['fetch', 'get_journal_note', 'search', 'search_journal'])
  })

  it('deletes nothing, and says which tools write and which replace', async () => {
    expect(TOOLS.filter((t) => /delete|remove|erase/.test(t.name)).map((t) => t.name)).toEqual([])
    expect(TOOLS.filter((t) => t.writes).map((t) => t.name).sort()).toEqual(['add_journal_note', 'change_box', 'change_journal_note', 'change_settings',
      'lock_today', 'log_time', 'mark_day_entered', 'record_day', 'restore_original_boxes', 'set_parallel_time', 'undo_change'])
    await allow(true, true, true, true)
    expect((await names()).filter((t) => t.annotations.destructiveHint).map((t) => t.name).sort()).toEqual(['change_journal_note', 'restore_original_boxes'])
  })

  it('keeps to names and inputs every model can read', () => {
    for (const t of TOOLS) {
      expect(t.name).toMatch(/^[a-z][a-z_]{2,40}$/)
      expect(t.description.length, t.name).toBeLessThan(600)
      const s = JSON.stringify(plainSchema(t.input))
      expect(s, t.name).not.toMatch(/anyOf|oneOf|allOf|\$ref|\$schema|additionalProperties|"type":\[/)
      for (const [k, p] of Object.entries(plainSchema(t.input).properties as Record<string, { description?: string }>)) {
        expect(p.description, `${t.name}.${k}`).toBeTruthy()
      }
    }
  })
})

describe('reading', () => {
  it('gives a day as the app shows it, without the words about a bloop', async () => {
    const { data, text } = await call('get_day', { date: ago(2) })
    expect(data).toMatchObject({ date: ago(2), bloop: true, japa_rounds: 8, japa_rounds_target: 16, locked: true, marked_as_entered: false })
    expect(data.boxes.find((b: { box: string }) => b.box === 'Reading')).toMatchObject({ given_minutes: 10 })
    expect(text).not.toContain('private words')
  })

  it('sums up, says what is behind and lists the boxes', async () => {
    const s = await call('get_summary', { days: 7 })
    expect(s.data).toMatchObject({ days_counted: 7, days_recorded: 2 })
    expect((await call('get_summary', { from: ago(5), to: ago(2) })).data.days_counted).toBe(4)
    const c = await call('get_catch_up')
    // Boxes never used are left out, as in Catch up.
    expect(c.data.boxes.map((b: { box: string }) => b.box)).toEqual(expect.arrayContaining(['Japa', 'Reading']))
    expect(c.data.bloops.status).toBeTruthy()
    expect((await call('list_boxes')).data.boxes.length).toBeGreaterThan(5)
  })

  it('finds the unmarked days, days with nothing in them included', async () => {
    const { data } = await call('get_unmarked_days')
    expect(data.days.map((d: { date: string }) => d.date)).toEqual([ago(4), ago(3), ago(2), ago(1)])
    expect(data.days.map((d: { anything_recorded: boolean }) => d.anything_recorded)).toEqual([false, false, true, false])
  })

  it('counts unmarked days as the reminder in the database does', async () => {
    const sets = [[5, 3, 1], [1], [], [9, 8, 7, 6, 5, 4, 3, 2, 1], [30, 2], [0]]
    for (const marked of sets) {
      await db.root('delete from days')
      const held: Parameters<typeof unmarkedDays>[0] = {}
      for (const n of marked) {
        await db.root('insert into days (user_id, date, entered) values ($1, $2, true)', [ANN, ago(n)])
        held[ago(n)] = { ...blankDay(ago(n)), entered: true }
      }
      const theirs = await db.root<{ d: string }>('select u::text d from private.unmarked_days($1, $2) u order by 1', [ANN, today])
      expect(theirs.map((r) => r.d), String(marked)).toEqual(unmarkedDays(held, today))
    }
  })

  it('keeps the journal shut until it is opened', async () => {
    await db.as(ann, `insert into journal_entries (id, user_id, at, date, title, body, tags) values (gen_random_uuid(), $1, now(), $2, 'Morning', 'On sevā', '{}')`, [ANN, today])
    expect((await call('search_journal', { query: 'seva' })).bad).toBe(true)
    expect((await call('search', { query: 'seva' })).text).not.toContain('Morning')
    await allow(true, true, true)
    const found = await call('search_journal', { query: 'seva' })
    expect(found.data.notes[0].title).toBe('Morning')
    expect((await call('get_journal_note', { id: found.data.notes[0].id })).data.text).toBe('On sevā')
    expect((await call('get_day', { date: ago(2) })).data.bloop_note).toBe('private words')
  })

  it('answers search and fetch in the shape research modes expect', async () => {
    await allow(true, false, true)
    const { data } = await call('search', { query: `how was ${ago(2)}` })
    expect(data.results[0]).toMatchObject({ id: `day:${ago(2)}`, url: expect.stringMatching(/^https:/) })
    const doc = await call('fetch', { id: data.results[0].id })
    expect(Object.keys(doc.data)).toEqual(expect.arrayContaining(['id', 'title', 'text', 'url']))
  })
})

describe('writing', () => {
  it('adds to a box, or sets it, and leaves the rest of the day alone', async () => {
    expect((await call('log_time', { box: 'reading', minutes: 15 })).data).toMatchObject({ box: 'Reading', was_minutes: 20, now_minutes: 35 })
    expect((await call('log_time', { box: 'read', minutes: 10, set_total: true })).data.now_minutes).toBe(10)
    expect(await row(today)).toMatchObject({ japa_rounds: 4, entered: false, log: { read: 600 } })
  })

  it('starts a day that had nothing', async () => {
    await db.root('delete from days where date = $1', [today])
    // The box answers to its old name too, whatever it is called now.
    expect((await call('log_time', { box: 'gym', minutes: 45 })).bad).toBe(false)
    expect((await row(today))!.log).toEqual({ gym: 2700 })
  })

  it('names the boxes when it does not know one, and refuses more than a box holds', async () => {
    const miss = await call('log_time', { box: 'Chess', minutes: 5 })
    expect(miss).toMatchObject({ bad: true })
    expect(miss.text).toContain('Reading')
    expect((await call('log_time', { box: 'Reading', minutes: 890 })).bad).toBe(true)
    expect((await row(today))!.log).toEqual({ read: 1200 })
  })

  it('leaves a past day locked until the person asks', async () => {
    const no = await call('log_time', { box: 'Reading', minutes: 5, date: ago(2) })
    expect(no.bad).toBe(true)
    expect(no.text).toContain('locked')
    expect((await row(ago(2)))!.log).toEqual({ read: 600 })
    await call('log_time', { box: 'Reading', minutes: 5, date: ago(2), change_locked_day: true })
    expect(await row(ago(2))).toMatchObject({ log: { read: 900 }, bloop_note: 'private words', blooped: true })
  })

  it('will not record a day that has not come', async () => {
    expect((await call('log_time', { box: 'Reading', minutes: 5, date: addDays(today, 1) })).bad).toBe(true)
    expect((await call('add_journal_note', { text: 'x', date: addDays(today, 1) })).bad).toBe(true)
  })

  it('records rounds, times and the morning program', async () => {
    const { data } = await call('record_day', { japa_rounds: 16, wake_time: '03:45', mangala_arati: true })
    expect(data.day).toMatchObject({ japa_rounds: 16, wake_time: '03:45' })
    const r = await row(today)
    expect(r).toMatchObject({ japa_rounds: 16, wake_at: expect.stringContaining('03:45'), morning_program: { mangala: true } })
    // Attending fills the Ārati box, as ticking it in the app does.
    expect((r!.log as Record<string, number>).arati).toBeGreaterThan(0)
    expect((await call('record_day', { wake_time: 'dawn' })).text).toContain('24-hour')
    expect((await call('record_day', {})).bad).toBe(true)
  })

  it('marks a past day as entered without unlocking it', async () => {
    const { data } = await call('mark_day_entered', { date: ago(2) })
    expect(data.past_days_still_unmarked).toEqual([ago(4), ago(3), ago(1)])
    expect(await row(ago(2))).toMatchObject({ entered: true, locked: false, blooped: true })
  })

  it('adds a note with its tags where the app reads them', async () => {
    const { data } = await call('add_journal_note', { text: 'A quiet day.', tags: ['Seva', '#good day'], mood: 4 })
    const [n] = await db.as<Record<string, unknown>>(ann, 'select * from journal_entries where id = $1', [data.id])
    expect(data.undo_id).not.toBe(data.id)
    expect(n).toMatchObject({ body: 'A quiet day.\n#seva #good-day', tags: ['seva', 'good-day'], mood: 4 })
  })

  it('takes what small models send, and nothing it does not know', async () => {
    expect((await call('log_time', { box: 'Reading', minutes: '10', set_total: 'true', date: null })).data.now_minutes).toBe(10)
    const odd = await call('record_day', { japa_rounds: 16, rounds: 16 })
    expect(odd).toMatchObject({ bad: true })
    expect(odd.text).toContain('"rounds"')
    expect((await row(today))!.japa_rounds).toBe(4)
    expect((await call('log_time', { box: 'Reading' })).text).toContain('minutes')
  })

  it('is refused by the database when logging was switched off mid-chat', async () => {
    // The tool list was read before; the switch was turned after.
    const real = gateway(db)
    const late = createHandler({ url: URL_, apikey: 'pk', fetch: (async (u: string, i: RequestInit) => {
      const res = await real(u, i)
      if (u.endsWith('connector_open')) await allow(true, false, false)
      return res
    }) as typeof fetch })
    const keep = handle
    handle = late
    const said = await call('log_time', { box: 'Reading', minutes: 5 })
    handle = keep
    expect(said.text).toContain('Settings')
    expect((await row(today))!.log).toEqual({ read: 1200 })
  })

  it('tries again when the day changed under it, and keeps both changes', async () => {
    const real = gateway(db)
    let once = true
    const keep = handle
    handle = createHandler({ url: URL_, apikey: 'pk', fetch: (async (u: string, i: RequestInit) => {
      if (u.endsWith('connector_save_day') && once) {
        once = false
        await db.as(ann, `update days set japa_rounds = 12, client_at = now() where date = $1`, [today])
      }
      return real(u, i)
    }) as typeof fetch })
    const said = await call('log_time', { box: 'Reading', minutes: 5 })
    handle = keep
    expect(said.data.now_minutes).toBe(25)
    expect(await row(today)).toMatchObject({ japa_rounds: 12, log: { read: 1500 } })
  })
})

describe('everything that can be changed by hand', () => {
  const noteRow = async (id: string) => (await db.as<Record<string, unknown>>(ann, 'select * from journal_entries where id = $1', [id]))[0]
  const undo = (id: string) => call('undo_change', { undo_id: id })
  beforeEach(async () => {
    await db.root('delete from connector_changes')
    await db.root('delete from activities')
    await db.root('delete from settings')
    await db.root('delete from reminders')
    await allow(true, true, true, true)
  })

  it('sets the kind of day, and clears what was entered by mistake', async () => {
    const { data } = await call('record_day', { ekadasi: true, work_day: false, bloop: true, bloop_note: 'late night' })
    expect(data.day).toMatchObject({ ekadasi: true, work_day: false, bloop: true, bloop_note: 'late night', japa_rounds_target: 25 })
    await call('record_day', { clear: ['japa_rounds', 'work_day'], bloop: false })
    expect(await row(today)).toMatchObject({ day_type: 'ek', is_off: null, japa_rounds: null, blooped: false, bloop_note: '', log: { japa: 0, read: 1200 } })
    expect((await call('record_day', { clear: ['wake_time'], wake_time: '04:00' })).bad).toBe(true)
  })

  it('takes the words with a bloop it was never shown, today', async () => {
    await db.as(ann, `update days set blooped = true, bloop_note = 'private words' where date = $1`, [today])
    await allow(true, true, false)
    expect((await call('record_day', { bloop_note: 'x' })).text).toContain('journal')
    const { data } = await call('record_day', { bloop: false })
    expect(await row(today)).toMatchObject({ blooped: false, bloop_note: '' })
    await undo(data.undo_id)
    expect(await row(today)).toMatchObject({ blooped: true, bloop_note: 'private words' })
  })

  it('corrects a past day when asked, down to zero, but does not empty it', async () => {
    const past = { date: ago(2), change_locked_day: true }
    expect((await call('log_time', { ...past, box: 'Fitness and yoga', minutes: 60 })).bad).toBe(false)
    expect((await call('log_time', { ...past, box: 'Fitness and yoga', minutes: 0, set_total: true })).data).toMatchObject({ was_minutes: 60, now_minutes: 0 })
    expect((await call('log_time', { ...past, box: 'Hearing', minutes: 0, set_total: true })).bad).toBe(false)
    expect((await call('log_time', { ...past, box: 'Hearing', minutes: 20 })).data).toMatchObject({ was_minutes: 0, now_minutes: 20 })
    for (const args of [{ japa_rounds: 0 }, { bloop: false }, { wake_time: '04:00' }, { clear: ['wake_time'] }]) expect((await call('record_day', { ...past, ...args })).bad).toBe(false)
    expect((await call('log_time', { ...past, box: 'Reading', minutes: 0, set_total: true })).bad).toBe(false)
    const last = await call('log_time', { ...past, box: 'Hearing', minutes: 0, set_total: true })
    expect(last.text).toContain('leave nothing recorded')
    expect((await row(ago(2)))!.log).toMatchObject({ hear: 1200 })
    // Nor by undoing the only thing in it.
    const only = (await call('log_time', { date: ago(9), change_locked_day: true, box: 'Fitness and yoga', minutes: 30 })).data.undo_id
    expect((await undo(only)).text).toContain('would delete something')
    expect((await row(ago(9)))!.log).toMatchObject({ gym: 1800 })
  })

  it('marks time as parallel, all of it, part of it or none', async () => {
    await call('log_time', { box: 'Fitness and yoga', minutes: 60 })
    // The day's four rounds are half an hour of it.
    expect((await call('set_parallel_time', { box: 'Reading' })).data).toMatchObject({ in_parallel: 'all of it', time_given_that_day: '1h 30m' })
    expect((await row(today))!.parallel).toEqual({ read: 'all' })
    expect((await call('set_parallel_time', { box: 'Reading', minutes: 5 })).data.time_given_that_day).toBe('1h 45m')
    // Part of it, then every minute it holds: that is all of it, and stays so as the box grows.
    for (const minutes of [45, 90]) {
      await call('set_parallel_time', { box: 'Reading', minutes: 5 })
      expect((await row(today))!.parallel).toEqual({ read: 300 })
      expect((await call('set_parallel_time', { box: 'Reading', minutes })).data.in_parallel).toBe('all of it')
      expect((await row(today))!.parallel).toEqual({ read: 'all' })
    }
    await call('set_parallel_time', { box: 'Reading', minutes: 0 })
    expect((await row(today))!.parallel).toEqual({})
    expect((await call('set_parallel_time', { box: 'Hearing' })).bad).toBe(true)
  })

  it('locks today, which then holds until it is unlocked', async () => {
    await call('lock_today')
    expect((await call('log_time', { box: 'Reading', minutes: 5 })).text).toContain('locked')
    await call('lock_today', { locked: false })
    expect((await call('log_time', { box: 'Reading', minutes: 5 })).bad).toBe(false)
  })

  it('adds to a note, retags it, pins it and rewrites it, keeping its tags true to its words', async () => {
    const { id } = (await call('add_journal_note', { text: 'A quiet day.', tags: ['seva'] })).data
    await call('change_journal_note', { id, add_text: 'And a walk.', add_tags: ['good day'], remove_tags: ['#seva'], pinned: true, mood: 5 })
    const n = await noteRow(id)
    expect(n).toMatchObject({ tags: ['good-day'], pinned: true, mood: 5 })
    expect(n!.body).toMatch(/^A quiet day\.\n\nAnd a walk\.\n+#good-day$/)
    await call('change_journal_note', { id, text: 'Only this.', title: 'Short', mood: 0 })
    expect(await noteRow(id)).toMatchObject({ body: 'Only this.', title: 'Short', tags: [], mood: null, pinned: true })
    expect((await call('change_journal_note', { id })).bad).toBe(true)
    expect((await call('change_journal_note', { id, text: 'a', add_text: 'b' })).bad).toBe(true)
  })

  it('cannot delete a note: not by a tool, by emptying it, or by undoing', async () => {
    const added = (await call('add_journal_note', { text: '#seva' })).data
    expect((await call('delete_journal_note', { id: added.id })).bad).toBe(true)
    expect((await call('change_journal_note', { id: added.id, remove_tags: ['seva'] })).text).toContain('no words')
    expect((await call('change_journal_note', { id: added.id, text: '  ' })).bad).toBe(true)
    expect((await undo(added.undo_id)).text).toContain('would delete something')
    expect(await noteRow(added.id)).toMatchObject({ body: '#seva' })
    const [latest] = (await call('list_recent_changes')).data.changes
    expect(latest).toMatchObject({ undo_id: added.undo_id, what: 'Added a journal note', through: 'Some AI' })
  })

  it('changes, moves and switches off a box, and restores the originals', async () => {
    const { data } = await call('change_box', { box: 'gym', name: 'Strength', minimum_minutes_work_day: 60, place: 1, category: 'Projects' })
    expect(data).toMatchObject({ was: { box: 'Fitness and yoga', place: 13 }, now: { box: 'Strength', minimum_minutes_work_day: 60, place: 1, category: 'Projects' } })
    let list = (await call('list_boxes')).data
    expect(list.boxes.slice(0, 2).map((b: { box: string }) => b.box)).toEqual(['Strength', 'Japa'])
    await call('change_box', { box: 'Podcasts', switched_on: false })
    list = (await call('list_boxes')).data
    expect(list.switched_off).toHaveLength(1)
    expect((await call('log_time', { box: 'Podcasts', minutes: 5 })).bad).toBe(true)
    await call('change_box', { box: 'Podcasts', switched_on: true })
    expect((await call('list_boxes')).data.switched_off).toEqual([])
    expect((await call('change_box', { box: 'Japa', minimum_minutes_work_day: 5 })).text).toContain('change_settings')
    const back = await call('restore_original_boxes')
    expect((await call('list_boxes')).data.boxes[0].box).toBe('Japa')
    await undo(back.data.undo_id)
    expect((await call('list_boxes')).data.boxes[0].box).toBe('Strength')
  })

  it('changes settings, and says so when nothing was given', async () => {
    const { data } = await call('change_settings', { japa_rounds_target: 20, non_work_weekdays: ['Sunday', 'Saturday'], theme: 'match_device', immersion_measured_against: 'waking_hours' })
    expect(data.settings).toMatchObject({ japa_rounds_target: 20, non_work_weekdays: ['Sunday', 'Saturday'], immersion_measured_against: 'waking_hours' })
    expect((await call('get_day')).data.japa_rounds_target).toBe(20)
    expect((await call('change_settings', { non_work_weekdays: [] })).data.settings.non_work_weekdays).toEqual([])
    expect((await call('change_settings')).bad).toBe(true)
    expect((await call('change_settings', { reminder_hour: 7 })).text).toContain('not been set up')
    await db.as(ann, `insert into reminders (hour, timezone, vapid_public, vapid_private) values (9, 'Asia/Kolkata', $1, $2)`, ['p'.repeat(87), 's'.repeat(43)])
    expect((await call('change_settings', { reminder_hour: 7, reminder_on: false })).data.settings.reminder).toEqual({ on: false, hour: 7, devices: 0 })
    expect((await call('get_settings')).data.reminder).toMatchObject({ hour: 7 })
  })

  it('will not undo what has been changed again since', async () => {
    const a = (await call('log_time', { box: 'Reading', minutes: 5 })).data.undo_id
    const b = (await call('log_time', { box: 'Reading', minutes: 5 })).data.undo_id
    expect((await undo(a)).text).toContain('changed again since')
    await undo(b)
    await undo(a)
    expect((await row(today))!.log).toEqual({ read: 1200 })
  })
})

describe('insights', () => {
  it('answers on every topic, with a record and without one', async () => {
    const topics = ['what_changed', 'typical_day', 'habits', 'weekdays', 'sadhana', 'bloops', 'gym', 'seals']
    for (const topic of topics) expect((await call('get_insights', { topic })).bad, topic).toBe(false)
    expect((await call('get_insights', { topic: 'bloops', days: 7 })).data).toMatchObject({ days_with: 1, days_without: 1, dates: [ago(2)] })
    expect((await call('get_insights', { topic: 'typical_day', days: 7 })).data.recorded_days).toBe(2)
    await db.root('delete from days')
    for (const topic of topics) expect((await call('get_insights', { topic })).bad, topic).toBe(false)
    expect((await call('get_insights', { topic: 'luck' })).bad).toBe(true)
  })

  it('lists figures over time, by day or summed', async () => {
    const day = (await call('get_trend', { days: 7, boxes: ['reading'] })).data
    expect(day.every).toBe('day')
    expect(day.table).toHaveLength(1 + 8)
    expect(day.table[0]).toMatch(/^date \| score .*Reading minutes$/)
    expect(day.table.find((l: string) => l.startsWith(ago(2)))).toMatch(/\| 8 \| - \| - \| \d+ \| 1 \| 10$/)
    const month = (await call('get_trend', { days: 200, every: 'month', boxes: ['all'] })).data
    expect(month.table.length).toBeLessThan(10)
    expect((await call('get_trend', { days: 200, every: 'day' })).bad).toBe(true)
  })
})
