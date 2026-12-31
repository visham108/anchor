import { addDays, formatDay, fromKey, hm, weekStart } from '../lib/date'
import { type GymDay, type GymMark } from '../lib/insights/gym'
import { plural } from '../lib/plural'

/** What each mark is called, in the key, in a cell's title and in tables. */
export const MARK_NAME: Record<GymMark | 'bonus', string> = {
  trained: 'Trained',
  bonus: 'Trained on a rest day',
  rest: 'Rest day',
  missed: 'Missed',
  open: 'Today, still open',
  before: 'Before the gym was kept',
}

const kindOf = (g: GymDay): GymMark | 'bonus' => (g.mark === 'trained' && g.rest ? 'bonus' : g.mark)

const said = (g: GymDay) => {
  const k = kindOf(g)
  const name = formatDay(g.date, { weekday: 'short', year: undefined })
  return `${name}: ${MARK_NAME[k]}${g.minutes > 0 ? `, ${hm(g.minutes)}` : ''}`
}

/** The key under a calendar or a strip: only the marks it holds. */
export function GymKey({ days }: { days: GymDay[] }) {
  const seen = new Set(days.map(kindOf))
  const order: Array<GymMark | 'bonus'> = ['trained', 'bonus', 'rest', 'missed', 'open']
  return (
    <p className="gymKey" aria-hidden="true">
      {order.filter((k) => seen.has(k)).map((k) => (
        <span key={k}><i className={`gc ${k}`} />{MARK_NAME[k]}</span>
      ))}
    </p>
  )
}

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** A long calendar that scrolls opens on its latest weeks. */
const toEnd = (el: HTMLDivElement | null) => {
  if (el) el.scrollLeft = el.scrollWidth
}

/**
 * The days as a calendar, Monday first. Up to fourteen weeks read down the
 * page, a week to a row; longer stretches turn on their side, a week to a
 * column, so a year still fits a phone. A rest day never reads as a miss:
 * it is an outline, a miss is a grey square, and training is the full colour.
 */
export function GymCalendar({ days, summary }: { days: GymDay[]; summary: string }) {
  // Weeks wholly before the gym was first kept are left off, not drawn blank.
  const start = days.find((g) => g.mark !== 'before')
  if (!start) return null
  const byDate = new Map(days.map((g) => [g.date, g]))
  const first = weekStart(start.date)
  const last = days[days.length - 1]!.date
  const weeks: string[] = []
  for (let w = first; w <= last; w = addDays(w, 7)) weeks.push(w)
  const shown = weeks.slice(-53)
  const tall = shown.length <= 14

  const cells = shown.flatMap((w, wi) =>
    DOW.map((_, di) => {
      const date = addDays(w, di)
      const g = byDate.get(date)
      const style = tall ? { gridRow: wi + 2, gridColumn: di + 2 } : { gridRow: di + 2, gridColumn: wi + 2 }
      if (!g || g.mark === 'before') return <span key={date} className="gc none" style={style} />
      return <i key={date} className={`gc ${kindOf(g)}`} style={style} title={said(g)} />
    }),
  )

  // In a tall calendar each row is a week, named by its Monday; on its side a
  // column is a week, and the month is named where it changes.
  const heads = tall
    ? [
        ...DOW.map((d, i) => <span key={`d${d}`} className="gl dw" style={{ gridRow: 1, gridColumn: i + 2 }}>{d}</span>),
        ...shown.map((w, i) => (
          <span key={`w${w}`} className="gl wk" style={{ gridRow: i + 2, gridColumn: 1 }}>{formatDay(w, { year: undefined })}</span>
        )),
      ]
    : [
        // Every other day is named; the rest hold their place, so no week shows beside the letters.
        ...DOW.map((d, i) => (
          <span key={`d${d}`} className="gl dw" style={{ gridRow: i + 2, gridColumn: 1 }}>{i % 2 === 0 ? d.slice(0, 1) : ''}</span>
        )),
        ...shown.map((w, i) => {
          // A month is named over the week that holds its first day, and the first week names its own.
          const firstIn = (week: string) => [0, 1, 2, 3, 4, 5, 6].map((k) => addDays(week, k)).find((d) => d.endsWith('-01') && d <= last)
          const firstOf = firstIn(w)
          // The first week names its month only if no new month starts close enough to crowd it.
          const crowded = shown.slice(1, 3).some((x) => firstIn(x))
          const at = firstOf ?? (i === 0 && !crowded ? w : null)
          if (!at) return null
          return (
            <span key={`m${w}`} className="gl mo" style={{ gridRow: 1, gridColumn: `${i + 2} / span ${Math.min(4, shown.length - i)}` }}>
              {fromKey(at).toLocaleDateString('en-IN', { month: 'short' })}
            </span>
          )
        }),
      ]

  // A calendar of another length is a new one: with motion reduced, one kept and
  // widened would still be narrow at the moment it is moved to its end.
  return (
    <div key={shown.length} className={`gymCal ${tall ? 'tall' : 'wide'}`} ref={tall ? undefined : toEnd}>
      <div className="gcg" role="img" aria-label={summary} style={tall ? undefined : { gridTemplateColumns: `max-content repeat(${shown.length}, minmax(0, 22px))`, minWidth: `${shown.length * 13 + 24}px` }}>
        {heads}
        {cells}
      </div>
    </div>
  )
}

/** One mark per day, in a row (three rows for ninety days): the stretch at a glance, for Home. */
export function GymStrip({ days, summary }: { days: GymDay[]; summary: string }) {
  const across = days.length <= 31 ? days.length : Math.ceil(days.length / 3)
  return (
    <div className={`gymStrip${across > 16 ? ' fine' : ''}`} role="img" aria-label={summary} style={{ gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }}>
      {days.map((g) => (
        g.mark === 'before'
          ? <span key={g.date} className="gc none" />
          : <i key={g.date} className={`gc ${kindOf(g)}`} title={said(g)} />
      ))}
    </div>
  )
}

/** "Trained 9 of 12 planned days; 2 rest days": what a calendar says, in words. */
export function gymSummary(days: GymDay[], kept: number, planned: number): string {
  const rest = days.filter((g) => g.rest).length
  const bonus = days.filter((g) => g.mark === 'trained' && g.rest).length
  const parts = [`Trained ${kept} of ${plural(planned, 'planned day')}`]
  if (rest) parts.push(`${plural(rest, 'rest day')}${bonus ? `, trained on ${bonus}` : ''}`)
  if (days.some((g) => g.mark === 'open')) parts.push('today still open')
  return parts.join('; ')
}
