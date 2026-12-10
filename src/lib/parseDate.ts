import { addDays, daysBetween, isDayKey, toKey } from './date'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * Reads a date the way a person types one: a key, a day and month, a word, or
 * a negative number of days. Returns null when it is not a date at all.
 */
export function parseDate(input: string, today: string): string | null {
  const q = input.trim().toLowerCase()
  if (!q) return null
  // isDayKey narrows to string, which would leave `q` as never below; the
  // widening keeps the rest of the parser readable.
  const typed: unknown = q
  if (isDayKey(typed)) return typed
  if (q === 'today') return today
  if (q === 'yesterday') return addDays(today, -1)
  if (q === 'tomorrow') return addDays(today, 1)

  const relative = /^([+-]\d{1,4})\s*(d|days?)?$/.exec(q)
  if (relative) return addDays(today, Number(relative[1]))

  // "4 dec", "dec 4", either with an optional year.
  const words = q.replace(/[,]/g, ' ').split(/\s+/).filter(Boolean)
  let day: number | null = null
  let month: number | null = null
  let year: number | null = null
  for (const w of words) {
    const m = MONTHS.findIndex((name) => w.startsWith(name) && w.length >= 3)
    if (m !== -1 && month == null) {
      month = m
      continue
    }
    const n = Number(w.replace(/(st|nd|rd|th)$/, ''))
    if (!Number.isFinite(n)) return null
    if (n >= 1000) year = n
    else if (day == null) day = n
    else return null
  }
  if (month == null || day == null || day < 1 || day > 31) return null
  if (year != null) return exact(year, month, day)
  // With no year, take whichever of this year's and last year's is nearer
  // today: in early January "28 dec" is last week, not next December, while
  // on 1 December "4 dec" is still this week.
  const thisYear = Number(today.slice(0, 4))
  const now = exact(thisYear, month, day)
  const before = exact(thisYear - 1, month, day)
  if (!now || !before) return now ?? before
  return Math.abs(daysBetween(today, now)) <= Math.abs(daysBetween(before, today)) ? now : before
}

/** The key for a calendar date, or null when it does not exist (31 Feb). */
function exact(y: number, month: number, day: number): string | null {
  const d = new Date(y, month, day)
  if (d.getMonth() !== month || d.getDate() !== day) return null
  return toKey(d)
}
