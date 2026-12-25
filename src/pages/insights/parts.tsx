import { DataTable, Figure } from '../../components/charts'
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

export function daysWord(n: number): string {
  return `${n} ${n === 1 ? 'day' : 'days'}`
}

export function ago(n: number): string {
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`
}

export const pc = (v: number | null) => (v == null ? '—' : `${Math.round(v)}%`)

/** One box: its name, a bar on a scale shared with its neighbours, its day and its share. */
export function BoxBar({ a, v, top, share }: { a: Pick<Activity, 'name' | 'category'>; v: number; top: number; share: number }) {
  return (
    <div className="bx" title={`${a.name}: ${hm(v)} a recorded day`}>
      <span className="nm">{a.name}</span>
      <span className="bt"><i style={{ width: `${(v / top) * 100}%`, background: `var(--${a.category})` }} /></span>
      <span className="v">{hm(v)}</span>
      <span className="pc">{share}%</span>
    </div>
  )
}

/**
 * Habits: each box done at all, its rate, its usual amount and its runs, the
 * longest-untouched first. Shared by the Sādhana view, for the spiritual
 * boxes, and the Day view, for the rest.
 */
export function HabitsFigure({ habits, from, rangeLabel, what }: { habits: Habit[]; from: string; rangeLabel: string; what: string }) {
  const used = habits.filter((h) => h.since)
  const unused = habits.filter((h) => !h.since)
  const slipping = used
    .filter((h) => h.daysSince != null && h.daysSince >= 3)
    .sort((a, b) => (b.daysSince ?? 0) - (a.daysSince ?? 0))
  const order = used.slice().sort((a, b) => (b.daysSince ?? 0) - (a.daysSince ?? 0) || (b.perWeek ?? 0) - (a.perWeek ?? 0))
  if (!habits.length) return null
  return (
    <Figure
      wide
      title={slipping.length ? `${slipping[0]!.activity.name} has not been touched in ${slipping[0]!.daysSince} days` : used.length ? `Every ${what} in use was touched in the last two days` : `No ${what} was used in ${rangeLabel}`}
      note="A habit here is a box done at all, not done to its minimum. A rest day does not break a run; a day without it when it was asked for does. Rates count from the day each box began."
      table={
        <DataTable
          columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'w', label: 'A week' }, { key: 'u', label: 'Usually' }, { key: 'r', label: 'Running' }, { key: 'l', label: 'Longest' }, { key: 'd', label: 'Last done' }]}
          rows={order.map((h) => ({
            b: h.activity.name,
            w: h.perWeek == null ? '—' : `${h.perWeek.toFixed(1)} days`,
            u: h.usual == null ? '—' : hm(h.usual),
            r: daysWord(h.current),
            l: daysWord(h.longest),
            d: h.daysSince == null ? '—' : ago(h.daysSince),
          }))}
        />
      }
    >
      <div className="habits">
        {order.map((h) => <HabitRow key={h.activity.id} h={h} from={from} />)}
      </div>
      {unused.length > 0 && (
        <p className="cap later">Not used in {rangeLabel}: {unused.map((h) => h.activity.name).join(', ')}.</p>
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
