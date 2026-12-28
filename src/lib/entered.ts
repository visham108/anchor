import type { Day } from './types'
import { addDays, keysBetween } from './date'

/**
 * Past days not marked as entered, oldest first: those with nothing recorded
 * too. Counted from the first day ever marked, so someone who has never used
 * the mark is not chased for the days before they did.
 *
 * The daily reminder counts by the same rule in the database
 * (`private.unmarked_days` in supabase/migrations), and a test holds the two
 * together.
 */
export function unmarkedDays(stored: Record<string, Day>, today: string): string[] {
  let first: string | null = null
  for (const [date, day] of Object.entries(stored)) {
    if (day.entered && (!first || date < first)) first = date
  }
  if (!first) return []
  return keysBetween(first, addDays(today, -1)).filter((d) => !stored[d]?.entered)
}
