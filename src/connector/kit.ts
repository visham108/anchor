import { z } from 'zod'
import type { Activity, Day } from '../lib/types'
import { addDays, formatDay, isDayKey } from '../lib/date'
import { isLocked } from '../lib/day'
import { windows } from '../lib/home'
import { resolveRange, type Range } from '../lib/insights/range'
import { fold } from '../lib/journal'
import { Refused, dayChange, type Access, type Database, type Note, type RecordView } from './record'

/** What the tools share: how one is written, and how dates, boxes and days are read and changed. */

/** The app's address, for links back into it. */
export const APP = 'https://visham108.github.io/anchor/'

export interface Ctx {
  db: Database
  access: Access
  /** Read afresh each time it is called: a change is always made to the day as it is now. */
  record: () => Promise<RecordView>
}

/**
 * What a tool takes. Rewriting a note needs reading it as well as writing;
 * looking back at changes and undoing them is for whoever may make them.
 */
export type Need = 'see_figures' | 'can_log' | 'read_journal' | 'can_set' | 'edit_notes' | 'any_change'

export function may(a: Access, need: Need | null): boolean {
  switch (need) {
    case null: return a.see_figures || a.read_journal
    case 'edit_notes': return a.can_log && a.read_journal
    case 'any_change': return a.can_log || a.can_set
    default: return a[need]
  }
}

export interface Tool {
  name: string
  title: string
  description: string
  needs: Need | null
  writes: boolean
  /** Doing it twice is the same as doing it once. */
  idempotent?: boolean
  /** Replaces words or choices, rather than adding to them. */
  replaces?: boolean
  input: z.ZodRawShape
  run: (args: never, ctx: Ctx) => Promise<unknown>
}

/** Something the person or the model can put right, said in words. */
export class Say extends Error {}

export function tool<S extends z.ZodRawShape>(t: Omit<Tool, 'input' | 'run'> & {
  input: S
  run: (args: z.infer<z.ZodObject<S>>, ctx: Ctx) => Promise<unknown>
}): Tool {
  return t as unknown as Tool
}

export const dateArg = z.string().optional().describe('The date as YYYY-MM-DD, or "today" or "yesterday". Today when left out.')
export const unlockArg = z.boolean().optional()
  .describe('Past days are locked. Set true only after the person has clearly asked to change that past day.')

export function dateOf(given: string | undefined, today: string): string {
  const s = (given ?? '').trim().toLowerCase()
  if (!s || s === 'today') return today
  if (s === 'yesterday') return addDays(today, -1)
  if (!isDayKey(s)) throw new Say(`"${given}" is not a date Anchor can read. Use YYYY-MM-DD, such as ${today}.`)
  return s
}

export const weekdayOf = (date: string) => formatDay(date, { weekday: 'long', day: undefined, month: undefined, year: undefined })

export function boxOf(given: string, activities: Activity[], offToo = false): Activity {
  const live = offToo ? activities : activities.filter((a) => a.enabled)
  const plain = (s: string) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim()
  const want = plain(given)
  const exact = live.find((a) => a.id === given || plain(a.id) === want || plain(a.name) === want)
  if (exact) return exact
  const near = want ? live.filter((a) => plain(a.name).includes(want)) : []
  if (near.length === 1) return near[0]!
  throw new Say(`${near.length ? `"${given}" could be more than one box` : `There is no box called "${given}"`}. The boxes are: ${live.map((a) => a.name).join(', ')}.`)
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

/** Reads the day, changes it, writes it; and again if it changed meanwhile. */
export async function changeDay(
  ctx: Ctx,
  given: string | undefined,
  opts: { unlock?: boolean; whateverTheLock?: boolean },
  change: (day: Day, r: RecordView) => Day,
) {
  for (let attempt = 0; ; attempt++) {
    const r = await ctx.record()
    const date = dateOf(given, r.today)
    if (date > r.today) throw new Say(`${date} has not come yet (today is ${r.today}), so there is nothing to record for it.`)
    const before = r.dayFor(date)
    if (!opts.whateverTheLock && !opts.unlock && isLocked(before, r.today)) {
      throw new Say(`${formatDay(date, { weekday: 'long' })} is locked, so nothing was changed. Ask the person whether they want this day changed. If they do, call again with change_locked_day set to true.`)
    }
    const after = change(before, r)
    const seen = r.seen(date)
    const diff = dayChange(before, after, seen == null)
    if (seen != null && !Object.keys(diff).length) return { r, date, before, after, saved: { saved: true, note: 'It was already so.' } }
    try {
      const undo_id = await ctx.db.saveDay(date, diff, seen)
      return { r, date, before, after, saved: { saved: true, undo_id } }
    } catch (e) {
      if (e instanceof Refused && e.status === 422) {
        throw new Say(`That would take off something already recorded on ${formatDay(date, { weekday: 'long' })} (${e.message}). On a past day an AI app can add and correct, but not remove. Nothing was changed. The person can remove it themselves in Anchor.`)
      }
      if (!(e instanceof Refused && e.status === 409) || attempt >= 2) throw e
    }
  }
}

export const noteOut = (n: Note, whole: boolean) => ({
  id: n.id,
  date: n.date,
  title: n.title || null,
  [whole ? 'text' : 'excerpt']: whole || n.body.length <= 400 ? n.body : `${n.body.slice(0, 400)}…`,
  tags: n.tags,
  ...(n.mood ? { mood_out_of_5: n.mood } : {}),
  ...(n.pinned ? { pinned: true } : {}),
  ...(n.place ? { place: n.place } : {}),
  ...(n.attachments ? { attachments: n.attachments } : {}),
  link: `${APP}#/journal/${n.id}`,
})

export const round = (n: number) => Math.round(n)

export function windowOf(days: number | undefined, from: string | undefined, to: string | undefined, today: string): { now: Range; before: Range } {
  if (!from && !to) {
    const n = days ?? 7
    if (n === 7 || n === 30 || n === 90) return windows(today, n)
    return windowOf(undefined, addDays(today, -n), today, today)
  }
  const a = dateOf(from ?? addDays(dateOf(to, today), -6), today)
  const b = dateOf(to, today)
  if (a > b) throw new Say(`The period runs backwards: it starts ${a} and ends ${b}.`)
  const now = resolveRange('custom', today, { from: a, to: b })
  // The same number of days just before, to compare with.
  let n = 0
  for (let d = now.from; d <= now.to && n < 800; d = addDays(d, 1)) if (d !== today) n++
  return { now, before: { preset: 'custom', from: addDays(now.from, -Math.max(1, n)), to: addDays(now.from, -1), label: 'the stretch before' } }
}
