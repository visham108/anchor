// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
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
  const TABLES = ['profiles', 'settings', 'activities', 'days', 'journal_entries', 'journal_tombstones', 'connected_apps', 'reminders', 'push_devices']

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

  it('stops the moment it is disconnected', async () => {
    await db.as(ann, `delete from connected_apps where client_id = 'app-1'`)
    expect(await code(db.as(app, 'select connector_record()'))).toBe('PT401')
  })
})

describe('a personal key', () => {
  it('opens its owner’s record without a sign-in, and only its fingerprint is kept', async () => {
    await db.as(ann, `insert into connected_apps (kind, name, key_hash, see_figures, expires_at) values ('key', 'Laptop', $1, true, now() + interval '1 year')`, [hash(KEY)])
    const [{ r }] = await db.as<{ r: { days: unknown[] } }>(null, 'select connector_record($1) r', [KEY])
    expect(r.days).toHaveLength(3)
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
