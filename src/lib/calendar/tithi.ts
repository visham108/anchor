import { elongation, sunriseJd, norm360, fromJulianDay, type Place } from './astro'

/**
 * Finding the Ekādaśī observance day.
 *
 * The Gauḍīya rule is not "whichever day has Ekādaśī at sunrise". A tithi that
 * begins between arunodaya and sunrise leaves the day *daśamī-viddha* — mixed
 * with the tenth — and the fast moves to the next day; a tithi that begins and
 * ends between two sunrises touches no sunrise at all, and the fast is kept on
 * the day that follows. Both cases, and the ordinary one, are the same rule:
 *
 *   fast on the first day whose arunodaya falls at or after the moment the
 *   Ekādaśī tithi begins.
 *
 * Arunodaya is taken as 96 minutes before sunrise — four daṇḍas, the standard
 * reckoning. This rule reproduced every Ekādaśī observed in a real 2026 sādhana log.
 */

/** Arunodaya is this many minutes before sunrise. */
export const ARUNODAYA_MINUTES = 96

export type Paksha = 'sukla' | 'krsna'

export interface EkadasiEvent {
  /** 'YYYY-MM-DD' of the fast day, in the place's own time. */
  date: string
  paksha: Paksha
  /** When the Ekādaśī tithi begins and ends, as ISO instants. */
  tithiStart: string
  tithiEnd: string
  /**
   * True when no sunrise falls inside the tithi, so the fast is kept on the
   * following day. Traditionally a mahādvādaśī.
   */
  mahadvadasi: boolean
  /**
   * When the fast may be broken. `from` and `to` are local date-times,
   * 'YYYY-MM-DDTHH:MM', because the Dvādaśī tithi often ends after midnight.
   */
  parana: { from: string; to: string; afterDvadasi: boolean } | null
}

/**
 * The window for breaking the fast.
 *
 * Pāraṇa is taken after sunrise on the following day, once Hari Vāsara — the
 * first quarter of the Dvādaśī tithi — has passed, and before Dvādaśī ends.
 * Where Dvādaśī has already ended by then, the fast is broken early in
 * Trayodaśī instead and `afterDvadasi` says so.
 */
function paranaWindow(observance: string, tithiEnd: number, paksha: Paksha, place: Place): EkadasiEvent['parana'] {
  const dvadasiEnd = nextCrossing(tithiEnd + 0.1, paksha === 'sukla' ? 144 : 324)
  const hariVasaraEnd = tithiEnd + (dvadasiEnd - tithiEnd) / 4

  // Always the morning after the fast day, never the fast day itself — which
  // matters for a mahādvādaśī, where the Ekādaśī tithi ended before the fast
  // day even began.
  const sr = sunriseFor(addDaysKey(observance, 1), place)
  if (sr == null) return null

  const from = Math.max(sr, hariVasaraEnd)
  const afterDvadasi = from >= dvadasiEnd
  // Once Dvādaśī has passed the fast is broken early in Trayodaśī instead.
  const to = afterDvadasi ? from + 2 / 24 : dvadasiEnd
  return {
    from: localStamp(from, place),
    to: localStamp(to, place),
    afterDvadasi,
  }
}

/** 'YYYY-MM-DDTHH:MM' in the place's own clock. */
function localStamp(jd: number, place: Place): string {
  return fromJulianDay(jd + place.utcOffsetMinutes / 1440).toISOString().slice(0, 16)
}

function toKeyLocal(jd: number, place: Place): string {
  const d = fromJulianDay(jd + place.utcOffsetMinutes / 1440)
  return d.toISOString().slice(0, 10)
}

/** Signed difference from `deg`, in (-180, 180]. */
function delta(jd: number, deg: number): number {
  let e = norm360(elongation(jd) - deg)
  if (e > 180) e -= 360
  return e
}

/**
 * The instant elongation next reaches `deg`, searching forward from `from`.
 * Elongation advances about 12° a day, so a day-by-day scan finds the sign
 * change, and bisection pins it to well under a second.
 */
export function nextCrossing(from: number, deg: number): number {
  let lo = from
  let hi = from
  for (let i = 0; i < 40; i++) {
    hi = from + (i + 1) * 0.5
    if (delta(lo, deg) <= 0 && delta(hi, deg) >= 0) break
    lo = hi
  }
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (delta(lo, deg) * delta(mid, deg) <= 0) hi = mid
    else lo = mid
  }
  return (lo + hi) / 2
}

/** Sunrise for a day key, as a Julian Day. */
function sunriseFor(key: string, place: Place): number | null {
  const [y, m, d] = key.split('-').map(Number)
  return sunriseJd(y, m, d, place)
}

function addDaysKey(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return dt.toISOString().slice(0, 10)
}

/**
 * Every Ekādaśī whose fast day falls in [fromYear, toYear], for one place.
 */
export function ekadasiBetween(fromYear: number, toYear: number, place: Place): EkadasiEvent[] {
  const out: EkadasiEvent[] = []
  // Start a little before the window so the first event is not clipped.
  let jd = (Date.UTC(fromYear - 1, 11, 1) / 86_400_000) + 2440587.5
  const end = (Date.UTC(toYear + 1, 0, 31) / 86_400_000) + 2440587.5

  while (jd < end) {
    // The two Ekādaśī tithis of a lunar month start at 120° and 300°.
    const sukla = nextCrossing(jd, 120)
    const krsna = nextCrossing(jd, 300)
    const start = Math.min(sukla, krsna)
    const paksha: Paksha = start === sukla ? 'sukla' : 'krsna'
    const tithiEnd = nextCrossing(start + 0.1, paksha === 'sukla' ? 132 : 312)

    // Walk forward to the first day whose arunodaya is at or after the start.
    let key = toKeyLocal(start, place)
    let observance: string | null = null
    let sunriseInside = false
    for (let i = 0; i < 4; i++) {
      const candidate = addDaysKey(key, i)
      const sr = sunriseFor(candidate, place)
      if (sr == null) continue
      if (sr >= start && sr < tithiEnd) sunriseInside = true
      const arunodaya = sr - ARUNODAYA_MINUTES / 1440
      if (arunodaya >= start) {
        observance = candidate
        break
      }
    }
    // Look one day earlier too, in case the tithi began just before midnight.
    const earlier = addDaysKey(key, -1)
    const srEarlier = sunriseFor(earlier, place)
    if (srEarlier != null && srEarlier >= start && srEarlier < tithiEnd) sunriseInside = true

    if (observance) {
      const year = Number(observance.slice(0, 4))
      if (year >= fromYear && year <= toYear) {
        out.push({
          date: observance,
          paksha,
          tithiStart: fromJulianDay(start).toISOString(),
          tithiEnd: fromJulianDay(tithiEnd).toISOString(),
          mahadvadasi: !sunriseInside,
          parana: paranaWindow(observance, tithiEnd, paksha, place),
        })
      }
      key = observance
    }

    // Move past this tithi and on to the next.
    jd = tithiEnd + 1
  }

  // Guard against a duplicate at a boundary.
  const seen = new Set<string>()
  return out.filter((e) => (seen.has(e.date) ? false : (seen.add(e.date), true)))
}
