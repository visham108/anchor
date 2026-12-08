/**
 * Date helpers. Every "day key" is 'YYYY-MM-DD' in the user's own timezone,
 * never UTC — the old Sādhana app used UTC, which shifts day boundaries for an
 * IST user and mis-attributes late-evening entries.
 */

const KEY = /^\d{4}-\d{2}-\d{2}$/

export function isDayKey(k: unknown): k is string {
  if (typeof k !== 'string' || !KEY.test(k)) return false
  const d = fromKey(k)
  return !Number.isNaN(d.getTime()) && toKey(d) === k
}

/** Local-midnight Date for a day key. */
export function fromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

/** Day key for a Date, read in local time. */
export function toKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function todayKey(now: Date = new Date()): string {
  return toKey(now)
}

/** Adds whole days to a key, crossing month and DST boundaries safely. */
export function addDays(key: string, n: number): string {
  const d = fromKey(key)
  d.setDate(d.getDate() + n)
  return toKey(d)
}

/** Whole days from `a` to `b`, DST-safe (compares calendar dates, not ms). */
export function daysBetween(a: string, b: string): number {
  const x = fromKey(a)
  const y = fromKey(b)
  const ux = Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())
  const uy = Date.UTC(y.getFullYear(), y.getMonth(), y.getDate())
  return Math.round((uy - ux) / 86_400_000)
}

/** Inclusive list of day keys from `from` to `to`. */
export function keysBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k)
  return out
}

/** 0 = Sunday, matching Date#getDay and the offDays config. */
export function weekday(key: string): number {
  return fromKey(key).getDay()
}

/** Monday-start week key, used by the weekly trend charts. */
export function weekStart(key: string): string {
  const d = fromKey(key)
  const shift = (d.getDay() + 6) % 7
  return addDays(key, -shift)
}

export function monthStart(key: string): string {
  return `${key.slice(0, 7)}-01`
}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isTime(t: unknown): t is string {
  return typeof t === 'string' && TIME.test(t)
}

/** 'HH:MM' → minutes past midnight, or null if malformed. */
export function toMinutes(t: string | null | undefined): number | null {
  if (!isTime(t)) return null
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export function fromMinutes(total: number): string {
  const t = ((Math.round(total) % 1440) + 1440) % 1440
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(Math.floor(t / 60))}:${p(t % 60)}`
}

/**
 * Renders minutes the way both reference apps do: `2h 08m`, `45m`, `0m`.
 */
export function hm(mins: number): string {
  const n = Math.max(0, Math.round(mins))
  const h = Math.floor(n / 60)
  const m = n % 60
  if (!h) return `${m}m`
  return `${h}h ${String(m).padStart(2, '0')}m`
}

/** Long form for prose: `2 hours 8 minutes`. */
export function hmLong(mins: number): string {
  const n = Math.max(0, Math.round(mins))
  const h = Math.floor(n / 60)
  const m = n % 60
  const parts: string[] = []
  if (h) parts.push(`${h} hour${h === 1 ? '' : 's'}`)
  if (m || !h) parts.push(`${m} minute${m === 1 ? '' : 's'}`)
  return parts.join(' ')
}

export function formatDay(key: string, opts: Intl.DateTimeFormatOptions = {}): string {
  return fromKey(key).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...opts })
}

export function formatDayLong(key: string): string {
  return fromKey(key).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })
}

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
