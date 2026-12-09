/**
 * Writes the sample exports the tests read, in tests/fixtures/.
 *
 * Every figure in them is invented. They have the exact shape of the two apps'
 * real exports (the same columns, the same JSON keys, the same quirks such as
 * a byte-order mark and a stray fractional second) so the importers are
 * tested against the format they will meet, without anyone's actual days
 * being kept in a public repository.
 *
 * The score columns are filled in by restating the old Sādhana app's rules
 * here, from its documentation, rather than by calling Anchor's own scoring:
 * the replay test then checks one statement of the rules against the other.
 *
 *   npx tsx scripts/make-sample-fixtures.ts
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const OUT = resolve(import.meta.dirname, '../tests/fixtures')

/** A small seeded generator, so the files come out the same every time. */
function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(108)
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!
const chance = (p: number) => rand() < p

function dates(from: string, to: string): string[] {
  const out: string[] = []
  const d = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))

/* ─────────────── the old app's rules, restated independently ─────────────── */

function wakeScore(t: string): number {
  const m = mins(t)
  if (m < 60) return 0
  if (m <= 240) return 100
  if (m <= 270) return 80
  if (m <= 300) return 60
  if (m <= 360) return 40
  if (m <= 420) return 20
  return 0
}

function sleepScore(t: string): number {
  const m = mins(t)
  if (m < 19 * 60) return 0
  if (m <= 21 * 60 + 30) return 100
  if (m <= 22 * 60) return 80
  if (m <= 22 * 60 + 30) return 60
  if (m <= 23 * 60) return 40
  return 20
}

/** Hearing, reading and a householder's sevā share one scale. */
function minuteScore(v: number): number {
  if (v === 0) return 0
  if (v <= 14) return 20
  if (v <= 29) return 40
  if (v <= 44) return 60
  if (v <= 59) return 80
  return 100
}

/** Japa as the old app scored it, before Anchor capped every score at 100. */
function legacyJapa(r: number): number {
  if (r >= 25) return 150
  if (r >= 17) return 125
  if (r >= 16) return 100
  if (r >= 8) return 50
  if (r >= 4) return 25
  if (r >= 1) return 10
  return 0
}

/* ─────────────────────────────── sādhana ─────────────────────────────── */

const calendar = JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/data/vaisnava/new-delhi.json'), 'utf8')) as {
  ekadasi: Array<{ d: string }>
}
const EKADASI = new Set(calendar.ekadasi.map((e) => e.d))

interface SadhanaRow {
  date: string
  wake: string
  sleep: string
  hear: number
  read: number
  seva: number
  rounds: number
  mangala: boolean
  japa: boolean
  guru: boolean
  bhag: boolean
  blooped: boolean
}

/** Pinned so the tests can name them: the first day, and the days both exports share. */
const PINNED: Record<string, Partial<SadhanaRow>> = {
  '2026-01-01': { rounds: 18 },
  '2026-11-29': { rounds: 17 },
  '2026-11-30': { rounds: 17 },
  '2026-12-04': { rounds: 26 },
  '2026-12-07': { hear: 40 },
}

const step5 = (lo: number, hi: number) => lo + 5 * Math.floor(rand() * ((hi - lo) / 5 + 1))

const sadhana: SadhanaRow[] = dates('2026-01-01', '2026-12-07').map((date) => {
  const ek = EKADASI.has(date)
  const early = chance(0.35)
  const row: SadhanaRow = {
    date,
    wake: hhmm(early ? step5(3 * 60 + 40, 4 * 60 + 40) : step5(4 * 60 + 45, 7 * 60 + 30)),
    sleep: chance(0.2) ? hhmm(step5(0, 45)) : hhmm(step5(21 * 60, 23 * 60 + 55)),
    hear: chance(0.7) ? step5(10, 90) : 0,
    read: chance(0.6) ? step5(10, 75) : 0,
    seva: chance(0.45) ? step5(10, 120) : 0,
    rounds: ek ? pick([25, 26, 26]) : chance(0.08) ? pick([8, 12]) : pick([16, 16, 17, 17, 18]),
    mangala: early && chance(0.8),
    japa: early && chance(0.6),
    guru: chance(0.25),
    bhag: chance(0.3),
    blooped: chance(0.12),
  }
  return { ...row, ...PINNED[date] }
})

const sadhanaHeader = [
  'date', 'wake_time', 'sleep_time', 'hearing_minutes', 'reading_minutes', 'seva_minutes', 'japa_rounds',
  'mangala_arati', 'japa', 'guru_puja', 'bhagavatam', 'blooped',
  'wake_score', 'sleep_score', 'hearing_score', 'reading_score', 'seva_score', 'japa_score',
  'morning_program_score', 'overall_score', 'sadhana_immersion_pct',
]

const yn = (b: boolean) => (b ? 'yes' : 'no')
const sadhanaCsv = [
  sadhanaHeader.join(','),
  ...sadhana.map((r) => {
    const program = (r.mangala ? 50 : 0) + (r.japa ? 15 : 0) + (r.guru ? 20 : 0) + (r.bhag ? 15 : 0)
    const parts = [
      wakeScore(r.wake), sleepScore(r.sleep), minuteScore(r.hear), minuteScore(r.read),
      minuteScore(r.seva), legacyJapa(r.rounds), program,
    ]
    const overall = parts.reduce((a, b) => a + b, 0) / parts.length
    // Japa at 7.5 minutes a round; Maṅgala Ārati and Guru Pūjā at 45 each.
    const minutes = r.rounds * 7.5 + r.hear + r.read + r.seva + (r.mangala ? 45 : 0) + (r.guru ? 45 : 0)
    const immersion = (minutes / 1440) * 100
    return [
      r.date, r.wake, r.sleep, r.hear, r.read, r.seva, r.rounds,
      yn(r.mangala), yn(r.japa), yn(r.guru), yn(r.bhag), String(r.blooped),
      ...parts, Number(overall.toFixed(2)), Number(immersion.toFixed(1)),
    ].join(',')
  }),
].join('\n') + '\n'

writeFileSync(resolve(OUT, 'sadhana-sample.csv'), sadhanaCsv)

/* ─────────────────────────────── Timebox ─────────────────────────────── */

const ACTIVITIES = [
  ['japa', 'Japa', '17 rounds ≈ 2h 08m', 'Spiritual', 128, 128],
  ['hear', 'Hearing', 'Lectures, kīrtana, kathā', 'Spiritual', 30, 60],
  ['read', 'Reading', 'Śrīla Prabhupāda’s books', 'Spiritual', 30, 60],
  ['shloka', 'Śloka recitation', 'Preferably with the children', 'Spiritual', 20, 20],
  ['study', 'Professional study', 'Deep study, phone away', 'Professional and growth', 120, 120],
  ['pod', 'Podcasts and webinars', 'Podcasts, webinars, video lessons', 'Professional and growth', 30, 30],
  ['work', 'Professional work', 'Focused work', 'Professional and growth', 120, 30],
  ['seva', 'Seva', 'Service to the mission', 'Spiritual', 30, 60],
  ['idea', 'Ideation', 'Ideas for ventures and the movement', 'Professional and growth', 30, 30],
  ['teach', 'Teaching children', 'Lessons, stories, one-to-one time', 'Family', 30, 30],
  ['arati', 'Ārati and kīrtana', 'Preferably with the children', 'Spiritual', 15, 15],
  ['gym', 'Gym', 'Strength and conditioning', 'Body', 45, 45],
] as const

const csvCell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
const BOM = '﻿'

writeFileSync(
  resolve(OUT, 'timebox-activities.csv'),
  BOM + [
    'id,name,description,category,minimum_work_day,minimum_non_work_day',
    ...ACTIVITIES.map((a) => a.map(csvCell).join(',')),
  ].join('\n') + '\n',
)

const byDate = new Map(sadhana.map((r) => [r.date, r]))
const OTHER = ['shloka', 'study', 'pod', 'work', 'idea', 'teach', 'arati', 'gym'] as const

interface RawDay { date: string; type: 'reg' | 'ek'; off: boolean | null; gymOff: boolean; log_seconds: Record<string, number> }

const raw: RawDay[] = dates('2026-11-29', '2026-12-08').map((date) => {
  const day: RawDay = { date, type: EKADASI.has(date) ? 'ek' : 'reg', off: null, gymOff: false, log_seconds: {} }
  // The first day was opened and never filled in, as happens.
  if (date === '2026-11-29') return day
  const s = byDate.get(date)
  if (s) {
    // Where the two apps overlap they agree: the same rounds' worth of japa,
    // the same hearing, reading and sevā.
    day.log_seconds.japa = Math.round(s.rounds * 7.5) * 60
    if (s.hear) day.log_seconds.hear = s.hear * 60
    if (s.read) day.log_seconds.read = s.read * 60
    if (s.seva) day.log_seconds.seva = s.seva * 60
  }
  // Every day carries some time that only Timebox records.
  for (const id of OTHER) if (chance(0.55)) day.log_seconds[id] = step5(15, 150) * 60
  if (!Object.keys(day.log_seconds).some((k) => (OTHER as readonly string[]).includes(k))) day.log_seconds.study = 60 * 60
  return day
})
// The quirks the real export has: a stray fraction of a second, a sevā row
// stored as zero, a non-work day and a rest day.
raw[1]!.log_seconds.teach = 7.261
raw[1]!.log_seconds.seva = raw[1]!.log_seconds.seva ?? 0
raw[6]!.off = true
raw[7]!.off = true
raw[7]!.gymOff = true

const minimum = (id: string, d: RawDay) => {
  const a = ACTIVITIES.find((x) => x[0] === id)!
  if (id === 'japa' && d.type === 'ek') return 195
  return d.off ? a[5] : a[4]
}

const timebox = {
  app: 'Daily Timebox',
  exported_at: '2026-12-08T17:05:00+05:30',
  schema_version: 1,
  units: 'minutes',
  notes: [
    'Minutes are rounded from stored seconds, as the app displays them.',
    'Targets are daily minimums; "beyond_minimum" is time over the minimum.',
    'status "in progress" = today, excluded from metrics in the app; "no entries" = nothing logged.',
  ],
  settings: {
    japa_ekadashi_minutes: 195,
    checkin_every_hours: 3,
    quiet_hours: { from: '22:00', to: '05:00' },
    non_work_days_by_default: [],
  },
  categories: ['Spiritual', 'Professional and growth', 'Family', 'Body'],
  activities: ACTIVITIES.map(([id, name, description, category, w, o], i) => ({
    id, name, description, category, minimum_work_day: w, minimum_non_work_day: o, order: i + 1,
  })),
  days: raw.map((d) => {
    const entries = ACTIVITIES.map(([id]) => {
      const m = Math.round((d.log_seconds[id] ?? 0) / 60)
      const min = minimum(id, d)
      return { activity_id: id, minutes: m, minimum: min, met: m >= min, beyond_minimum: Math.max(0, m - min) }
    })
    const engaged = entries.reduce((s, e) => s + e.minutes, 0)
    const required = entries.reduce((s, e) => s + e.minimum, 0)
    const toward = entries.reduce((s, e) => s + Math.min(e.minutes, e.minimum), 0)
    return {
      date: d.date,
      day_type: d.type === 'ek' ? 'ekadashi' : 'regular',
      schedule: d.off ? 'non-work' : 'work',
      gym: d.gymOff ? 'rest' : 'gym',
      status: engaged ? 'complete' : 'no entries',
      totals: {
        engaged_minutes: engaged,
        minimum_minutes: required,
        toward_minimums: toward,
        beyond_minimums: engaged - toward,
        open_minutes: Math.max(0, required - toward),
        all_minimums_met: entries.every((e) => e.met),
      },
      entries,
    }
  }),
  raw: { days: raw },
}

writeFileSync(resolve(OUT, 'timebox-sample.json'), JSON.stringify(timebox, null, 2) + '\n')

console.log(`sadhana-sample.csv: ${sadhana.length} days; timebox-sample.json: ${raw.length} days`)
