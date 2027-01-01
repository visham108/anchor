// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { ANN, BOB, openDb, type Db, type Who } from '../db/pg'

/**
 * What an AI app can and cannot reach, asked of a real Postgres with the real
 * migrations. An app signs in as the person who connected it, so every "no"
 * here is one that the ordinary "own rows" policies would not have given.
 */
let db: Db
const ann: Who = { sub: ANN }
const app: Who = { sub: ANN, client_id: 'app-1' }
const KEY = 'anchor_' + 'k'.repeat(43)
const hash = (k: string) => createHash('sha256').update(k).digest('hex')
const code = (p: Promise<unknown>) => p.then(() => 'no refusal', (e: { code?: string }) => e.code)
const allow = (fields: string) => db.as(ann, `update connected_apps set ${fields} where client_id = 'app-1'`)

beforeAll(async () => {
  db = await openDb()
  await db.as(ann, `insert into days (user_id, date, log, blooped, bloop_note, entered) values
    ($1, '2026-12-20', '{"read": 1800}', false, '', true), ($1, '2026-12-22', '{}', true, 'private words', true)`, [ANN])
  await db.as(ann, `insert into journal_entries (id, user_id, at, date, title, body, tags) values
    (gen_random_uuid(), $1, now(), '2026-12-20', 'Morning', 'On sevā and patience', '{japa}'),
    (gen_random_uuid(), $1, now(), '2026-12-21', 'Evening', 'Something else', '{}')`, [ANN])
  await db.as({ sub: BOB }, `insert into days (user_id, date, log) values ($1, '2026-12-20', '{"read": 60}')`, [BOB])
  await db.as(ann, `insert into connected_apps (kind, name, client_id, see_figures) values ('app', 'Some AI', 'app-1', true)`)
}, 60_000)

describe('a connected app and the tables', () => {
  const TABLES = ['profiles', 'settings', 'activities', 'days', 'journal_entries', 'journal_tombstones', 'connected_apps', 'reminders', 'push_devices', 'connector_changes']

  it('reads nothing from any of them, though its owner can', async () => {
    for (const t of TABLES) {
      const cols = t === 'connected_apps' ? 'id' : t === 'reminders' ? 'hour' : '*'
      expect(await db.as(app, `select ${cols} from ${t}`), t).toEqual([])
    }
    expect(await db.as(ann, 'select * from days')).toHaveLength(2)
  })

  it('covers every table in the public schema', async () => {
    const all = await db.root<{ tablename: string }>(`select tablename from pg_tables where schemaname = 'public'`)
    expect(all.map((r) => r.tablename).sort()).toEqual([...TABLES].sort())
  })

  it('writes, deletes and replaces nothing', async () => {
    expect(await code(db.as(app, `insert into days (user_id, date) values ($1, '2026-12-25')`, [ANN]))).toBe('42501')
    expect(await db.as(app, `update days set entered = false returning date`)).toEqual([])
    expect(await db.as(app, `delete from days returning date`)).toEqual([])
    expect(await code(db.as(app, `select replace_snapshot('{}')`))).toBe('42501')
    expect(await db.as(ann, 'select * from days')).toHaveLength(2)
  })

  it('cannot reach pictures', async () => {
    await db.as(ann, `insert into storage.objects (bucket_id, name) values ('journal-photos', $1)`, [`${ANN}/pic`])
    expect(await db.as(ann, 'select * from storage.objects')).toHaveLength(1)
    expect(await db.as(app, 'select * from storage.objects')).toEqual([])
  })

  it('cannot widen what it was allowed, or connect another', async () => {
    expect(await db.as(app, `update connected_apps set read_journal = true returning id`)).toEqual([])
    expect(await code(db.as(app, `insert into connected_apps (kind, name, client_id) values ('app', 'x', 'app-2')`))).toBe('42501')
    expect(await code(db.as(app, 'select reminder_test()'))).toBe('42501')
  })
})

describe('what an app may do', () => {
  it('is refused when it was never connected, or is not an app', async () => {
    expect(await code(db.as({ sub: ANN, client_id: 'stranger' }, 'select connector_open()'))).toBe('PT401')
    expect(await code(db.as({ sub: BOB, client_id: 'app-1' }, 'select connector_open()'))).toBe('PT401')
    expect(await code(db.as(ann, 'select connector_record()'))).toBe('PT401')
    expect(await code(db.as(null, 'select connector_record()'))).toBe('PT401')
  })

  it('sees its owner’s figures and no one else’s, without the words about a bloop', async () => {
    const [{ r }] = await db.as<{ r: { days: Array<Record<string, unknown>> } }>(app, 'select connector_record() r')
    expect(r.days.map((d) => d.date)).toEqual(['2026-12-20', '2026-12-22'])
    expect(r.days[1]).toMatchObject({ blooped: true, bloop_note: '' })
    expect(r.days[0]).not.toHaveProperty('user_id')
  })

  it('writes and reads notes only when allowed', async () => {
    expect(await code(db.as(app, `select connector_save_day('2026-12-24', '{"entered": true}')`))).toBe('PT403')
    expect(await code(db.as(app, 'select connector_notes()'))).toBe('PT403')
    expect(await code(db.as(app, `select connector_add_note(gen_random_uuid(), '2026-12-24', '', 'x')`))).toBe('PT403')
  })

  it('changes only the fields it names, and only on the day it last read', async () => {
    await allow('can_log = true')
    const seen = async () => (await db.as<{ s: string }>(ann, `select updated_at::text s from days where date = '2026-12-22'`))[0]!.s
    const first = await seen()
    await db.as(app, `select connector_save_day('2026-12-22', '{"japa_rounds": 16}', $1)`, [first])
    expect((await db.as(ann, `select japa_rounds, blooped, bloop_note, entered from days where date = '2026-12-22'`))[0])
      .toEqual({ japa_rounds: 16, blooped: true, bloop_note: 'private words', entered: true })
    // Someone else has changed it since: nothing is written.
    expect(await code(db.as(app, `select connector_save_day('2026-12-22', '{"japa_rounds": 4}', $1)`, [first]))).toBe('PT409')
    expect(await code(db.as(app, `select connector_save_day('2026-12-22', '{"japa_rounds": 4}')`))).toBe('PT409')
    expect(await code(db.as(app, `select connector_save_day('2026-12-22', '{"user_id": "${BOB}"}', $1)`, [await seen()]))).toBe('PT400')
    // The database's own limits still hold.
    expect(await code(db.as(app, `select connector_save_day('2026-12-22', '{"japa_rounds": 900}', $1)`, [await seen()]))).toBe('23514')
  })

  it('still lands when the last edit came from a clock running fast', async () => {
    await db.as(ann, `insert into days (user_id, date, client_at) values ($1, '2026-12-23', now() + interval '2 hours')`, [ANN])
    const [{ s }] = await db.as<{ s: string }>(ann, `select updated_at::text s from days where date = '2026-12-23'`)
    await db.as(app, `select connector_save_day('2026-12-23', '{"japa_rounds": 8}', $1)`, [s])
    expect(await db.as(ann, `select japa_rounds from days where date = '2026-12-23'`)).toEqual([{ japa_rounds: 8 }])
  })

  it('searches notes as the app does: accents aside, every word', async () => {
    await allow('read_journal = true')
    const find = async (q: string) =>
      (await db.as<{ n: Array<{ title: string }> }>(app, 'select connector_notes($1) n', [q]))[0]!.n.map((x) => x.title)
    expect(await find('Seva patience')).toEqual(['Morning'])
    expect(await find('seva missing')).toEqual([])
    expect(await find('100%_')).toEqual([])
    expect(await find('')).toHaveLength(2)
  })

  it('changes boxes and settings only when allowed, and only to what Anchor can read', async () => {
    const set = (c: unknown) => db.as(app, 'select connector_save_settings($1)', [JSON.stringify(c)])
    const boxes = (b: unknown) => db.as(app, 'select connector_save_boxes($1)', [JSON.stringify([b])])
    const gym = { id: 'gym', name: 'Fitness and yoga', description: '', category: 'b', min_work: 45, min_off: 45, position: 13, enabled: true }
    expect(await code(set({ theme: 'dark' }))).toBe('PT403')
    expect(await code(boxes(gym))).toBe('PT403')
    expect(await code(db.as(app, 'select connector_reminder(true, 7::smallint)'))).toBe('PT403')
    await allow('can_set = true')
    for (const bad of [{ theme: 'pink' }, { japaRoundsTarget: 0 }, { japaRoundsTarget: '16' }, { japaRoundsTarget: 16.5 }, { offDays: [7] }, { offDays: 'x' },
      { autoEkadasi: 1 }, { minutesPerRound: null }, { calendarPlace: 'x' }, { knownBoxes: [] }]) expect(await code(set(bad)), JSON.stringify(bad)).toBe('PT400')
    await set({ theme: 'dark', offDays: [0, 6], minutesPerRound: 7.25 })
    expect((await db.as<{ config: unknown }>(ann, 'select config from settings'))[0]!.config).toMatchObject({ theme: 'dark', offDays: [0, 6], minutesPerRound: 7.25 })
    for (const bad of [{ name: '' }, { category: 'z' }, { min_work: 901 }, { description: 'x'.repeat(1001) }, { id: 'x'.repeat(41) }])
      expect(['PT400', '23514'], JSON.stringify(bad)).toContain(await code(boxes({ ...gym, ...bad })))
    await boxes({ ...gym, name: 'Strength' })
    expect(await db.as(ann, `select name from activities where id = 'gym'`)).toEqual([{ name: 'Strength' }])
  })

  it('changes a note only with the journal open to it, and writes about a bloop only then', async () => {
    const [{ id, s }] = await db.as<{ id: string; s: string }>(ann, `select id, changed_at::text s from journal_entries where title = 'Evening'`)
    await allow('read_journal = false')
    expect(await code(db.as(app, `select connector_save_note($1, '{"title": "x"}', $2)`, [id, s]))).toBe('PT403')
    expect(await code(db.as(app, `select connector_save_day('2026-12-26', '{"bloop_note": "x"}')`))).toBe('PT403')
    await allow('read_journal = true, can_log = false')
    expect(await code(db.as(app, `select connector_save_note($1, '{"title": "x"}', $2)`, [id, s]))).toBe('PT403')
    await allow('can_log = true')
    for (const body of ['', '  \n '])
      expect(await code(db.as(app, 'select connector_save_note($1, $2, $3)', [id, JSON.stringify({ body }), s]))).toBe('PT422')
    expect(await code(db.as(app, `select connector_save_note($1, '{"photos": []}', $2)`, [id, s]))).toBe('PT400')
    expect(await code(db.as(app, `select connector_save_note(gen_random_uuid(), '{"title": "x"}', $1)`, [s]))).toBe('PT404')
    await db.as(app, `select connector_save_note($1, '{"title": "Late evening"}', $2)`, [id, s])
    expect(await code(db.as(app, `select connector_save_note($1, '{"title": "x"}', $2)`, [id, s]))).toBe('PT409')
  })

  it('stops the moment it is disconnected', async () => {
    await db.as(ann, `delete from connected_apps where client_id = 'app-1'`)
    expect(await code(db.as(app, 'select connector_record()'))).toBe('PT401')
  })
})

describe('putting back what an app changed', () => {
  const run = async (sql: string, params: unknown[] = []) => (await db.as<{ out: string }>(app, `select ${sql} as out`, params))[0]!.out
  const undo = (id: string, who: Who = app) => db.as(who, `select ${who === app ? 'connector_undo' : 'undo_app_change'}($1)`, [id])
  const stamp = async (sql: string, p: unknown[] = []) => (await db.as<{ s: string }>(ann, sql, p))[0]!.s
  const note = async (id: string) => (await db.as<Record<string, unknown>>(ann, 'select title, body, pinned, photos from journal_entries where id = $1', [id]))[0]
  let id = ''

  beforeEach(async () => {
    await db.root('delete from connector_changes')
    await db.root('delete from journal_entries')
    await db.root('delete from connected_apps')
    await db.as(ann, `insert into connected_apps (kind, name, client_id, see_figures, can_log, read_journal, can_set) values ('app', 'Some AI', 'app-1', true, true, true, true)`)
    ;[{ id }] = await db.as<{ id: string }>(ann, `insert into journal_entries (id, user_id, at, date, title, body, photos)
      values (gen_random_uuid(), $1, now(), '2026-12-20', 'Morning', 'Words', '[{"id": "pic"}]') returning id`, [ANN]) as [{ id: string }]
  })

  it('undoes a day, to what it was; to nothing only when you ask it yourself', async () => {
    await db.root(`delete from days where date in ('2026-12-10', '2026-12-11')`)
    await db.as(ann, `insert into days (user_id, date, japa_rounds, bloop_note) values ($1, '2026-12-10', 9, 'mine')`, [ANN])
    const seen = await stamp(`select updated_at::text s from days where date = '2026-12-10'`)
    const u = await run(`connector_save_day('2026-12-10', '{"japa_rounds": 12, "bloop_note": "other", "locked": true}', $1)`, [seen])
    await undo(u)
    expect(await db.as(ann, `select japa_rounds, locked, bloop_note from days where date = '2026-12-10'`)).toEqual([{ japa_rounds: 9, locked: false, bloop_note: 'mine' }])
    const v = await run(`connector_save_day('2026-12-11', '{"wake_at": "04:00", "entered": true}')`)
    expect(await code(undo(v))).toBe('PT422')
    await undo(v, ann)
    expect(await db.as(ann, `select wake_at, entered from days where date = '2026-12-11'`)).toEqual([{ wake_at: null, entered: false }])
  })

  it('undoes several changes to a note in turn', async () => {
    const changed = () => stamp('select changed_at::text s from journal_entries where id = $1', [id])
    const first = await run(`connector_save_note($1, '{"body": "Other words"}', $2)`, [id, await changed()])
    const second = await run(`connector_save_note($1, '{"pinned": true}', $2)`, [id, await changed()])
    expect(await code(undo(first))).toBe('PT409')
    await undo(second)
    await undo(first)
    expect(await note(id)).toEqual({ title: 'Morning', body: 'Words', pinned: false, photos: [{ id: 'pic' }] })
    expect(await code(undo(first))).toBe('PT404')
  })

  it('takes away a note an app wrote only when you ask it yourself, and not once you have changed it', async () => {
    const add = (n: string) => run(`connector_add_note($1, '2026-12-20', '', 'New')`, [n])
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()]
    const u = await add(a)
    expect(await code(undo(u))).toBe('PT422')
    expect(await note(a)).toMatchObject({ body: 'New' })
    await undo(u, ann)
    expect(await note(a)).toBeUndefined()
    const v = await add(b)
    await db.as(ann, `update journal_entries set body = 'Mine now', client_at = now() where id = $1`, [b])
    expect(await code(undo(v, ann))).toBe('PT409')
  })

  it('undoes boxes and settings', async () => {
    const boxes = async () => db.as(ann, 'select id, name, min_work from activities order by id')
    const was = await boxes()
    const u = await run(`connector_save_boxes('[{"id": "read", "name": "Books", "description": "", "category": "s", "min_work": 5, "min_off": 5, "position": 3, "enabled": false},
      {"id": "new", "name": "New", "description": "", "category": "s", "min_work": 5, "min_off": 5, "position": 30, "enabled": true}]')`)
    expect(await boxes()).not.toEqual(was)
    await undo(u)
    expect(await boxes()).toEqual(was)
    const config = async () => (await db.as<{ config: unknown }>(ann, 'select config from settings'))[0]!.config
    const before = await config()
    await undo(await run(`connector_save_settings('{"aratiMinutes": 11}')`))
    expect(await config()).toEqual(before)
  })

  it('lets an app undo only what it could have done, and anyone else nothing', async () => {
    const u = await run(`connector_save_note($1, '{"body": "Changed"}', $2)`, [id, await stamp('select changed_at::text s from journal_entries where id = $1', [id])])
    const s = await run(`connector_save_settings('{"theme": "light"}')`)
    await allow('read_journal = false, can_set = false')
    expect(await code(undo(u))).toBe('PT403')
    expect(await code(undo(s))).toBe('PT403')
    expect(await code(undo(u, { sub: BOB }))).toBe('PT404')
    expect(await code(db.as(app, 'select undo_app_change($1)', [u]))).toBe('42501')
    expect(await code(db.as(null, 'select undo_app_change($1)', [u]))).toBe('42501')
    // The history says which note, never what was in it.
    expect(JSON.stringify(await run('connector_history()'))).not.toContain('Words')
    expect(await db.as({ sub: BOB }, 'select * from connector_changes')).toEqual([])
    // Its owner needs no app at all.
    await undo(u, ann)
    expect(await note(id)).toMatchObject({ body: 'Words' })
  })

  it('forgets a note you delete yourself, and everything after 30 days', async () => {
    await run(`connector_save_note($1, '{"title": "x"}', $2)`, [id, await stamp('select changed_at::text s from journal_entries where id = $1', [id])])
    await db.as(ann, 'delete from journal_entries where id = $1', [id])
    expect(await db.as(ann, 'select * from connector_changes')).toEqual([])
    await run(`connector_save_settings('{"aratiMinutes": 12}')`)
    await db.root('select private.forget_old_changes()')
    expect(await db.as(ann, 'select * from connector_changes')).toHaveLength(1)
    await db.root(`update connector_changes set at = now() - interval '31 days'`)
    await db.root('select private.forget_old_changes()')
    expect(await db.as(ann, 'select * from connector_changes')).toEqual([])
  })
})

describe('a day is changed, not deleted', () => {
  const day = async (offset: number) =>
    (await db.as<{ d: string }>(ann, `select ((now() at time zone 'Asia/Kolkata')::date + $1::int)::text d`, [offset]))[0]!.d
  const FULL = `'{"read": 1800, "gym": 600}', 16, '03:45', '21:00', true, '{"mangala": true, "japaSession": false, "minutes": 40}', true, 'words'`
  const save = async (date: string, change: unknown, who: Who = app, key: string | null = null) => {
    const [r] = await db.as<{ s: string }>(ann, 'select updated_at::text s from days where date = $1', [date])
    return code(db.as(who, 'select connector_save_day($1, $2, $3, $4)', [date, JSON.stringify(change), r!.s, key]))
  }

  beforeEach(async () => {
    await db.root('delete from days')
    await db.root('delete from connected_apps')
    await db.as(ann, `insert into connected_apps (kind, name, client_id, see_figures, can_log, read_journal, can_set) values ('app', 'Some AI', 'app-1', true, true, true, true)`)
    for (const n of [-1, 0]) await db.as(ann, `insert into days (user_id, date, log, japa_rounds, wake_at, sleep_at, is_off, morning_program, blooped, bloop_note)
      values ($1, $2, ${FULL})`, [ANN, await day(n)])
  })

  const EACH = [
    { log: {} }, { log: { read: 0, gym: 600 } }, { japa_rounds: null }, { japa_rounds: 0 }, { wake_at: null }, { sleep_at: null },
    { is_off: null }, { morning_program: {} }, { bloop_note: '' }, { blooped: false, bloop_note: '' },
  ]
  const NOTHING = { log: { read: 0 }, japa_rounds: 0, wake_at: null, sleep_at: null, morning_program: { mangala: false, minutes: null }, blooped: false, bloop_note: ' ' }

  it('lets any one thing be corrected or taken down to nothing, on any day', async () => {
    for (const n of [-1, 0]) for (const w of EACH) {
      const date = await day(n)
      await db.root(`update days set (log, japa_rounds, wake_at, sleep_at, is_off, morning_program, blooped, bloop_note) = (${FULL}) where date = '${date}'`)
      expect(await save(date, w), JSON.stringify(w)).toBe('no refusal')
    }
  })

  it('does not let the whole log of a past day go at once, whatever is marked on it', async () => {
    const past = await day(-1)
    const before = await db.as(ann, 'select * from days where date = $1', [past])
    for (const more of [{}, { entered: true, is_off: false, locked: true }]) expect(await save(past, { ...NOTHING, ...more })).toBe('PT422')
    expect(await db.as(ann, 'select * from days where date = $1', [past])).toEqual(before)
    expect(await save(await day(0), NOTHING)).toBe('no refusal')
  })

  it('nor one thing after another: the last of them stays, whichever it is', async () => {
    const past = await day(-1)
    const parts = Object.entries({ ...NOTHING, log: {} }).filter(([k]) => k !== 'blooped' && k !== 'bloop_note').map(([k, v]) => ({ [k]: v }) as Record<string, unknown>)
      .concat({ blooped: false, bloop_note: '' })
    for (let first = 0; first < parts.length; first++) {
      await db.root(`update days set (log, japa_rounds, wake_at, sleep_at, is_off, morning_program, blooped, bloop_note) = (${FULL}) where date = '${past}'`)
      const order = [...parts.slice(first), ...parts.slice(0, first)]
      for (const [i, w] of order.entries()) expect(await save(past, w), JSON.stringify(w)).toBe(i < order.length - 1 ? 'no refusal' : 'PT422')
    }
  })

  it('lets a past day with nothing in it stay so', async () => {
    const past = await day(-1)
    await db.root(`update days set log = '{}', japa_rounds = null, wake_at = null, sleep_at = null, morning_program = '{}', blooped = false, bloop_note = '' where date = '${past}'`)
    expect(await save(past, { log: { read: 0 }, japa_rounds: 0 })).toBe('no refusal')
  })

  it('goes by the day where the person is, and holds when the place is not one it knows', async () => {
    const at = async (tz: string) => (await db.root<{ d: string; t: string }>(`select private.today_of('${ANN}')::text d, (now() at time zone '${tz}')::date::text t`))[0]!
    const zone = (tz: string) => db.root(`update settings set config = config || '{"timezone": "${tz}"}' where user_id = '${ANN}'`)
    for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      await zone(tz)
      const r = await at(tz)
      expect(r.d).toBe(r.t)
    }
    await zone('Nowhere/Here')
    const r = await at('Asia/Kolkata')
    expect(r.d).toBe(r.t)
    await zone('Asia/Kolkata')
  })

  it('has no function for an app that deletes a day or a note', async () => {
    const fns = await db.root<{ n: string; src: string }>(`select proname n, prosrc src from pg_proc where pronamespace = 'public'::regnamespace and proname like 'connector\\_%'`)
    expect(fns.length).toBeGreaterThan(10)
    expect(fns.filter((f) => /delete/i.test(f.n) || /delete\s+from/i.test(f.src)).map((f) => f.n)).toEqual([])
    for (const t of ['days', 'journal_entries']) expect(await db.as(app, `delete from ${t} returning 1`)).toEqual([])
  })
})

describe('a personal key', () => {
  it('opens its owner’s record without a sign-in, and only its fingerprint is kept', async () => {
    await db.as(ann, `insert into connected_apps (kind, name, key_hash, see_figures, expires_at) values ('key', 'Laptop', $1, true, now() + interval '1 year')`, [hash(KEY)])
    const [{ r }] = await db.as<{ r: { days: unknown[] } }>(null, 'select connector_record($1) r', [KEY])
    expect(r.days).toHaveLength((await db.as(ann, 'select date from days')).length)
    expect(await code(db.as(null, 'select connector_record($1)', [KEY + 'x']))).toBe('PT401')
    expect(await code(db.as(null, 'select connector_record($1)', [hash(KEY)]))).toBe('PT401')
    expect(await code(db.as(null, `select connector_save_day('2026-12-24', '{}', null, $1)`, [KEY]))).toBe('PT403')
    // Not even its owner reads the fingerprint back.
    expect(await code(db.as(ann, 'select key_hash from connected_apps'))).toBe('42501')
  })

  it('ends on its date, and must have one', async () => {
    expect(await code(db.as(ann, `insert into connected_apps (kind, name, key_hash) values ('key', 'x', $1)`, [hash('a')]))).toBe('23514')
    await db.root(`update connected_apps set expires_at = now() - interval '1 minute'`)
    expect(await code(db.as(null, 'select connector_open($1)', [KEY]))).toBe('PT401')
  })
})

describe('the daily look back', () => {
  const claim = async () => {
    const [t] = await db.root<{ body: { ticket: string } }>('select body from net.sent')
    if (!t) return null
    await db.root('delete from net.sent')
    return (await db.as<{ c: Array<{ days: string[]; test: boolean; devices: unknown[] }> }>(null, 'select reminders_claim($1) c', [t.body.ticket]))[0]!.c
  }
  const EP = 'https://web.push.apple.com/abc'

  beforeAll(async () => {
    // Yesterday by the account's clock is not marked; the days before it are.
    await db.root(`delete from days where user_id = $1`, [ANN])
    await db.root(`insert into days (user_id, date, entered)
      select $1, ((now() at time zone 'Asia/Kolkata')::date - n), n not in (1, 3) from generate_series(1, 5) n`, [ANN])
    await db.root(`delete from days where user_id = $1 and not entered and date = (now() at time zone 'Asia/Kolkata')::date - 3`, [ANN])
    await db.as(ann, `insert into reminders (hour, timezone, vapid_public, vapid_private) values (0, 'Asia/Kolkata', $1, $2)`, ['p'.repeat(87), 's'.repeat(43)])
    expect(await code(db.as(ann, 'select vapid_private from reminders'))).toBe('42501')
  })

  it('says nothing until there is a device to tell', async () => {
    await db.root('select private.remind_tick()')
    expect(await db.root('select * from net.sent')).toEqual([])
  })

  it('takes only the browsers’ own notification services', async () => {
    for (const url of ['https://evil.example/x', 'http://web.push.apple.com/x', 'https://web.push.apple.com.evil.example/x', 'https://fcm.googleapis.com@evil.example/'])
      expect(await code(db.as(ann, `insert into push_devices (endpoint, p256dh, auth) values ($1, $2, $3)`, [url, 'd'.repeat(87), 'a'.repeat(22)])), url).toBe('23514')
    await db.as(ann, `insert into push_devices (endpoint, p256dh, auth) values ($1, $2, $3)`, [EP, 'd'.repeat(87), 'a'.repeat(22)])
  })

  it('names the unmarked days, a day with no row included, once a day', async () => {
    await db.root('select private.remind_tick()')
    const got = await claim()
    expect(got).toHaveLength(1)
    expect(got![0]!.days).toHaveLength(2)
    expect(got![0]!.test).toBe(false)
    await db.root('select private.remind_tick()')
    expect(await claim()).toBeNull()
  })

  it('is silent when every day is marked, or it is turned off, or its hour has not come', async () => {
    const again = async (set: string) => {
      await db.root(`update reminders set last_sent = null, ${set}`)
      await db.root('select private.remind_tick()')
      return claim()
    }
    expect(await again('enabled = false')).toBeNull()
    const [{ h }] = await db.root<{ h: number }>(`select extract(hour from now() at time zone 'Asia/Kolkata')::int h`)
    if (h < 23) expect(await again(`enabled = true, hour = ${h + 1}`)).toBeNull()
    await db.root(`insert into days (user_id, date, entered) select $1, ((now() at time zone 'Asia/Kolkata')::date - n), true
      from generate_series(1, 5) n on conflict (user_id, date) do update set entered = true`, [ANN])
    expect(await again('enabled = true, hour = 0')).toBeNull()
  })

  it('gives nothing to a caller without a live ticket, and a ticket only once', async () => {
    expect(await code(db.as(null, 'select reminders_claim(gen_random_uuid())'))).toBe('PT403')
    expect(await db.as(ann, 'select reminder_test() ok')).toEqual([{ ok: true }])
    expect(await db.as(ann, 'select reminder_test() ok')).toEqual([{ ok: false }])
    const [{ body }] = await db.root<{ body: { ticket: string } }>('select body from net.sent')
    expect((await claim())![0]!.test).toBe(true)
    expect(await code(db.as(null, 'select reminders_claim($1)', [body.ticket]))).toBe('PT403')
    // The same ticket says which devices are gone.
    await db.as(null, 'select reminders_gone($1, $2)', [body.ticket, [EP]])
    expect(await db.as(ann, 'select * from push_devices')).toEqual([])
  })

  it('survives a timezone it does not know', async () => {
    await db.as(ann, `update reminders set timezone = 'Mars/Olympus'`)
    expect(await db.as(ann, 'select timezone from reminders')).toEqual([{ timezone: 'Asia/Kolkata' }])
  })
})

it('a restore keeps the entered and lock marks', async () => {
  await db.as(ann, `select replace_snapshot('{"days": [{"date": "2026-12-01", "entered": true, "locked": true}, {"date": "2026-12-02"}]}')`)
  expect(await db.as(ann, 'select date::text, entered, locked from days order by date')).toEqual([
    { date: '2026-12-01', entered: true, locked: true },
    { date: '2026-12-02', entered: false, locked: false },
  ])
})
