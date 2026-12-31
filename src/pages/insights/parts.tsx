import { useState, type ReactNode } from 'react'
import { Figure } from '../../components/charts'
import { Reveal } from '../../components/ui'
import { formatDay, hm } from '../../lib/date'
import type { Activity } from '../../lib/types'
import type { Habit } from '../../lib/insights/routine'

/** Pieces the Insights views share. */

/** Everything outside sādhana — work, family, body and projects — has this one name wherever it is shown. */
export const THE_REST = 'The rest'

/**
 * Nothing to count in the range. When today alone has something in it, that
 * is said: today is never counted until it is over, so it is not nothing.
 */
export function NothingYet({ label, todayOnly }: { label: string; todayOnly: boolean }) {
  return (
    <p className="empty wide">
      {todayOnly
        ? 'Only today holds anything here so far, and a day is counted once it is over. Try a wider range, or come back tomorrow.'
        : `Nothing was recorded in ${label}. Try a wider range.`}
    </p>
  )
}

/** "+25m", "−1h 10m": a change in time, with its sign. */
export function signed(m: number): string {
  const r = Math.round(m)
  return r === 0 ? 'no change' : `${r > 0 ? '+' : '−'}${hm(Math.abs(r))}`
}

const OPEN_KEY = 'anchor.insights.open'

function openChapters(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/**
 * A chapter of a long view, folded to its name and what it found. One opened
 * is remembered on this device, so what is read often stays open.
 */
export function Chapter({ id, name, finding, children }: { id: string; name: string; finding: string; children: ReactNode }) {
  const [open] = useState(() => openChapters().includes(id))
  const keep = (now: boolean) => {
    const rest = openChapters().filter((x) => x !== id)
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(now ? [...rest, id] : rest))
    } catch {
      /* it still opens; it is only not remembered */
    }
  }
  return (
    <Reveal
      className="wide tray chap"
      open={open}
      onPress={keep}
      summary={<><h2>{name}</h2>{' '}<span className="finding">{finding}</span></>}
    >
      <div className="ins inner">{children}</div>
    </Reveal>
  )
}

export function ago(n: number): string {
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`
}

export const pc = (v: number | null) => (v == null ? '—' : `${Math.round(v)}%`)

/** One box: its name, a bar on a scale shared with its neighbours, its day and its share. */
export function BoxBar({ a, v, top, share }: { a: Pick<Activity, 'name' | 'category'>; v: number; top: number; share: number }) {
  return (
    <div className="bx" title={`${a.name}: ${hm(v)} a day`}>
      <span className="nm">{a.name}</span>
      <span className="bt"><i style={{ width: `${(v / top) * 100}%`, background: `var(--${a.category})` }} /></span>
      <span className="v">{hm(v)}</span>
      <span className="pc">{share}%</span>
    </div>
  )
}

/** The spiritual boxes, or the rest, gone quiet for three days or more, longest first. */
function quiet(habits: Habit[]): Habit[] {
  return habits
    .filter((h) => h.daysSince != null && h.daysSince >= 3)
    .sort((a, b) => (b.daysSince ?? 0) - (a.daysSince ?? 0))
}

export function habitsTitle(habits: Habit[], rangeLabel: string, what: string): string {
  const slipping = quiet(habits)
  if (slipping.length) return `${slipping[0]!.activity.name} has not been touched in ${slipping[0]!.daysSince} days`
  return habits.some((h) => h.since) ? `Every ${what} in use was touched in the last two days` : `No ${what} was used in ${rangeLabel}`
}

/**
 * Habits: what has gone quiet, said in a line; each box's rate, usual amount
 * and runs fold under it, the longest-untouched first. Shared by the Sādhana view, for the spiritual
 * boxes, and the Day view, for the rest.
 */
export function HabitsFigure({ habits, from, rangeLabel, what }: { habits: Habit[]; from: string; rangeLabel: string; what: string }) {
  const used = habits.filter((h) => h.since)
  // One used before the range is named above, with how long ago; these were never used at all.
  const unused = habits.filter((h) => !h.since && h.lastDone == null)
  const slipping = quiet(habits)
  const order = used.slice().sort((a, b) => (b.daysSince ?? 0) - (a.daysSince ?? 0) || (b.perWeek ?? 0) - (a.perWeek ?? 0))
  if (!habits.length) return null
  return (
    <Figure
      wide
      title={habitsTitle(habits, rangeLabel, what)}
      note="A habit here is a box done at all, not done to its minimum. A rest day does not break a run; a day without it when it was asked for does. Rates count from the day each box began in the range; runs are read over the whole record."
      tableLabel="Show each habit"
      table={used.length > 0 && (
        <div className="habits">
          {order.map((h) => <HabitRow key={h.activity.id} h={h} from={from} />)}
        </div>
      )}
    >
      {slipping.length > 1 && (
        <p className="cap later">Quiet for three days or more: {slipping.slice(1).map((h) => `${h.activity.name}, ${h.daysSince} days`).join('; ')}.</p>
      )}
      {unused.length > 0 && (
        <p className="cap later">Not used yet: {unused.map((h) => h.activity.name).join(', ')}.</p>
      )}
    </Figure>
  )
}

function HabitRow({ h, from }: { h: Habit; from: string }) {
  const late = h.daysSince != null && h.daysSince >= 3
  return (
    <div className={late ? 'hb late' : 'hb'}>
      <span className="nm">
        <span className="dot" style={{ background: `var(--${h.activity.category})` }} />
        <span>
          {h.activity.name}
          {h.since && h.since > from && <small>since {formatDay(h.since, { year: undefined })}</small>}
        </span>
      </span>
      <span><b>{h.perWeek == null ? '—' : h.perWeek.toFixed(1)}</b><small>days a week</small></span>
      <span><b>{h.usual == null ? '—' : hm(h.usual)}</b><small>usually</small></span>
      <span><b>{h.current}</b><small>running, longest {h.longest}</small></span>
      <span className="last"><b>{h.daysSince == null ? '—' : ago(h.daysSince)}</b><small>last done</small></span>
    </div>
  )
}

/** A count as it is, an average of counts to one place. */
export const oneDecimal = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
