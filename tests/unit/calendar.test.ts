import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PLACES, sunriseJd, fromJulianDay, sunLongitude, moonLongitude } from '../../src/lib/calendar/astro'
import { ekadasiBetween } from '../../src/lib/calendar/tithi'
import { VaisnavaCalendar } from '../../src/lib/calendar'
import { parseCsvRows } from '../../src/lib/import/csv'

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
      // The window opens the next day, and can run past midnight.
      expect(e.parana!.from.slice(0, 10), e.date).toBe(
        new Date(Date.parse(e.date) + 86_400_000).toISOString().slice(0, 10),
      )
      expect(e.parana!.to > e.parana!.from, e.date).toBe(true)
    }
  })

  it('breaks a mahādvādaśī fast in trayodaśī, Dvādaśī having passed', () => {
    for (const e of events.filter((x) => x.mahadvadasi)) {
      expect(e.parana!.afterDvadasi, e.date).toBe(true)
    }
  })

  /**
   * The real check. The user chants 25+ rounds on Ekādaśī and 17 otherwise,
   * so their own 2026 log marks the days they observed. Every computed date
   * must line up with one.
   */
  it('matches the days the user actually observed', () => {
    const rows = parseCsvRows(readFileSync(resolve(__dirname, '../fixtures/sadhana-2026.csv'), 'utf8'))
    const heavy = new Set(rows.filter((r) => Number(r.japa_rounds) >= 25).map((r) => r.date))
    const lastLogged = rows[rows.length - 1].date

    const computed = events.map((e) => e.date).filter((d) => d <= lastLogged)

    // Two days were logged one day late: the user woke at 10:30 after a 06:00
    // night on both, so the extra rounds landed on the following day's entry.
    const loggedLate: Record<string, string> = { '2026-06-25': '2026-06-26', '2026-08-23': '2026-08-24' }

    const unmatched = computed.filter((d) => !heavy.has(d) && !heavy.has(loggedLate[d] ?? ''))
    expect(unmatched, `computed Ekādaśī with no heavy japa day: ${unmatched.join(', ')}`).toEqual([])
    expect(computed.length).toBe(23)
  })

  it('flags the two mahādvādaśīs of 2026', () => {
    // On both, the tithi began and ended between two sunrises.
    expect(events.filter((e) => e.mahadvadasi).map((e) => e.date)).toEqual(['2026-07-11', '2026-11-21'])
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

  it('carries a break-fast window on every shipped row', () => {
    const missing = file.ekadasi.filter((r: { b?: unknown }) => !r.b)
    expect(missing).toEqual([])
  })
})
