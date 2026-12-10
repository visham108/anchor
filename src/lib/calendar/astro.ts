/**
 * Solar and lunar positions, and sunrise, to the accuracy a tithi calendar
 * needs. Follows Meeus, *Astronomical Algorithms*: chapter 25 for the Sun
 * (±0.01°) and chapter 47 for the Moon (±0.03° with the terms kept here).
 *
 * A tithi boundary moves roughly 0.5° an hour, so ±0.03° is about four
 * minutes — far inside the margin that decides which sunrise a tithi covers.
 */

const RAD = Math.PI / 180
const sin = (deg: number) => Math.sin(deg * RAD)
const cos = (deg: number) => Math.cos(deg * RAD)

export function norm360(x: number): number {
  return ((x % 360) + 360) % 360
}

/** Julian Day for a UTC instant. */
export function toJulianDay(date: Date): number {
  return date.getTime() / 86_400_000 + 2440587.5
}

export function fromJulianDay(jd: number): Date {
  return new Date((jd - 2440587.5) * 86_400_000)
}

/** Julian centuries since J2000.0. */
function centuries(jd: number): number {
  return (jd - 2451545) / 36525
}

/** Apparent geocentric longitude of the Sun, in degrees. */
export function sunLongitude(jd: number): number {
  const T = centuries(jd)
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T
  const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T
  const C =
    (1.914602 - 0.004817 * T - 0.000014 * T * T) * sin(M) +
    (0.019993 - 0.000101 * T) * sin(2 * M) +
    0.000289 * sin(3 * M)
  const trueLong = L0 + C
  const omega = 125.04 - 1934.136 * T
  return norm360(trueLong - 0.00569 - 0.00478 * sin(omega))
}

/** Meeus table 47.A, the periodic terms for the Moon's longitude. */
const MOON_TERMS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0, 0, 1, 0, 6288774], [2, 0, -1, 0, 1274027], [2, 0, 0, 0, 658314],
  [0, 0, 2, 0, 213618], [0, 1, 0, 0, -185116], [0, 0, 0, 2, -114332],
  [2, 0, -2, 0, 58793], [2, -1, -1, 0, 57066], [2, 0, 1, 0, 53322],
  [2, -1, 0, 0, 45758], [0, 1, -1, 0, -40923], [1, 0, 0, 0, -34720],
  [0, 1, 1, 0, -30383], [2, 0, 0, -2, 15327], [0, 0, 1, 2, -12528],
  [0, 0, 1, -2, 10980], [4, 0, -1, 0, 10675], [0, 0, 3, 0, 10034],
  [4, 0, -2, 0, 8548], [2, 1, -1, 0, -7888], [2, 1, 0, 0, -6766],
  [1, 0, -1, 0, -5163], [1, 1, 0, 0, 4987], [2, -1, 1, 0, 4036],
  [2, 0, 2, 0, 3994], [4, 0, 0, 0, 3861], [2, 0, -3, 0, 3665],
  [0, 1, -2, 0, -2689], [2, 0, -1, 2, -2602], [2, -1, -2, 0, 2390],
  [1, 0, 1, 0, -2348], [2, -2, 0, 0, 2236], [0, 1, 2, 0, -2120],
  [0, 2, 0, 0, -2069], [2, -2, -1, 0, 2048], [2, 0, 1, -2, -1773],
  [2, 0, 0, 2, -1595], [4, -1, -1, 0, 1215], [0, 0, 2, 2, -1110],
  [3, 0, -1, 0, -892], [2, 1, 1, 0, -810], [4, -1, -2, 0, 759],
  [0, 2, -1, 0, -713], [2, 2, -1, 0, -700], [2, 1, -2, 0, 691],
  [2, -1, 0, -2, 596], [4, 0, 1, 0, 549], [0, 0, 4, 0, 537],
  [4, -1, 0, 0, 520], [1, 0, -2, 0, -487], [2, 1, 0, -2, -399],
  [0, 0, 2, -2, -381], [1, 1, 1, 0, 351], [3, 0, -2, 0, -340],
  [4, 0, -3, 0, 330], [2, -1, 2, 0, 327], [0, 2, 1, 0, -323],
  [1, 1, -1, 0, 299], [2, 0, 3, 0, 294],
]

/** Apparent geocentric longitude of the Moon, in degrees. */
export function moonLongitude(jd: number): number {
  const T = centuries(jd)
  const T2 = T * T
  const T3 = T2 * T
  const T4 = T3 * T

  // Moon's mean longitude, mean elongation, Sun's mean anomaly,
  // Moon's mean anomaly, and argument of latitude.
  const Lp = 218.3164477 + 481267.88123421 * T - 0.0015786 * T2 + T3 / 538841 - T4 / 65194000
  const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T2 + T3 / 545868 - T4 / 113065000
  const M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T2 + T3 / 24490000
  const Mp = 134.9633964 + 477198.8675055 * T + 0.0087414 * T2 + T3 / 69699 - T4 / 14712000
  const F = 93.272095 + 483202.0175233 * T - 0.0036539 * T2 - T3 / 3526000 + T4 / 863310000

  // Eccentricity of Earth's orbit, applied to terms involving the Sun.
  const E = 1 - 0.002516 * T - 0.0000074 * T2

  let sum = 0
  for (const [d, m, mp, f, coeff] of MOON_TERMS) {
    const arg = d * D + m * M + mp * Mp + f * F
    let c = coeff
    if (m === 1 || m === -1) c *= E
    else if (m === 2 || m === -2) c *= E * E
    sum += c * sin(arg)
  }

  const A1 = 119.75 + 131.849 * T
  const A2 = 53.09 + 479264.29 * T
  sum += 3958 * sin(A1) + 1962 * sin(Lp - F) + 318 * sin(A2)

  const omega = 125.04 - 1934.136 * T
  return norm360(Lp + sum / 1_000_000 - 0.00478 * sin(omega))
}

/** Elongation of Moon from Sun, 0–360°. Tithi is this divided by 12. */
export function elongation(jd: number): number {
  return norm360(moonLongitude(jd) - sunLongitude(jd))
}

/**
 * Lahiri ayanāṁśa, by the formula GCal uses, so that nakṣatras fall where the
 * ISKCON calendar puts them.
 */
export function ayanamsa(jd: number): number {
  const t = centuries(jd)
  return 23.85305555555 + ((5028.796195 - 1.1054348 * t) * t) / 3600
}

/** The Moon's sidereal longitude, 0–360°. A nakṣatra is 13°20′ of it. */
export function moonSidereal(jd: number): number {
  return norm360(moonLongitude(jd) - ayanamsa(jd))
}

/** Nakṣatra index 0–26: 0 is Aśvinī, 3 Rohiṇī, 6 Punarvasu, 7 Puṣya, 21 Śravaṇa. */
export function naksatraIndex(jd: number): number {
  return Math.floor((moonSidereal(jd) * 3) / 40)
}

/** Tithi index 0–29: 0–14 are śukla pakṣa, 15–29 kṛṣṇa pakṣa. */
export function tithiIndex(jd: number): number {
  return Math.floor(elongation(jd) / 12)
}

export interface Place {
  name: string
  slug: string
  latitude: number
  longitude: number
  /** Offset from UTC in minutes, e.g. 330 for IST. */
  utcOffsetMinutes: number
}

export const PLACES: Record<string, Place> = {
  'new-delhi': { name: 'New Delhi', slug: 'new-delhi', latitude: 28.6139, longitude: 77.209, utcOffsetMinutes: 330 },
  mumbai: { name: 'Mumbai', slug: 'mumbai', latitude: 19.076, longitude: 72.8777, utcOffsetMinutes: 330 },
  vrindavan: { name: 'Vrindavan', slug: 'vrindavan', latitude: 27.5806, longitude: 77.7006, utcOffsetMinutes: 330 },
  mayapur: { name: 'Māyāpur', slug: 'mayapur', latitude: 23.4249, longitude: 88.3903, utcOffsetMinutes: 330 },
}

/**
 * Sunrise as a Julian Day, for the local calendar date given.
 * NOAA's solar position equations, with the standard -0.833° horizon for
 * refraction and the Sun's semi-diameter. Returns null above the Arctic and
 * Antarctic circles on days with no sunrise.
 */
export function sunriseJd(year: number, month: number, dayOfMonth: number, place: Place): number | null {
  return sunEventJd(year, month, dayOfMonth, place, true)
}

/** Sunset as a Julian Day, by the same equations and horizon as sunrise. */
export function sunsetJd(year: number, month: number, dayOfMonth: number, place: Place): number | null {
  return sunEventJd(year, month, dayOfMonth, place, false)
}

function sunEventJd(year: number, month: number, dayOfMonth: number, place: Place, rising: boolean): number | null {
  // Julian day of local midnight, as UT.
  const utcMidnight = Date.UTC(year, month - 1, dayOfMonth) - place.utcOffsetMinutes * 60_000
  const jdMidnight = utcMidnight / 86_400_000 + 2440587.5

  // One iteration from local noon is enough at this accuracy; two to be safe.
  let jd = jdMidnight + 0.5
  for (let i = 0; i < 3; i++) {
    const T = centuries(jd)
    const lambda = sunLongitude(jd)
    const epsilon = 23.439291 - 0.0130042 * T
    const decl = Math.asin(sin(epsilon) * sin(lambda)) / RAD

    const cosH =
      (sin(-0.833) - sin(place.latitude) * sin(decl)) / (cos(place.latitude) * cos(decl))
    if (cosH > 1 || cosH < -1) return null
    const H = Math.acos(cosH) / RAD

    // Equation of time, in degrees.
    const L0 = norm360(280.46646 + 36000.76983 * T)
    const M = 357.52911 + 35999.05029 * T
    const e = 0.016708634 - 0.000042037 * T
    const y = Math.tan(((epsilon / 2) * RAD)) ** 2
    const eqTime =
      (4 *
        (y * Math.sin(2 * L0 * RAD) -
          2 * e * Math.sin(M * RAD) +
          4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD) -
          0.5 * y * y * Math.sin(4 * L0 * RAD) -
          1.25 * e * e * Math.sin(2 * M * RAD))) /
      RAD /
      4

    // Minutes after local midnight, in the place's own clock.
    const minutes = 720 - 4 * (place.longitude + (rising ? H : -H)) - eqTime * 4 + place.utcOffsetMinutes
    jd = jdMidnight + minutes / 1440
  }
  return jd
}
