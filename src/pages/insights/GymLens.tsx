import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { BarRows, Columns, DataTable, Figure, TimeLine } from '../../components/charts'
import { Tiles } from '../../components/figures'
import { GymCalendar, GymKey, gymSummary, MARK_NAME } from '../../components/GymCal'
import { formatDay, hm } from '../../lib/date'
import { firstGymDay, gymStats } from '../../lib/insights/gym'
import { partWeek, rangeDays, type Range } from '../../lib/insights/range'
import { plural } from '../../lib/plural'
import { useStore } from '../../state/store'
import { ago, oneDecimal, pc } from './parts'

const DOW = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/**
 * The gym, for consistency. Every day not marked a gym rest day is a planned
 * day, and consistency is the share of planned days trained. A rest day never
 * counts against you; a session on one is a bonus, counted as a session but
 * not as a planned day kept.
 */
export function GymLens({ range }: { range: Range }) {
  const { activities, dayFor, days: stored, today } = useStore()
  const first = useMemo(() => firstGymDay(stored), [stored])
  const s = useMemo(
    () => gymStats(activities, dayFor, rangeDays(range), today, first),
    [activities, dayFor, range, today, first],
  )

  if (!s) {
    return (
      <p className="empty wide">
        The Fitness and yoga box is switched off. <Link to="/settings">Switch it on in Settings</Link> to see how it is going.
      </p>
    )
  }
  if (!first) {
    return (
      <p className="empty wide">
        No fitness or yoga recorded yet. <Link to="/today">Log a session on Today</Link>, or mark a rest day, and this view starts to fill.
      </p>
    )
  }

  const counted = s.days.filter((g) => g.mark !== 'before')
  const running = s.current > 0
    ? { value: plural(s.current, 'day'), label: 'Kept in a row, up to now', note: 'planned days; rest days neither add nor break' }
    : s.breakNow > 0
      ? { value: plural(s.breakNow, 'day'), label: 'Missed in a row, up to now', note: s.lastTrained ? `since ${formatDay(s.lastTrained, { year: undefined })}` : 'planned days' }
      : { value: '—', label: 'Kept in a row, up to now', note: 'nothing planned yet' }
  const summary = gymSummary(counted, s.kept, s.planned)
  const weeksFull = s.weeks.length >= 3
  const parts = new Set(s.weeks.filter((w) => partWeek(w.start, range, today)).map((w) => w.start))
  // Three whole weeks make a line; fewer say more as columns.
  const asLine = s.weeks.length - parts.size >= 3
  // Every row is full: a short calendar takes the weekdays beside it, a long
  // one takes the row, and the weekdays then stand beside the weeks.
  const hasWeekdays = s.planned >= 7
  const beside = hasWeekdays && s.weeks.length <= 6
  const byWeekday = hasWeekdays && (
    <Figure
      wide={!beside && !weeksFull}
      title="By weekday"
      note="The share of each weekday’s planned days that were trained. A weekday you always rest has nothing planned, and reads as a dash."
      table={
        <DataTable
          columns={[{ key: 'd', label: 'Weekday', lead: true }, { key: 'k', label: 'Trained' }, { key: 'p', label: 'Planned' }, { key: 's', label: 'Share' }]}
          rows={s.weekdays.map((w) => ({ d: DOW[w.dow]!, k: String(w.kept), p: String(w.planned), s: w.planned ? pc((w.kept / w.planned) * 100) : '—' }))}
        />
      }
    >
      <BarRows
        max={100}
        format={(v) => pc(v)}
        rows={s.weekdays.map((w) => ({
          key: String(w.dow),
          label: DOW[w.dow]!.slice(0, 3),
          value: w.planned ? (w.kept / w.planned) * 100 : 0,
          colour: 'var(--b)',
          note: w.planned ? `${w.kept} of ${w.planned}` : '—',
        }))}
      />
    </Figure>
  )

  return (
    <>
      <Figure
        wide
        title={s.consistency == null ? 'Fitness and yoga: nothing planned in this range yet' : `Fitness and yoga: ${pc(s.consistency)} of planned days trained`}
        note="Every day not marked a rest day is a planned day. A rest day never counts against you; a session on one is a bonus, counted as a session but not as a planned day kept. Today is planned only once trained, and days before the first one recorded are left out."
        table={
          <DataTable
            columns={[{ key: 'k', label: 'Figure', lead: true }, { key: 'v', label: 'Value' }]}
            rows={[
              { k: 'Planned days', v: String(s.planned) },
              { k: 'Planned days trained', v: String(s.kept) },
              { k: 'Consistency', v: pc(s.consistency) },
              { k: 'Sessions, rest days included', v: String(s.sessions) },
              { k: 'Time in all', v: hm(s.totalMinutes) },
              { k: 'Rest days', v: String(s.restDays) },
              { k: 'Sessions on rest days', v: String(s.onRest) },
              { k: 'Longest run kept', v: plural(s.longest, 'day') },
              { k: 'Longest run missed', v: plural(s.longestBreak, 'day') },
            ]}
          />
        }
      >
        <Tiles
          items={[
            { key: 'con', value: pc(s.consistency), label: 'Consistency', note: `${s.kept} of ${plural(s.planned, 'planned day')} trained`, lit: true },
            { key: 'wk', value: s.perWeek == null ? '—' : s.perWeek.toFixed(1), label: 'Sessions a week', note: `${plural(s.sessions, 'session')}, ${hm(s.totalMinutes)} in all` },
            { key: 'run', ...running },
            { key: 'long', value: plural(s.longest, 'day'), label: 'Longest run kept', note: 'planned days trained in a row' },
            { key: 'gap', value: plural(s.longestBreak, 'day'), label: 'Longest run missed', note: 'planned days in a row' },
            { key: 'usual', value: s.usual == null ? '—' : hm(s.usual), label: 'A usual session', note: 'the middle one' },
            { key: 'last', value: s.daysSince == null ? '—' : ago(s.daysSince), label: 'Last trained', note: s.lastTrained ? formatDay(s.lastTrained, { weekday: 'short', year: undefined }) : undefined },
            { key: 'rest', value: String(s.restDays), label: s.restDays === 1 ? 'Rest day' : 'Rest days', note: s.onRest ? `trained on ${s.onRest}, a bonus` : 'none trained on' },
          ]}
        />
      </Figure>

      <Figure
        wide={!beside}
        title="Day by day"
        note={`${summary}. Hover or press a day for its time.`}
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Day', lead: true }, { key: 'm', label: 'Marked' }, { key: 't', label: 'Time' }]}
            rows={[...counted].reverse().map((g) => ({
              d: formatDay(g.date, { weekday: 'short' }),
              m: MARK_NAME[g.mark === 'trained' && g.rest ? 'bonus' : g.mark],
              t: g.minutes ? hm(g.minutes) : '—',
            }))}
          />
        }
      >
        <GymCalendar days={s.days} summary={summary} />
        <GymKey days={counted} />
      </Figure>

      {beside && byWeekday}

      {weeksFull && (
        <Figure
          wide={beside || !hasWeekdays}
          title="Sessions each week"
          note={`Every session counts here, rest days included. A week at either end of the range may be only part of a week, and is drawn ${asLine ? 'hollow and left out of the average' : 'faded'}.`}
          table={
            <DataTable
              columns={[{ key: 'w', label: 'Week of', lead: true }, { key: 's', label: 'Sessions' }, { key: 'k', label: 'Planned days trained' }]}
              rows={s.weeks.map((w) => ({ w: formatDay(w.start), s: String(w.sessions), k: `${w.kept} of ${w.planned}` }))}
            />
          }
        >
          {asLine ? (
            <TimeLine
              integer
              dots
              marks="sessions"
              format={oneDecimal}
              tipLabel={(x) => `Week of ${formatDay(x, { year: undefined })}`}
              series={[{ id: 'sessions', name: 'Sessions', colour: 'var(--b)', partial: parts, points: s.weeks.map((w) => ({ x: w.start, y: w.sessions })) }]}
            />
          ) : <Columns
            integer
            colour="var(--b)"
            format={(v) => String(Math.round(v))}
            bars={s.weeks.map((w) => ({
              key: w.start,
              label: formatDay(w.start, { year: undefined }),
              value: w.sessions,
              dim: parts.has(w.start),
              title: `Week of ${formatDay(w.start, { year: undefined })}: ${plural(w.sessions, 'session')}`,
            }))}
          />}
        </Figure>
      )}

      {!beside && byWeekday}
    </>
  )
}
