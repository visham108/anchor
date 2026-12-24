import type { Activity, Config, Day } from '../types'
import { hm } from '../date'
import { plural } from '../plural'
import { boxLedgers, catchUpPlan, pickBoxes, type PlanItem } from './catchup'
import { PRESETS, resolveRange, type Range, type RangePreset } from './range'

/**
 * How the person has set their catching up, kept on this device. The Catch up
 * lens writes it and Today reads it, so the two always show the same plan.
 */

const KEY = 'anchor.catchup'

export type PerDay = '15' | '30' | '45' | '60'
export const PER_DAY: Array<{ value: PerDay; label: string }> = [
  { value: '15', label: '15m' },
  { value: '30', label: '30m' },
  { value: '45', label: '45m' },
  { value: '60', label: '1h' },
]

export interface CatchUpChoice {
  perDay: PerDay
  /** Boxes switched in or out by hand; the rest follow the usual pick. */
  put: Record<string, boolean>
  /** The range the plan was last looked at over. */
  over: { preset: RangePreset; from?: string; to?: string }
}

export function readChoice(raw: string | null): CatchUpChoice {
  let kept: Partial<CatchUpChoice> = {}
  try {
    kept = (JSON.parse(raw ?? '{}') ?? {}) as Partial<CatchUpChoice>
  } catch {
    /* a corrupt store is not worth an error */
  }
  const over = kept.over && PRESETS.some((p) => p.value === kept.over!.preset) ? kept.over : { preset: '7' as const }
  return {
    perDay: PER_DAY.some((p) => p.value === kept.perDay) ? kept.perDay! : '30',
    put: kept.put && typeof kept.put === 'object' ? kept.put : {},
    over,
  }
}

export function keptChoice(): CatchUpChoice {
  try {
    return readChoice(localStorage.getItem(KEY))
  } catch {
    return readChoice(null)
  }
}

export function keepChoice(c: CatchUpChoice): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(c))
  } catch {
    /* nothing to do if the browser will not keep it */
  }
}

/** A range as the choice keeps it: rolling ones by name, so they move with the day. */
export function overOf(range: Range): CatchUpChoice['over'] {
  return range.preset === 'custom' ? { preset: 'custom', from: range.from, to: range.to } : { preset: range.preset }
}

/** The address of the Catch up lens over the range the plan was made from. */
export function planLink({ over }: CatchUpChoice): string {
  const dates = over.preset === 'custom' && over.from && over.to ? `&from=${over.from}&to=${over.to}` : ''
  return `/insights?lens=catchup&over=${over.preset}${dates}`
}

export interface TodaysExtras {
  /** How the range reads: "the last 7 days". */
  from: string
  items: PlanItem[]
}

/** What today's part of the plan asks for on top of the minimums. */
export function todaysExtras(
  activities: Activity[],
  stored: Record<string, Day>,
  dayFor: (date: string) => Day,
  config: Config,
  today: string,
  choice: CatchUpChoice,
): TodaysExtras {
  const earliest = Object.keys(stored).sort()[0]
  const range = resolveRange(choice.over.preset, today, choice.over, earliest)
  const chosen = pickBoxes(boxLedgers(activities, stored, dayFor, config, range, today), choice.put)
  return { from: range.label, items: catchUpPlan(chosen, dayFor, config, today, Number(choice.perDay)).days[0]?.items ?? [] }
}

/** Japa's extra in rounds, everything else in time. */
export function extraWord(id: string, extra: number, perRound: number): string {
  return id === 'japa' && perRound > 0 ? plural(Math.round(extra / perRound), 'round') : hm(extra)
}

/** What is left of an extra once the minimum is met: time beyond it comes off. */
export function extraLeft(i: Pick<PlanItem, 'extra' | 'minimum' | 'soFar'>): number {
  return Math.max(0, i.extra - Math.max(0, i.soFar - i.minimum))
}
