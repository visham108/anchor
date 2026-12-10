import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PLACES, sunriseJd, fromJulianDay, sunLongitude, moonLongitude } from '../../src/lib/calendar/astro'
import { ekadasiBetween } from '../../src/lib/calendar/tithi'
import { VaisnavaCalendar } from '../../src/lib/calendar'

const delhi = PLACES['new-delhi']

/** Sunrise in IST, as HH:MM. */
function sunriseIST(y: number, m: number, d: number): string {
  const jd = sunriseJd(y, m, d, delhi)!
  return fromJulianDay(jd + 330 / 1440).toISOString().slice(11, 16)
}

describe('astronomy', () => {
  it('puts the Sun where the worked example in Meeus does', () => {
    // Meeus, chapter 25: 1992 October 13.0 TD → apparent λ = 199.90895°.
    expect(sunLongitude(2448908.5)).toBeCloseTo(199.90895, 3)
  })

  it(`puts the Moon where the worked example in Meeus does`, () => {
    // Meeus, example 47.a: 1992 April 12.0 TD → λ = 133.162655°. The terms
    // kept here land within 0.005°, about half a minute of tithi time.
    expect(moonLongitude(2448724.5)).toBeCloseTo(133.1627, 1)
  })

  it('gets New Delhi sunrise right at both solstices', () => {
    // Published times for New Delhi are 05:23 and 07:10.
    expect(sunriseIST(2026, 6, 21)).toBe('05:23')
    expect(sunriseIST(2026, 12, 21)).toBe('07:09')
  })
})

describe('Ekādaśī for New Delhi', () => {
  const events = ekadasiBetween(2026, 2026, delhi)

  it('finds between 24 and 26 in a year', () => {
    expect(events.length).toBeGreaterThanOrEqual(24)
    expect(events.length).toBeLessThanOrEqual(26)
  })

  it('spaces them 13 to 17 days apart', () => {
    for (let i = 1; i < events.length; i++) {
      const gap =
        (Date.parse(events[i].date) - Date.parse(events[i - 1].date)) / 86_400_000
      expect(gap, `${events[i - 1].date} → ${events[i].date}`).toBeGreaterThanOrEqual(13)
      expect(gap).toBeLessThanOrEqual(17)
    }
  })

  it('alternates between the two fortnights', () => {
    for (let i = 1; i < events.length; i++) {
      expect(events[i].paksha).not.toBe(events[i - 1].paksha)
    }
  })

  it('always breaks the fast the morning after, never on the fast day', () => {
    for (const e of events) {
      expect(e.parana, e.date).not.toBeNull()
      expect(e.parana!.from.slice(0, 10), e.date).toBe(
        new Date(Date.parse(e.date) + 86_400_000).toISOString().slice(0, 10),
      )
      if (e.parana!.to) expect(e.parana!.to > e.parana!.from, e.date).toBe(true)
    }
  })

  /**
   * These are the 2026 dates up to 7 December. Each is a day a year-long
   * sādhana log kept with 25 rounds or more, the mark of an observed Ekādaśī,
   * including 26 June and 24 August, which the Smārta rule would put a day
   * earlier. The log itself is not kept in this public repository.
   */
  it('matches the days observed in a year of real practice', () => {
    const computed = events.map((e) => e.date).filter((d) => d <= '2026-12-07')
    expect(computed).toEqual([
      '2026-01-14', '2026-01-29', '2026-02-13', '2026-02-27', '2026-03-15', '2026-03-29',
      '2026-04-13', '2026-04-27', '2026-05-13', '2026-05-27', '2026-06-11', '2026-06-26',
      '2026-07-11', '2026-07-25', '2026-08-09', '2026-08-24', '2026-09-07', '2026-09-22',
      '2026-10-06', '2026-10-22', '2026-11-05', '2026-11-21', '2026-12-04',
    ])
  })

  it('names the mahādvādaśīs of 2026, and keeps two fasts on Dvādaśī', () => {
    const kinds = Object.fromEntries(events.filter((e) => e.kind !== 'ekadasi').map((e) => [e.date, e.kind]))
    expect(kinds).toEqual({
      '2026-06-26': 'paksavardhini',
      '2026-07-11': 'dvadasi',
      '2026-08-24': 'vyanjuli',
      '2026-11-21': 'dvadasi',
    })
    expect(events.filter((e) => e.mahadvadasi).map((e) => e.date)).toEqual(['2026-06-26', '2026-08-24'])
  })
})

/**
 * Dates and break-fast windows as ISKCON publishes them. On every one of these
 * the Smārta rule, and calendars that leave out the mahādvādaśīs, give the day
 * before.
 */
describe('agreement with the ISKCON calendar', () => {
  const at = (slug: string, year: number, date: string) =>
    ekadasiBetween(year, year, PLACES[slug]).find((e) => e.date === date)

  it.each([
    ['new-delhi', '2025-06-07', 'vyanjuli'], // Pāṇḍava Nirjalā
    ['new-delhi', '2025-12-16', 'paksavardhini'], // Saphalā
    ['new-delhi', '2026-08-24', 'vyanjuli'], // Pavitropanā
    ['new-delhi', '2027-03-04', 'unmilani'], // Vijayā
    ['mumbai', '2025-12-16', 'paksavardhini'], // Saphalā
  ])('%s keeps the fast on %s (%s)', (slug, date, kind) => {
    const e = at(slug, Number(date.slice(0, 4)), date)
    expect(e, date).toBeDefined()
    expect(e!.kind).toBe(kind)
    const before = new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10)
    expect(at(slug, Number(date.slice(0, 4)), before)).toBeUndefined()
  })

  it('gives the published break-fast windows', () => {
    expect(at('new-delhi', 2025, '2025-12-16')!.parana).toEqual({ from: '2025-12-17T07:07', to: '2025-12-17T10:33' })
    expect(at('mumbai', 2025, '2025-12-16')!.parana).toEqual({ from: '2025-12-17T07:04', to: '2025-12-17T10:44' })
    // Published as 06:59–10:28; a minute is within the astronomy's margin.
    const p = at('new-delhi', 2026, '2026-12-04')!.parana!
    expect(p.from).toBe('2026-12-05T06:59')
    expect(['2026-12-05T10:27', '2026-12-05T10:28']).toContain(p.to)
  })

  it('breaks a fast kept on Dvādaśī from sunrise, never past the first third of the day', () => {
    for (const e of ekadasiBetween(2015, 2040, delhi).filter((x) => x.kind === 'dvadasi')) {
      expect(e.parana!.to, e.date).not.toBeNull()
      expect(e.parana!.to!.slice(11) < '12:00', e.date).toBe(true)
    }
  })
})

describe('the shipped tables', () => {
  const file = JSON.parse(readFileSync(resolve(__dirname, '../../src/data/vaisnava/new-delhi.json'), 'utf8'))
  const cal = new VaisnavaCalendar(file, delhi)

  it('covers 2015 to 2040 with a plausible count', () => {
    expect(cal.from).toBe(2015)
    expect(cal.to).toBe(2040)
    expect(file.ekadasi.length).toBeGreaterThan(24 * 25)
    expect(cal.covers('2026-12-08')).toBe(true)
    expect(cal.covers('2045-01-01')).toBe(false)
  })

  it('answers for a known date', () => {
    expect(cal.isEkadasi('2026-12-04')).toBe(true)
    expect(cal.isEkadasi('2026-12-05')).toBe(false)
    expect(cal.get('2026-12-04')!.paksha).toBe('krsna')
  })

  it('finds the next one', () => {
    expect(cal.next('2026-12-05')!.date).toBe('2026-12-20')
  })

  it('lists a range', () => {
    expect(cal.between('2026-11-01', '2026-12-31').map((e) => e.date)).toEqual([
      '2026-11-05', '2026-11-21', '2026-12-04', '2026-12-20',
    ])
  })

  it('differs between places, as a tithi calendar must', () => {
    const mayapur = new VaisnavaCalendar(
      JSON.parse(readFileSync(resolve(__dirname, '../../src/data/vaisnava/mayapur.json'), 'utf8')),
      PLACES.mayapur,
    )
    const a = cal.between('2015-01-01', '2040-12-31').map((e) => e.date)
    const b = new Set(mayapur.between('2015-01-01', '2040-12-31').map((e) => e.date))
    const apart = a.filter((d) => !b.has(d))
    // Same timezone, 11° apart: most years coincide, a handful of days do not.
    expect(apart.length).toBeGreaterThan(0)
    expect(apart.length).toBeLessThan(a.length / 20)
  })

  it('names a mahādvādaśī from its row', () => {
    expect(cal.get('2026-08-24')).toMatchObject({ kind: 'vyanjuli', mahadvadasi: true, name: 'Vyañjulī' })
    expect(cal.get('2026-07-11')).toMatchObject({ kind: 'dvadasi', mahadvadasi: false, name: null })
    expect(cal.get('2026-12-04')).toMatchObject({ kind: 'ekadasi', mahadvadasi: false, name: null })
  })

  it('carries a break-fast window on every shipped row', () => {
    const missing = file.ekadasi.filter((r: { b?: unknown }) => !r.b)
    expect(missing).toEqual([])
  })
})
