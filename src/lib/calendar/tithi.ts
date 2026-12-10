import {
  elongation,
  moonSidereal,
  naksatraIndex,
  sunriseJd,
  sunsetJd,
  norm360,
  fromJulianDay,
  type Place,
} from './astro'

/**
 * Finding the Ekādaśī fast day, by the rules ISKCON's calendar follows.
 *
 * ISKCON's dates come from GCal, the Gaurābda calendar program, which applies
 * the Hari-bhakti-vilāsa rules. Those are the Vaiṣṇava rules, not the Smārta
 * ones: the day is judged at arunodaya, not only at sunrise, and the eight
 * mahādvādaśīs can move the fast to the Dvādaśī day. The two passes below
 * follow GCal's `MahadvadasiCalc` and `EkadasiCalc` step by step, so that the
 * same sky gives the same day:
 *
 * 1. **Mahādvādaśīs first.** A day with Dvādaśī at sunrise becomes the fast
 *    day when Dvādaśī touches two sunrises after a pure Ekādaśī (Vyañjulī),
 *    when the coming Pūrṇimā or Amāvasyā touches two sunrises (Pakṣavardhinī),
 *    when Gaura Dvādaśī meets Punarvasu, Rohiṇī, Puṣya or Śravaṇa for the whole
 *    day (Jayā, Jayantī, Pāpanāśinī, Vijayā), or when the Ekādaśī before it
 *    was mixed with Daśamī at arunodaya or touched no sunrise at all.
 * 2. **Then Ekādaśī.** A day with Ekādaśī at sunrise is the fast day unless
 *    Daśamī still held at its arunodaya, or the next day is a mahādvādaśī. If
 *    Ekādaśī holds at two sunrises, the fast is on the second (Unmīlanī).
 *
 * The Smārta rule, "whichever day has Ekādaśī at sunrise", gives a different
 * day several times a year; this does not use it.
 */

/** Arunodaya is this many minutes before sunrise: four daṇḍas, as GCal takes it. */
export const ARUNODAYA_MINUTES = 96

export type Paksha = 'sukla' | 'krsna'

/**
 * Why the fast falls on its day. 'ekadasi' and 'dvadasi' are the plain cases:
 * the fast on Ekādaśī, or on Dvādaśī because Ekādaśī was mixed with Daśamī or
 * touched no sunrise. The rest are the mahādvādaśīs GCal names.
 */
export type FastKind =
  | 'ekadasi'
  | 'dvadasi'
  | 'unmilani'
  | 'vyanjuli'
  | 'trisprsa'
  | 'unmilani-trisprsa'
  | 'paksavardhini'
  | 'jaya'
  | 'jayanti'
  | 'papanasini'
  | 'vijaya'

/** The name a mahādvādaśī is published under, or null for an ordinary fast. */
export function mahadvadasiName(kind: FastKind): string | null {
  switch (kind) {
    case 'unmilani':
      return 'Unmīlanī'
    case 'vyanjuli':
      return 'Vyañjulī'
    case 'trisprsa':
    case 'unmilani-trisprsa':
      return 'Trispṛśā'
    case 'paksavardhini':
      return 'Pakṣavardhinī'
    case 'jaya':
      return 'Jayā'
    case 'jayanti':
      return 'Jayantī'
    case 'papanasini':
      return 'Pāpanāśinī'
    case 'vijaya':
      return 'Vijayā'
    default:
      return null
  }
}

export interface EkadasiEvent {
  /** 'YYYY-MM-DD' of the fast day, in the place's own time. */
  date: string
  paksha: Paksha
  kind: FastKind
  /** When the Ekādaśī tithi begins and ends, as ISO instants. */
  tithiStart: string
  tithiEnd: string
  /** True for the named mahādvādaśīs. */
  mahadvadasi: boolean
  /**
   * When the fast may be broken, the next morning. `from` and `to` are local
   * date-times, 'YYYY-MM-DDTHH:MM'. `to` is null when the window has no end
   * to give: the fast is then broken any time after `from`.
   */
  parana: { from: string; to: string | null } | null
}

/** Everything the two passes need to know about one civil day. */
interface Sky {
  key: string
  sunrise: number
  sunset: number
  /** Tithi at sunrise, at arunodaya and at sunset: 0–14 śukla, 15–29 kṛṣṇa. */
  tithi: number
  tithiArun: number
  tithiSet: number
  /** Nakṣatra at sunrise, 0 = Aśvinī. */
  naksatra: number
  /** What the first pass found, if this is a mahādvādaśī or Dvādaśī fast. */
  mhd: FastKind | null
  fast: boolean
  kind: FastKind | null
}

// Tithi tests, as GCal writes them. The two pakṣas sit 15 apart, so each set
// holds the same tithi of both.
const isEkadasi = (t: number) => t === 10 || t === 25
const isDvadasi = (t: number) => t === 11 || t === 26
const isTrayodasi = (t: number) => t === 12 || t === 27
/** Daśamī or Navamī: before Ekādaśī. */
const beforeEkadasi = (t: number) => t === 8 || t === 9 || t === 23 || t === 24
const isFullOrNew = (t: number) => t === 14 || t === 29
const SUKLA_DVADASI = 11

const tithiAt = (jd: number) => Math.floor(elongation(jd) / 12)

/** 'YYYY-MM-DDTHH:MM' in the place's own clock. */
function localStamp(jd: number, place: Place): string {
  return fromJulianDay(jd + place.utcOffsetMinutes / 1440).toISOString().slice(0, 16)
}

function addDaysKey(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

function parts(key: string): [number, number, number] {
  const [y, m, d] = key.split('-').map(Number)
  return [y, m, d]
}

/** Signed difference of `angle(jd)` from `deg`, in (-180, 180]. */
function offset(angle: (jd: number) => number, jd: number, deg: number): number {
  let e = norm360(angle(jd) - deg)
  if (e > 180) e -= 360
  return e
}

/**
 * The instant `angle` next reaches `deg`, searching forward from `from`. Both
 * the elongation (12° a day) and the Moon's own longitude (13° a day) move
 * steadily forward, so a half-day scan finds the sign change and bisection
 * pins it to well under a second.
 */
function nextAngle(angle: (jd: number) => number, from: number, deg: number): number {
  let lo = from
  let hi = from
  for (let i = 0; i < 80; i++) {
    hi = from + (i + 1) * 0.5
    if (offset(angle, lo, deg) <= 0 && offset(angle, hi, deg) >= 0) break
    lo = hi
  }
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (offset(angle, lo, deg) * offset(angle, mid, deg) <= 0) hi = mid
    else lo = mid
  }
  return (lo + hi) / 2
}

/** The instant the elongation next reaches `deg`. */
export function nextCrossing(from: number, deg: number): number {
  return nextAngle(elongation, from, deg)
}

function skyFor(key: string, place: Place): Sky | null {
  const sunrise = sunriseJd(...parts(key), place)
  const sunset = sunsetJd(...parts(key), place)
  if (sunrise == null || sunset == null) return null
  return {
    key,
    sunrise,
    sunset,
    tithi: tithiAt(sunrise),
    tithiArun: tithiAt(sunrise - ARUNODAYA_MINUTES / 1440),
    tithiSet: tithiAt(sunset),
    naksatra: naksatraIndex(sunrise),
    mhd: null,
    fast: false,
    kind: null,
  }
}

/** GCal's `IsMhd58`: the four mahādvādaśīs a nakṣatra makes. */
function naksatraMahadvadasi(t: Sky, u: Sky): FastKind | null {
  if (t.naksatra !== u.naksatra) return null
  if (t.tithi >= 15) return null // Gaura pakṣa only.
  if (t.tithi === t.tithiSet) {
    if (t.naksatra === 6) return 'jaya'
    if (t.naksatra === 3) return 'jayanti'
    if (t.naksatra === 7) return 'papanasini'
    if (t.naksatra === 21) return 'vijaya'
    return null
  }
  return t.naksatra === 21 ? 'vijaya' : null
}

/** GCal's `NextNewFullIsVriddhi`: does Pūrṇimā or Amāvasyā touch two sunrises within the week? */
function fullOrNewTouchesTwo(days: Sky[], i: number): boolean {
  let prev = 100
  for (let k = 0; k < 8 && i + k < days.length; k++) {
    const t = days[i + k].tithi
    if (t === prev && isFullOrNew(t)) return true
    prev = t
  }
  return false
}

/**
 * The window for breaking the fast, GCal's `CalculateEParana`. `s` is the fast
 * day, `t` the morning after.
 */
function parana(s: Sky, t: Sky, place: Place): EkadasiEvent['parana'] {
  const sunrise = t.sunrise
  const third = sunrise + (t.sunset - t.sunrise) / 3
  // The tithi that holds at the parana day's sunrise.
  const tithiBeg = nextCrossing(sunrise - 1.25, t.tithi * 12)
  const tithiEnd = nextCrossing(sunrise, (t.tithi + 1) * 12)
  const quarter = tithiBeg + (tithiEnd - tithiBeg) / 4

  let from: number
  let to: number | null
  const kind = s.kind
  if (kind === 'unmilani' || kind === 'vyanjuli') {
    from = sunrise
    to = Math.min(tithiEnd, third)
  } else if (kind === 'trisprsa') {
    from = sunrise
    to = third
  } else if (kind === 'jayanti' || kind === 'vijaya' || kind === 'jaya' || kind === 'papanasini') {
    // The nakṣatra that held from midday on the fast day, and when it ends.
    const noon = nextNoon(s, place)
    const n = Math.floor((moonSidereal(noon) * 3) / 40)
    const naksEnd = nextAngle(moonSidereal, noon, ((n + 1) * 40) / 3)
    if (isDvadasi(t.tithi)) {
      if (naksEnd < tithiEnd) {
        from = naksEnd
        to = naksEnd < third ? Math.min(tithiEnd, third) : tithiEnd
      } else {
        from = sunrise
        to = Math.min(tithiEnd, third)
      }
    } else if (kind === 'jayanti' || kind === 'vijaya') {
      from = sunrise
      to = Math.min(naksEnd, third)
    } else {
      from = naksEnd
      to = naksEnd < third ? third : null
    }
  } else {
    to = Math.min(tithiEnd, third)
    from = Math.max(sunrise, quarter)
    // A fast kept on Dvādaśī is broken from sunrise, in Trayodaśī.
    if (isDvadasi(s.tithi)) from = sunrise
    if (from > to) to = null
  }
  return { from: localStamp(from, place), to: to == null ? null : localStamp(to, place) }
}

/** Local noon of a day, as a Julian Day. */
function nextNoon(day: Sky, place: Place): number {
  const [y, m, d] = parts(day.key)
  return Date.UTC(y, m - 1, d, 12) / 86_400_000 + 2440587.5 - place.utcOffsetMinutes / 1440
}

/**
 * Every Ekādaśī fast whose day falls in [fromYear, toYear], for one place.
 */
export function ekadasiBetween(fromYear: number, toYear: number, place: Place): EkadasiEvent[] {
  // A margin either side, so the rules can look a week ahead and a day back.
  const days: Sky[] = []
  for (let key = `${fromYear - 1}-12-01`; key <= `${toYear + 1}-01-31`; key = addDaysKey(key, 1)) {
    const sky = skyFor(key, place)
    if (sky) days.push(sky)
  }
  const n = days.length

  // Pass 1, GCal's MahadvadasiCalc.
  for (let i = 1; i < n - 1; i++) {
    const s = days[i - 1]
    const t = days[i]
    const u = days[i + 1]
    if (isDvadasi(s.tithi)) continue
    const naks = naksatraMahadvadasi(t, u)
    let mhd: FastKind | null = null
    if (t.tithi === SUKLA_DVADASI && t.tithiSet === SUKLA_DVADASI && naks) mhd = naks
    else if (isDvadasi(t.tithi)) {
      if (isDvadasi(u.tithi) && isEkadasi(s.tithi) && isEkadasi(s.tithiArun)) mhd = 'vyanjuli'
      else if (fullOrNewTouchesTwo(days, i)) mhd = 'paksavardhini'
      else if (beforeEkadasi(s.tithiArun)) mhd = 'dvadasi'
    }
    if (mhd) {
      t.mhd = mhd
      t.kind = mhd
      t.fast = true
    }
  }

  // Pass 2, GCal's EkadasiCalc, which also breaks each fast the next morning.
  const paranas = new Map<string, EkadasiEvent['parana']>()
  for (let i = 1; i < n - 1; i++) {
    const s = days[i - 1]
    const t = days[i]
    const u = days[i + 1]
    if (isEkadasi(t.tithi)) {
      if (beforeEkadasi(t.tithiArun)) {
        // Daśamī at arunodaya: this day is mixed, and not the fast.
        t.fast = false
        t.kind = null
      } else if (isEkadasi(s.tithi) && isEkadasi(s.tithiArun)) {
        t.fast = true
        t.kind = isTrayodasi(u.tithi) ? 'unmilani-trisprsa' : 'unmilani'
      } else if (isTrayodasi(u.tithi)) {
        t.fast = true
        t.kind = 'trisprsa'
      } else if (isEkadasi(u.tithi) || u.mhd !== null) {
        t.fast = false
        t.kind = null
      } else {
        t.fast = true
        t.kind = 'ekadasi'
      }
    }
    if (s.fast) {
      paranas.set(s.key, parana(s, t, place))
      t.fast = false
      t.mhd = null
    }
  }

  const out: EkadasiEvent[] = []
  for (const day of days) {
    if (!day.fast || !day.kind) continue
    const year = Number(day.key.slice(0, 4))
    if (year < fromYear || year > toYear) continue
    const paksha: Paksha = day.tithi < 15 ? 'sukla' : 'krsna'
    // The Ekādaśī this fast belongs to began within three days before it.
    const start = nextCrossing(day.sunrise - 3, paksha === 'sukla' ? 120 : 300)
    const end = nextCrossing(start + 0.1, paksha === 'sukla' ? 132 : 312)
    out.push({
      date: day.key,
      paksha,
      kind: day.kind,
      tithiStart: fromJulianDay(start).toISOString(),
      tithiEnd: fromJulianDay(end).toISOString(),
      mahadvadasi: mahadvadasiName(day.kind) !== null,
      parana: paranas.get(day.key) ?? null,
    })
  }
  return out
}
