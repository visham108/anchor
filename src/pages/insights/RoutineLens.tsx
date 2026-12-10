import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarRows, Calendar, DataTable, Figure, TimeLine, type CalDay } from '../../components/charts'
import { Donut, StackedColumns, Tiles } from '../../components/figures'
import { Seg } from '../../components/ui'
import { formatDay, hm, weekday, WEEKDAY_NAMES } from '../../lib/date'
import { CATEGORIES, type CategoryKey } from '../../lib/types'
import {
  boxStats, categorySplit, engagedPerDay, routineDays, trackedCount, weekdayByCategory,
} from '../../lib/insights/boxes'
import {
  BEST_DAYS_MIN, bestDays, clock, dayRows, habits, SIDE_MIN, settledRows, typicalDay, whatChanged,
  whatMovesADay, windowBefore, type Habit, type Influence,
} from '../../lib/insights/routine'
import { bucketize, bucketLabel, bucketName, defaultGrain, GRAINS, type Grain } from '../../lib/insights/trend'
import { rangeDays, settledDays, type Range } from '../../lib/insights/range'
import { useStore } from '../../state/store'
import { shares } from '../../lib/percent'

const ORDER: CategoryKey[] = ['s', 'm', 'f', 'b', 'p']
const STACKS = ORDER.map((k) => ({ key: k, name: CATEGORIES[k], colour: `var(--${k})` }))

/** "+25m", "−1h 10m": a change in time, with its sign. */
function signed(m: number): string {
  const r = Math.round(m)
  return r === 0 ? 'no change' : `${r > 0 ? '+' : '−'}${hm(Math.abs(r))}`
}

function daysWord(n: number): string {
  return `${n} ${n === 1 ? 'day' : 'days'}`
}

/** "Thu 12 Nov 2026". */
function dayName(date: string): string {
  return `${WEEKDAY_NAMES[weekday(date)]} ${formatDay(date)}`
}

function ago(n: number): string {
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`
}

/**
 * The whole routine, read as a person would read their own days: what
 * changed, what a typical day holds, what the full days have in common, what
 * moves a day, and which habits are holding. Time throughout, never a share
 * of a minimum; the sādhana lens is where scores live.
 */
export function RoutineLens({ range }: { range: Range }) {
  const { activities, config, dayFor, today } = useStore()
  const navigate = useNavigate()
  const live = useMemo(() => activities.filter((a) => a.enabled), [activities])

  const dates = useMemo(() => rangeDays(range), [range])
  const rows = useMemo(() => dayRows(activities, dayFor, config, dates, today), [activities, dayFor, config, dates, today])
  const before = useMemo(
    () => (range.preset === 'all' ? [] : dayRows(activities, dayFor, config, windowBefore(dates), today)),
    [activities, dayFor, config, dates, today, range.preset],
  )
  const stats = useMemo(() => boxStats(activities, dayFor, config, range, today), [activities, dayFor, config, range, today])
  const totals = useMemo(() => engagedPerDay(activities, dayFor, config, range, today), [activities, dayFor, config, range, today])
  const daysAll = useMemo(() => routineDays(activities, dayFor, range, today), [activities, dayFor, range, today])

  const typical = useMemo(() => typicalDay(rows), [rows])
  const change = useMemo(() => whatChanged(activities, rows, before), [activities, rows, before])
  const best = useMemo(() => bestDays(activities, rows), [activities, rows])
  const moves = useMemo(() => whatMovesADay(rows), [rows])
  const kept = useMemo(() => habits(activities, rows, today), [activities, rows, today])
  const weekdays = useMemo(() => weekdayByCategory(daysAll), [daysAll])
  const split = useMemo(() => categorySplit(stats), [stats])

  const [grainChoice, setGrain] = useState<Grain | null>(null)
  const grain = grainChoice ?? defaultGrain(daysAll.length)
  const [calBox, setCalBox] = useState('')

  const settledRecorded = settledRows(rows)
  const tracked = trackedCount(totals)
  const settled = settledDays(range, today).length
  const allMinutes = stats.reduce((s, b) => s + b.totalMinutes, 0)

  // A box's day is averaged from the day it began, so a box started last week
  // is not diluted by the months before it existed.
  const sinceOf = new Map(kept.map((h) => [h.activity.id, h.since]))
  const aDay = (id: string) => {
    const since = sinceOf.get(id)
    if (!since) return 0
    const days = settledRecorded.filter((r) => r.date >= since)
    return days.length ? days.reduce((s, r) => s + (r.byBox[id] ?? 0), 0) / days.length : 0
  }

  const engaged = bucketize(totals, grain).map(({ key, rows: rs }) => {
    const rec = rs.filter((t) => t.tracked && !t.isToday)
    const asked = grain === 'day' ? rs : rec.length ? rec : rs
    return {
      key,
      minutes: rec.length ? rec.reduce((sum, t) => sum + t.minutes, 0) / rec.length : grain === 'day' && rs[0]?.tracked ? rs[0].minutes : null,
      budget: asked.reduce((sum, t) => sum + t.budget, 0) / Math.max(1, asked.length),
    }
  })
  const axis = (k: string) => bucketLabel(k, grain)
  const tip = (k: string) => bucketName(k, grain)
  const grainWord = GRAINS.find((g) => g.value === grain)?.label.toLowerCase() ?? 'daily'

  const largest = split.slice().sort((a, b) => b.minutes - a.minutes)[0]
  const splitTotal = split.reduce((s, p) => s + p.minutes, 0)
  const byBox = stats
    .slice()
    .sort((a, b) => ORDER.indexOf(a.activity.category) - ORDER.indexOf(b.activity.category) || b.totalMinutes - a.totalMinutes)
  const boxPcs = shares(byBox.map((b) => b.totalMinutes))
  const boxShare = new Map(byBox.map((b, i) => [b.activity.id, boxPcs[i] ?? 0]))

  if (tracked === 0) {
    return (
      <p className="empty wide">
        Nothing was recorded in {range.label}. Try a wider range.
      </p>
    )
  }

  const grew = change ? change.boxes.filter((b) => Math.round(b.delta) >= 1).slice(0, 4) : []
  const fell = change ? change.boxes.filter((b) => Math.round(b.delta) <= -1).reverse().slice(0, 4) : []
  const n = dates.length

  /* ── the calendar ── */
  const picked = live.find((a) => a.id === calBox) ?? null
  const calDays: CalDay[] = rows.map((r) => {
    const v = picked ? (r.byBox[picked.id] ?? 0) : r.minutes
    const resting = picked ? !r.asked[picked.id] && v === 0 : false
    return {
      date: r.date,
      value: r.tracked ? v : null,
      resting: r.tracked && resting,
      isToday: r.isToday,
      title: `${dayName(r.date)}: ${!r.tracked ? 'nothing recorded' : resting ? 'resting' : v ? hm(v) : 'nothing given'}${picked ? ` to ${picked.name}` : ''}`,
    }
  })
  const usedBoxes = live.filter((a) => kept.find((h) => h.activity.id === a.id)?.since)

  /* ── habits ── */
  const used = kept.filter((h) => h.since)
  const unused = kept.filter((h) => !h.since)
  const slipping = used
    .filter((h) => h.daysSince != null && h.daysSince >= 3)
    .sort((a, b) => (b.daysSince ?? 0) - (a.daysSince ?? 0))
  const habitOrder = used.slice().sort((a, b) => (b.daysSince ?? 0) - (a.daysSince ?? 0) || (b.perWeek ?? 0) - (a.perWeek ?? 0))

  /* ── what moves a day ── */
  const ready = moves.filter((m) => m.enough)
  const waiting = moves.filter((m) => !m.enough)
  const lead = ready[0]

  return (
    <>
      <Figure
        wide
        title={changeTitle(change, n, range.label)}
        note={`${hm(allMinutes)} given across ${tracked} of ${settled} days. A recorded day is one with anything in it; today is shown and not counted.`}
        table={change ? (
          <DataTable
            columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'n', label: 'A day now' }, { key: 'p', label: `The ${n} days before` }, { key: 'c', label: 'Change' }]}
            rows={change.boxes.map((b) => ({ b: b.activity.name, n: hm(b.now), p: hm(b.before), c: b.isNew ? 'new' : signed(b.delta) }))}
          />
        ) : undefined}
      >
        <Tiles
          items={[
            { key: 'typ', value: typical ? hm(typical.median) : '—', label: 'A typical day', note: typical && typical.days > 3 ? `half fall between ${hm(typical.low)} and ${hm(typical.high)}` : undefined },
            ...(change ? [{ key: 'chg', value: signed(change.now - change.before), label: `On the ${n} days before`, note: `${hm(change.before)} a day then, ${hm(change.now)} now`, lit: change.now > change.before }] : []),
            { key: 'best', value: typical?.fullest ? hm(typical.fullest.minutes) : '—', label: 'The fullest day', note: typical?.fullest ? formatDay(typical.fullest.date, { weekday: 'short', year: undefined }) : undefined },
            { key: 'rec', value: `${tracked} of ${settled}`, label: 'Days recorded' },
          ]}
        />
        {change && (grew.length > 0 || fell.length > 0) && (
          <div className="changes">
            <div>
              <h4>Grew</h4>
              {grew.length ? (
                <ul>
                  {grew.map((b) => (
                    <li key={b.activity.id}>
                      <span className="dot" style={{ background: `var(--${b.activity.category})` }} />
                      <span className="nm">{b.activity.name}</span>
                      <b>{b.isNew ? `new, ${hm(b.now)} a day` : `${signed(b.delta)} a day`}</b>
                    </li>
                  ))}
                </ul>
              ) : <p className="cap">Nothing grew.</p>}
            </div>
            <div>
              <h4>Fell</h4>
              {fell.length ? (
                <ul>
                  {fell.map((b) => (
                    <li key={b.activity.id}>
                      <span className="dot" style={{ background: `var(--${b.activity.category})` }} />
                      <span className="nm">{b.activity.name}</span>
                      <b>{b.now === 0 ? `stopped, was ${hm(b.before)} a day` : `${signed(b.delta)} a day`}</b>
                    </li>
                  ))}
                </ul>
              ) : <p className="cap">Nothing fell.</p>}
            </div>
          </div>
        )}
      </Figure>

      <Figure
        wide
        title={picked ? `${picked.name}, day by day` : 'Every day, by the time given'}
        note="One square a day, Monday at the top of each week. The darker the square, the more time; an outlined square had nothing recorded, and a striped one was a rest. Tap a day to open it."
        aside={
          <label className="pick">
            <span className="sr">Show</span>
            <select value={calBox} onChange={(e) => setCalBox(e.target.value)}>
              <option value="">Every box</option>
              {usedBoxes.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        }
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Day', lead: true }, { key: 'm', label: picked ? picked.name : 'Time given' }]}
            rows={calDays.slice().reverse().map((d) => ({ d: dayName(d.date), m: d.value == null ? '—' : d.resting ? 'resting' : hm(d.value) }))}
          />
        }
      >
        <Calendar
          days={calDays}
          colour={picked ? `var(--${picked.category})` : 'var(--gold)'}
          label={picked ? `${picked.name}, a square a day` : 'Time given, a square a day'}
          format={hm}
          onPick={(date) => navigate(`/day/${date}`)}
        />
      </Figure>

      <Figure
        wide
        title={best ? bestTitle(best) : 'What your fullest days have in common'}
        note={best
          ? `The fullest quarter of the recorded days set against the thinnest, ${daysWord(best.full.days)} each. Times are the middle of each group.`
          : undefined}
      >
        {best ? (
          <table className="vs">
            <thead>
              <tr><th scope="col"><span className="sr">Measure</span></th><th scope="col">Fullest days</th><th scope="col">Thinnest days</th></tr>
            </thead>
            <tbody>
              <tr><th scope="row">Time given</th><td>{hm(best.full.minutes)}</td><td>{hm(best.thin.minutes)}</td></tr>
              <tr><th scope="row">Woke</th><td>{best.full.wake == null ? '—' : clock(best.full.wake)}</td><td>{best.thin.wake == null ? '—' : clock(best.thin.wake)}</td></tr>
              <tr><th scope="row">In bed the night before</th><td>{best.full.bedBefore == null ? '—' : clock(best.full.bedBefore)}</td><td>{best.thin.bedBefore == null ? '—' : clock(best.thin.bedBefore)}</td></tr>
              <tr><th scope="row">Bloops</th><td>{best.full.bloops}</td><td>{best.thin.bloops}</td></tr>
              {best.boxes.slice(0, 5).map((b) => (
                <tr key={b.activity.id}>
                  <th scope="row"><span className="dot" style={{ background: `var(--${b.activity.category})` }} />{b.activity.name}</th>
                  <td>{hm(b.full)}</td>
                  <td>{hm(b.thin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="cap">This needs {BEST_DAYS_MIN} recorded days in range to say anything; there {settledRecorded.length === 1 ? 'is' : 'are'} {settledRecorded.length}. A wider range will do it.</p>
        )}
      </Figure>

      <Figure
        wide
        title={lead ? moveTitle(lead) : 'What moves a day'}
        note={`A recorded day's time given, split by what was true of it. Early and late are split at the middle of your own days. A side needs ${SIDE_MIN} days before it is shown.`}
        table={
          <DataTable
            columns={[{ key: 'q', label: 'Split', lead: true }, { key: 'a', label: 'One side' }, { key: 'b', label: 'The other' }]}
            rows={moves.map((m) => ({
              q: m.question,
              a: `${m.a.label}: ${m.a.minutes == null ? '—' : hm(m.a.minutes)} (${daysWord(m.a.days)})`,
              b: `${m.b.label}: ${m.b.minutes == null ? '—' : hm(m.b.minutes)} (${daysWord(m.b.days)})`,
            }))}
          />
        }
      >
        {ready.length > 0 ? (
          <div className="moves">
            {ready.map((m) => (
              <div className="mv" key={m.id}>
                <h4>{m.question}</h4>
                <BarRows
                  format={hm}
                  rows={[m.a, m.b].map((s, i) => ({
                    key: `${m.id}-${i}`,
                    label: s.label,
                    value: s.minutes ?? 0,
                    colour: i === 0 ? 'var(--ink)' : 'var(--mute)',
                    note: `${hm(s.minutes ?? 0)}, ${daysWord(s.days)}`,
                  }))}
                />
              </div>
            ))}
          </div>
        ) : (
          <p className="cap">No split has {SIDE_MIN} days on both sides yet.</p>
        )}
        {waiting.length > 0 && (
          <p className="cap later">
            Waiting for more days: {waiting.map((m) => `${m.question.toLowerCase()} (${daysWord(Math.min(m.a.days, m.b.days))} on the smaller side)`).join('; ')}.
          </p>
        )}
      </Figure>

      <Figure
        wide
        title={slipping.length ? `${slipping[0]!.activity.name} has not been touched in ${slipping[0]!.daysSince} days` : 'Every box in use was touched in the last two days'}
        note="A habit here is a box done at all, not done to its minimum. A rest day does not break a run; a day without it when it was asked for does. Rates count from the day each box began."
        table={
          <DataTable
            columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'w', label: 'A week' }, { key: 'u', label: 'Usually' }, { key: 'r', label: 'Running' }, { key: 'l', label: 'Longest' }, { key: 'd', label: 'Last done' }]}
            rows={habitOrder.map((h) => ({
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
          {habitOrder.map((h) => <HabitRow key={h.activity.id} h={h} from={range.from} />)}
        </div>
        {unused.length > 0 && (
          <p className="cap later">Not used in {range.label}: {unused.map((h) => h.activity.name).join(', ')}.</p>
        )}
      </Figure>

      <div className="insBar wide">
        <h2>Over time</h2>
        <Seg label="Show by" value={grain} options={GRAINS} onChange={setGrain} />
      </div>

      <Figure
        title={grain === 'day' ? 'Minutes engaged each day' : `Minutes engaged, ${grainWord}`}
        note={`Against the day's own minimums, which move with Ekādaśī and rest days${grain === 'day' ? '' : '; both are averages over the recorded days'}.`}
        table={
          <DataTable
            columns={[{ key: 'd', label: grain === 'day' ? 'Day' : 'Period', lead: true }, { key: 'm', label: 'Engaged' }, { key: 'b', label: 'Minimums' }]}
            rows={engaged.map((t) => ({ d: tip(t.key), m: t.minutes == null ? '—' : hm(t.minutes), b: hm(t.budget) }))}
          />
        }
      >
        <TimeLine
          format={(v) => hm(v)}
          markLast
          minutes
          xLabel={axis}
          tipLabel={tip}
          series={[
            { id: 'budget', name: 'The day’s minimums', colour: 'var(--mute)', dashed: true, points: engaged.map((t) => ({ x: t.key, y: t.budget })) },
            { id: 'engaged', name: 'Engaged', colour: 'var(--ink)', area: true, points: engaged.map((t) => ({ x: t.key, y: t.minutes })) },
          ]}
        />
      </Figure>

      <Figure
        title="Each box against its minimum"
        note="The bar is a recorded day's average from the day the box began; the hairline is the minimum it was asked for, averaged over the days it was asked."
        table={
          <DataTable
            columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'a', label: 'A day' }, { key: 't', label: 'Minimum' }]}
            rows={stats.map((b) => ({ b: b.activity.name, a: hm(aDay(b.activity.id)), t: hm(b.askedMinimum) }))}
          />
        }
      >
        <BarRows
          format={hm}
          rows={stats.map((b) => ({
            key: b.activity.id,
            label: b.activity.name,
            value: aDay(b.activity.id),
            target: b.askedMinimum,
            colour: `var(--${b.activity.category})`,
            note: `${hm(aDay(b.activity.id))} of ${hm(b.askedMinimum)}`,
          }))}
        />
      </Figure>

      <Figure
        wide
        title={largest && splitTotal ? `${CATEGORIES[largest.key]} took the largest share, ${Math.round((largest.minutes / splitTotal) * 100)}% of the time given` : 'Where the time went'}
        note="Every minute logged in range, by category, and by box within each category."
        table={
          <DataTable
            columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'c', label: 'Category' }, { key: 'm', label: 'Total' }, { key: 'd', label: 'A recorded day' }, { key: 's', label: 'Share' }]}
            rows={byBox.map((b) => ({
              b: b.activity.name,
              c: CATEGORIES[b.activity.category],
              m: hm(b.totalMinutes),
              d: hm(aDay(b.activity.id)),
              s: splitTotal ? `${boxShare.get(b.activity.id) ?? 0}%` : '—',
            }))}
          />
        }
      >
        <div className="where">
          <Donut
            label="Time by category"
            format={hm}
            centre={<><b>{hm(typical?.median ?? 0)}</b><span>a typical day</span></>}
            slices={ORDER.map((k) => ({ key: k, name: CATEGORIES[k], value: split.find((p) => p.key === k)?.minutes ?? 0, colour: `var(--${k})` }))}
          />
          <div className="byBox">
            {ORDER.map((k) => {
              const group = byBox.filter((b) => b.activity.category === k && b.totalMinutes > 0)
              if (!group.length) return null
              const top = Math.max(...byBox.map((b) => b.totalMinutes), 1)
              return (
                <div className="grp" key={k}>
                  <span className="gh"><span className="dot" style={{ background: `var(--${k})` }} />{CATEGORIES[k]}</span>
                  {group.map((b) => (
                    <div className="bx" key={b.activity.id} title={`${b.activity.name}: ${hm(b.totalMinutes)} in all`}>
                      <span className="nm">{b.activity.name}</span>
                      <span className="bt"><i style={{ width: `${(b.totalMinutes / top) * 100}%`, background: `var(--${k})` }} /></span>
                      <span className="v">{hm(b.totalMinutes)}</span>
                      <span className="pc">{splitTotal ? `${boxShare.get(b.activity.id) ?? 0}%` : ''}</span>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </div>
      </Figure>

      <Figure
        wide
        title={bestWeekday(weekdays)}
        note="A recorded day's time on each day of the week, by category."
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Day', lead: true }, ...ORDER.map((k) => ({ key: k, label: CATEGORIES[k] })), { key: 'n', label: 'Days' }]}
            rows={weekdays.map((w) => ({ d: w.name, ...Object.fromEntries(ORDER.map((k) => [k, hm(w.byCategory[k])])), n: w.days }))}
          />
        }
      >
        <StackedColumns
          format={hm}
          minutes
          height={260}
          stacks={STACKS}
          tipTitle={(k) => weekdays.find((w) => w.name === k)?.name ?? k}
          columns={weekdays.map((w) => ({ key: w.name, label: w.name, parts: w.byCategory }))}
        />
      </Figure>
    </>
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

function changeTitle(change: ReturnType<typeof whatChanged>, n: number, label: string): string {
  if (!change) return `What ${label} held`
  const d = Math.round(change.now - change.before)
  if (Math.abs(d) < 1) return `${hm(change.now)} a day, the same as the ${n} days before`
  return `${hm(change.now)} a day, ${hm(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than the ${n} days before`
}

function bestTitle(best: NonNullable<ReturnType<typeof bestDays>>): string {
  const more = Math.round(best.full.minutes - best.thin.minutes)
  const top = best.boxes.find((b) => b.delta > 0)
  const earlier = best.full.wake != null && best.thin.wake != null ? Math.round(best.thin.wake - best.full.wake) : 0
  let t = `Your fullest days held ${hm(more)} more`
  if (top) t += `, most of it ${top.activity.name}`
  if (earlier >= 10) t += `, and began ${hm(earlier)} earlier`
  return t
}

function moveTitle(m: Influence): string {
  const a = m.a.minutes ?? 0
  const b = m.b.minutes ?? 0
  const [hi, lo] = a >= b ? [m.a, m.b] : [m.b, m.a]
  return `${hi.label} gave ${hm(Math.abs(a - b))} more a day than ${lo.label.toLowerCase()}`
}

function bestWeekday(weekdays: ReturnType<typeof weekdayByCategory>): string {
  const live = weekdays.filter((w) => w.days > 0)
  if (live.length < 2) return 'By day of the week'
  const total = (w: typeof live[number]) => ORDER.reduce((s, k) => s + w.byCategory[k], 0)
  const best = live.reduce((a, b) => (total(b) > total(a) ? b : a))
  const worst = live.reduce((a, b) => (total(b) < total(a) ? b : a))
  if (best.name === worst.name) return 'By day of the week'
  return `${best.name} carries the most, ${worst.name} the least`
}

