import { useMemo, useState } from 'react'
import { BarRows, DataTable, Figure, SplitBar, TimeLine } from '../../components/charts'
import { StackedColumns, Tiles } from '../../components/figures'
import { Seg } from '../../components/ui'
import { formatDay, hm, weekday, WEEKDAY_NAMES } from '../../lib/date'
import { CATEGORIES, type Activity, type CategoryKey } from '../../lib/types'
import { boxStats, engagedPerDay, trackedCount } from '../../lib/insights/boxes'
import {
  BEST_DAYS_MIN, bestDays, clock, dayRows, habits, LOAD_MIN, routineLoad, SIDE_MIN, settledRows, typicalDay,
  whatChanged, whatMovesADay, windowBefore, type Habit, type Influence, type Load,
} from '../../lib/insights/routine'
import { bucketize, bucketLabel, bucketName, defaultGrain, GRAINS, type Grain } from '../../lib/insights/trend'
import { rangeDays, settledDays, type Range } from '../../lib/insights/range'
import { useStore } from '../../state/store'
import { shares } from '../../lib/percent'

const ORDER: CategoryKey[] = ['s', 'm', 'f', 'b', 'p']
const REST: CategoryKey[] = ['m', 'f', 'b', 'p']
const STACKS = ORDER.map((k) => ({ key: k, name: CATEGORIES[k], colour: `var(--${k})` }))
/** The two sides of a day, as this lens names them. */
const SADHANA = 'Sādhana'
const THE_REST = 'The rest'

/** "+25m", "−1h 10m": a change in time, with its sign. */
function signed(m: number): string {
  const r = Math.round(m)
  return r === 0 ? 'no change' : `${r > 0 ? '+' : '−'}${hm(Math.abs(r))}`
}

function daysWord(n: number): string {
  return `${n} ${n === 1 ? 'day' : 'days'}`
}

function ago(n: number): string {
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`
}

const pc = (v: number | null) => (v == null ? '—' : `${Math.round(v)}%`)

export function RoutineLens({ range }: { range: Range }) {
  const { activities, config, dayFor, today } = useStore()
  const live = useMemo(() => activities.filter((a) => a.enabled), [activities])

  const dates = useMemo(() => rangeDays(range), [range])
  const rows = useMemo(() => dayRows(activities, dayFor, config, dates, today), [activities, dayFor, config, dates, today])
  const before = useMemo(
    () => (range.preset === 'all' ? [] : dayRows(activities, dayFor, config, windowBefore(dates), today)),
    [activities, dayFor, config, dates, today, range.preset],
  )
  const stats = useMemo(() => boxStats(activities, dayFor, config, range, today), [activities, dayFor, config, range, today])
  const totals = useMemo(() => engagedPerDay(activities, dayFor, config, range, today), [activities, dayFor, config, range, today])

  const typical = useMemo(() => typicalDay(rows), [rows])
  const change = useMemo(() => whatChanged(activities, rows, before), [activities, rows, before])
  const best = useMemo(() => bestDays(activities, rows), [activities, rows])
  const moves = useMemo(() => whatMovesADay(rows), [rows])
  const load = useMemo(() => routineLoad(rows), [rows])
  const kept = useMemo(() => habits(activities, rows, today), [activities, rows, today])

  const [grainChoice, setGrain] = useState<Grain | null>(null)
  const grain = grainChoice ?? defaultGrain(dates.length)

  const settledRecorded = settledRows(rows)
  const tracked = trackedCount(totals)
  const settled = settledDays(range, today).length
  const allMinutes = stats.reduce((s, b) => s + b.totalMinutes, 0)

  // A box's day is averaged from the day it began, so a box started last week
  // is not diluted by the months before it existed. The sides and the
  // categories are those averages added up, for the same reason.
  const sinceOf = new Map(kept.map((h) => [h.activity.id, h.since]))
  const aDay = (id: string) => {
    const since = sinceOf.get(id)
    if (!since) return 0
    const days = settledRecorded.filter((r) => r.date >= since)
    return days.length ? days.reduce((s, r) => s + (r.byBox[id] ?? 0), 0) / days.length : 0
  }
  const used = live.filter((a) => sinceOf.get(a.id))
  const perBox = new Map(used.map((a) => [a.id, aDay(a.id)]))
  const catDay = (k: CategoryKey) => used.filter((a) => a.category === k).reduce((s, a) => s + (perBox.get(a.id) ?? 0), 0)
  const sDay = catDay('s')
  const restDay = REST.reduce((s, k) => s + catDay(k), 0)
  const dayTotal = sDay + restDay
  const sShare = dayTotal ? (sDay / dayTotal) * 100 : null
  // The first day anything outside sādhana was recorded: before it, the rest
  // was not being kept, so it is left out rather than read as none.
  const restSince = used.filter((a) => a.category !== 's').map((a) => sinceOf.get(a.id)!).sort()[0] ?? null

  // By weekday: sādhana over every recorded day, the rest from the day it began.
  const catOf = (r: (typeof rows)[number], k: CategoryKey) => live.filter((a) => a.category === k).reduce((s, a) => s + (r.byBox[a.id] ?? 0), 0)
  const weekdays = [1, 2, 3, 4, 5, 6, 0].map((w) => {
    const on = settledRecorded.filter((r) => weekday(r.date) === w)
    const later = restSince ? on.filter((r) => r.date >= restSince) : []
    const byCategory = {} as Record<CategoryKey, number>
    for (const k of ORDER) {
      const set = k === 's' ? on : later
      byCategory[k] = set.length ? set.reduce((s, r) => s + catOf(r, k), 0) / set.length : 0
    }
    return { weekday: w, name: WEEKDAY_NAMES[w]!, days: on.length, byCategory }
  })

  const axis = (k: string) => bucketLabel(k, grain)
  const tip = (k: string) => bucketName(k, grain)
  const grainWord = GRAINS.find((g) => g.value === grain)?.label.toLowerCase() ?? 'daily'

  const engaged = bucketize(totals, grain).map(({ key, rows: rs }) => {
    const rec = rs.filter((t) => t.tracked && !t.isToday)
    const asked = grain === 'day' ? rs : rec.length ? rec : rs
    return {
      key,
      minutes: rec.length ? rec.reduce((sum, t) => sum + t.minutes, 0) / rec.length : grain === 'day' && rs[0]?.tracked ? rs[0].minutes : null,
      budget: asked.reduce((sum, t) => sum + t.budget, 0) / Math.max(1, asked.length),
    }
  })

  const sides = bucketize(rows, grain).map(({ key, rows: rs }) => {
    const rec = rs.filter((r) => r.tracked && !r.isToday)
    const kept = restSince ? rec.filter((r) => r.date >= restSince) : []
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
    const sp = avg(rec.map((r) => r.spiritual))
    const rest = avg(kept.map((r) => r.rest))
    const spKept = avg(kept.map((r) => r.spiritual))
    return {
      key,
      spiritual: sp,
      rest,
      share: rest != null && spKept != null && spKept + rest > 0 ? (spKept / (spKept + rest)) * 100 : null,
    }
  })
  // The share means nothing before the rest was kept, so its line starts there.
  const firstShare = sides.findIndex((x) => x.share != null)
  const shareSides = firstShare < 0 ? [] : sides.slice(firstShare)

  if (tracked === 0) {
    return (
      <p className="empty wide">
        Nothing was recorded in {range.label}. Try a wider range.
      </p>
    )
  }

  const n = dates.length
  const grew = change ? change.boxes.filter((b) => Math.round(b.delta) >= 1).slice(0, 4) : []
  const fell = change ? change.boxes.filter((b) => Math.round(b.delta) <= -1).reverse().slice(0, 4) : []
  const sideChange = (spiritual: boolean) =>
    change ? change.boxes.filter((b) => (b.activity.category === 's') === spiritual).reduce((s, b) => s + b.delta, 0) : null
  const sChange = sideChange(true)
  const rChange = sideChange(false)

  /* ── what each side is made of ── */
  const sBoxes = used.filter((a) => a.category === 's').sort((a, b) => (perBox.get(b.id) ?? 0) - (perBox.get(a.id) ?? 0))
  const rBoxes = used.filter((a) => a.category !== 's').sort((a, b) => REST.indexOf(a.category) - REST.indexOf(b.category) || (perBox.get(b.id) ?? 0) - (perBox.get(a.id) ?? 0))
  const top = Math.max(1, ...used.map((a) => perBox.get(a.id) ?? 0))
  const shareIn = (list: Activity[]) => new Map(list.map((a, i) => [a.id, shares(list.map((x) => perBox.get(x.id) ?? 0))[i] ?? 0]))
  const sIn = shareIn(sBoxes)
  const rIn = shareIn(rBoxes)
  const lead = (list: Activity[]) => list.reduce<Activity | null>((a, b) => (!a || (perBox.get(b.id) ?? 0) > (perBox.get(a.id) ?? 0) ? b : a), null)
  const sLead = lead(sBoxes)
  const rLead = lead(rBoxes)

  /* ── habits ── */
  const inUse = kept.filter((h) => h.since)
  const unused = kept.filter((h) => !h.since)
  const slipping = inUse
    .filter((h) => h.daysSince != null && h.daysSince >= 3)
    .sort((a, b) => (b.daysSince ?? 0) - (a.daysSince ?? 0))
  const habitOrder = inUse.slice().sort((a, b) => (b.daysSince ?? 0) - (a.daysSince ?? 0) || (b.perWeek ?? 0) - (a.perWeek ?? 0))

  /* ── what moves a day: the splits that can be read, the largest shift in sādhana first ── */
  const sGap = (m: Influence) => Math.abs((m.a.spiritual ?? 0) - (m.b.spiritual ?? 0))
  const ready = moves.filter((m) => m.enough).sort((x, y) => sGap(y) - sGap(x))
  const waiting = moves.filter((m) => !m.enough)
  const widest = Math.max(1, ...ready.flatMap((m) => [m.a, m.b].map((x) => (x.spiritual ?? 0) + (x.rest ?? 0))))

  return (
    <>
      <Figure
        wide
        title={dayTotal ? `${pc(sShare)} of the time given went to sādhana: ${hm(sDay)} a day, and ${hm(restDay)} to everything else` : `What ${range.label} held`}
        note={`${hm(allMinutes)} given across ${tracked} of ${settled} days. Each box is averaged over the recorded days from the first day it held time, so a box begun later does not thin the day out; the two sides are those averages added up. Today is shown and not counted.`}
        table={
          <DataTable
            columns={[{ key: 'c', label: 'Category', lead: true }, { key: 'd', label: 'A day' }, { key: 's', label: 'Share' }]}
            rows={ORDER.map((k, i) => ({ c: CATEGORIES[k], d: hm(catDay(k)), s: dayTotal ? `${shares(ORDER.map(catDay))[i]}%` : '—' }))}
          />
        }
      >
        <SplitBar
          format={(v) => `${hm(v)} a day`}
          parts={ORDER.map((k) => ({ key: k, name: k === 's' ? `${CATEGORIES.s}, the sādhana` : CATEGORIES[k], value: catDay(k), colour: `var(--${k})` }))}
        />
        <Tiles
          items={[
            { key: 'sad', value: hm(sDay), label: `${SADHANA} a day`, note: sChange == null ? undefined : `${signed(sChange)} on the ${n} days before`, lit: true },
            { key: 'rest', value: hm(restDay), label: `${THE_REST} a day`, note: rChange == null ? undefined : `${signed(rChange)} on the ${n} days before` },
            { key: 'typ', value: typical ? hm(typical.median) : '—', label: 'A typical day', note: typical && typical.days > 3 ? `half fall between ${hm(typical.low)} and ${hm(typical.high)}` : 'all boxes, the middle day' },
            { key: 'rec', value: `${tracked} of ${settled}`, label: 'Days recorded', note: typical?.fullest ? `the fullest ${formatDay(typical.fullest.date, { weekday: 'short', year: undefined })}, ${hm(typical.fullest.minutes)}` : undefined },
          ]}
        />
        {change && (grew.length > 0 || fell.length > 0) && (
          <div className="changes">
            <div>
              <h4>Grew, against the {n} days before</h4>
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
        title={sidesTitle(sLead, rLead, perBox)}
        note="Every box in use, by its own recorded day, on one scale across both sides. The share is the box’s part of its side."
        table={
          <DataTable
            columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'side', label: 'Side' }, { key: 'c', label: 'Category' }, { key: 'd', label: 'A day' }, { key: 's', label: 'Share of its side' }]}
            rows={[...sBoxes, ...rBoxes].map((a) => ({
              b: a.name,
              side: a.category === 's' ? SADHANA : THE_REST,
              c: CATEGORIES[a.category],
              d: hm(perBox.get(a.id) ?? 0),
              s: `${(a.category === 's' ? sIn : rIn).get(a.id) ?? 0}%`,
            }))}
          />
        }
      >
        <div className="sides">
          <div className="side">
            <h4><span>{SADHANA}</span><b>{hm(sDay)}</b><small>a day</small></h4>
            {sBoxes.length ? (
              <div className="byBox">
                {sBoxes.map((a) => <BoxBar key={a.id} a={a} v={perBox.get(a.id) ?? 0} top={top} share={sIn.get(a.id) ?? 0} />)}
              </div>
            ) : <p className="cap">No spiritual box was used in {range.label}.</p>}
          </div>
          <div className="side">
            <h4><span>{THE_REST}</span><b>{hm(restDay)}</b><small>a day</small></h4>
            {rBoxes.length ? (
              <div className="byBox">
                {REST.map((k) => {
                  const group = rBoxes.filter((a) => a.category === k)
                  if (!group.length) return null
                  return (
                    <div className="grp" key={k}>
                      <span className="gh"><span className="dot" style={{ background: `var(--${k})` }} />{CATEGORIES[k]}<span className="gv">{hm(catDay(k))}</span></span>
                      {group.map((a) => <BoxBar key={a.id} a={a} v={perBox.get(a.id) ?? 0} top={top} share={rIn.get(a.id) ?? 0} />)}
                    </div>
                  )
                })}
              </div>
            ) : <p className="cap">Nothing outside sādhana was recorded in {range.label}.</p>}
          </div>
        </div>
      </Figure>

      <div className="insBar wide">
        <h2>Over time</h2>
        <Seg label="Show by" value={grain} options={GRAINS} onChange={setGrain} />
      </div>

      <Figure
        wide
        title={grain === 'day' ? 'Sādhana and the rest, day by day' : `Sādhana and the rest, ${grainWord}`}
        note={`A recorded day’s minutes on each side${grain === 'day' ? '' : ', averaged over the recorded days'}. ${restSince && restSince > dates[0]! ? `The rest begins on ${formatDay(restSince, { year: undefined })}, the first day anything outside sādhana was recorded.` : ''}`}
        table={
          <DataTable
            columns={[{ key: 'd', label: grain === 'day' ? 'Day' : 'Period', lead: true }, { key: 's', label: SADHANA }, { key: 'r', label: THE_REST }, { key: 'p', label: 'Sādhana share' }]}
            rows={sides.map((x) => ({ d: tip(x.key), s: x.spiritual == null ? '—' : hm(x.spiritual), r: x.rest == null ? '—' : hm(x.rest), p: pc(x.share) }))}
          />
        }
      >
        <TimeLine
          format={(v) => hm(v)}
          minutes
          xLabel={axis}
          tipLabel={tip}
          series={[
            { id: 'sadhana', name: SADHANA, colour: 'var(--s)', points: sides.map((x) => ({ x: x.key, y: x.spiritual })) },
            { id: 'rest', name: THE_REST, colour: 'var(--ink)', points: sides.map((x) => ({ x: x.key, y: x.rest })) },
          ]}
        />
      </Figure>

      <Figure
        title={shareTitle(shareSides)}
        note={`Sādhana as a part of all the time given, ${grainWord}, from the first day the rest was recorded. The dotted line is its average.`}
        table={
          <DataTable
            columns={[{ key: 'd', label: grain === 'day' ? 'Day' : 'Period', lead: true }, { key: 'p', label: 'Sādhana share' }]}
            rows={shareSides.map((x) => ({ d: tip(x.key), p: pc(x.share) }))}
          />
        }
      >
        <TimeLine
          format={(v) => `${Math.round(v)}%`}
          max={100}
          xLabel={axis}
          tipLabel={tip}
          marks="share"
          series={[{ id: 'share', name: 'Sādhana share', colour: 'var(--s)', area: true, points: shareSides.map((x) => ({ x: x.key, y: x.share })) }]}
        />
      </Figure>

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
        title={load ? loadTitle(load) : 'Does a full routine squeeze the sādhana?'}
        note={load
          ? `The recorded days since the rest began, in three equal groups by how much routine they held, with the sādhana each group kept. ${load.map((g) => `${g.label}: ${hm(g.from)} to ${hm(g.to)} of routine`).join('; ')}.`
          : undefined}
        table={load ? (
          <DataTable
            columns={[{ key: 'g', label: 'Days', lead: true }, { key: 'r', label: 'Routine' }, { key: 's', label: SADHANA }, { key: 'n', label: 'Days' }]}
            rows={load.map((g) => ({ g: g.label, r: hm(g.rest), s: hm(g.spiritual), n: g.days }))}
          />
        ) : undefined}
      >
        {load ? (
          <div className="moves">
            {load.map((g) => (
              <PairBar key={g.label} label={g.label} sub={`${hm(g.rest)} of routine`} spiritual={g.spiritual} rest={g.rest} widest={Math.max(...load.map((x) => x.spiritual + x.rest))} />
            ))}
            <SideKey />
          </div>
        ) : (
          <p className="cap">This needs {LOAD_MIN} recorded days with routine in them; a wider range will do it.</p>
        )}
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

      <div className="insBar wide">
        <h2>Through other lenses</h2>
      </div>

      <Figure
        wide
        title={ready[0] ? moveTitle(ready[0]) : 'What moves a day'}
        note={`A recorded day split by what was true of it, with the sādhana and the rest each side held. Early and late are split at the middle of your own days. A side needs ${SIDE_MIN} days before it is shown.`}
        table={
          <DataTable
            columns={[{ key: 'q', label: 'Split', lead: true }, { key: 'a', label: 'One side' }, { key: 'b', label: 'The other' }]}
            rows={moves.map((m) => ({
              q: m.question,
              a: `${m.a.label}: ${sidesText(m.a.spiritual, m.a.rest)} (${daysWord(m.a.days)})`,
              b: `${m.b.label}: ${sidesText(m.b.spiritual, m.b.rest)} (${daysWord(m.b.days)})`,
            }))}
          />
        }
      >
        {ready.length > 0 ? (
          <div className="moves">
            {ready.map((m) => (
              <div className="mv" key={m.id}>
                <h4>{m.question}</h4>
                <div className="pairs">
                  {[m.a, m.b].map((x) => (
                    <PairBar key={x.label} label={x.label} sub={daysWord(x.days)} spiritual={x.spiritual ?? 0} rest={x.rest ?? 0} widest={widest} />
                  ))}
                </div>
              </div>
            ))}
            <SideKey />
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
        title={weekdayTitle(weekdays)}
        note="A recorded day’s time on each day of the week: sādhana at the foot of each column, the rest above it by category, counted from the day the rest began."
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
              <tr><th scope="row"><span className="dot" style={{ background: 'var(--s)' }} />{SADHANA}</th><td>{hm(best.full.spiritual)}</td><td>{hm(best.thin.spiritual)}</td></tr>
              <tr><th scope="row"><span className="dot" style={{ background: 'var(--ink)' }} />{THE_REST}</th><td>{hm(best.full.rest)}</td><td>{hm(best.thin.rest)}</td></tr>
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
    </>
  )
}

/** One box: its name, a bar on the scale shared by both sides, its day and its part of its side. */
function BoxBar({ a, v, top, share }: { a: Activity; v: number; top: number; share: number }) {
  return (
    <div className="bx" title={`${a.name}: ${hm(v)} a recorded day`}>
      <span className="nm">{a.name}</span>
      <span className="bt"><i style={{ width: `${(v / top) * 100}%`, background: `var(--${a.category})` }} /></span>
      <span className="v">{hm(v)}</span>
      <span className="pc">{share}%</span>
    </div>
  )
}

/** A day's two sides as one bar: sādhana from the left, the rest after it. */
function PairBar({ label, sub, spiritual, rest, widest }: { label: string; sub: string; spiritual: number; rest: number; widest: number }) {
  return (
    <div className="pair" title={`${label}: ${sidesText(spiritual, rest)}`}>
      <span className="lb">{label}<small>{sub}</small></span>
      <span className="pb">
        <i className="ps" style={{ width: `${(spiritual / widest) * 100}%` }} />
        <i className="pr2" style={{ width: `${(rest / widest) * 100}%` }} />
      </span>
      <span className="v"><b>{hm(spiritual)}</b> + {hm(rest)}</span>
    </div>
  )
}

function SideKey() {
  return (
    <ul className="legend">
      <li><span className="dot" style={{ background: 'var(--s)' }} />{SADHANA}</li>
      <li><span className="dot" style={{ background: 'var(--ink)' }} />{THE_REST}</li>
    </ul>
  )
}

function sidesText(spiritual: number | null, rest: number | null): string {
  return `${spiritual == null ? '—' : hm(spiritual)} sādhana, ${rest == null ? '—' : hm(rest)} the rest`
}

function sidesTitle(s: Activity | null, r: Activity | null, perBox: Map<string, number>): string {
  if (s && r) return `${s.name} leads the sādhana at ${hm(perBox.get(s.id) ?? 0)} a day; ${r.name} leads the rest at ${hm(perBox.get(r.id) ?? 0)}`
  if (s) return `${s.name} leads the sādhana, at ${hm(perBox.get(s.id) ?? 0)} a day`
  if (r) return `${r.name} leads the day, at ${hm(perBox.get(r.id) ?? 0)}`
  return 'What each side is made of'
}

function shareTitle(sides: Array<{ share: number | null }>): string {
  const xs = sides.map((x) => x.share).filter((v): v is number => v != null)
  if (xs.length < 2) return 'Sādhana’s share of the day'
  const half = Math.floor(xs.length / 2)
  const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
  const first = avg(xs.slice(0, half))
  const last = avg(xs.slice(xs.length - half))
  const d = Math.round(last - first)
  if (Math.abs(d) < 3) return `Sādhana held about ${Math.round(avg(xs))}% of the time given`
  return `Sādhana’s share ${d > 0 ? 'rose' : 'fell'} from ${Math.round(first)}% to ${Math.round(last)}% of the time given`
}

function loadTitle(load: Load[]): string {
  const light = load[0]!
  const heavy = load[load.length - 1]!
  const d = Math.round(heavy.spiritual - light.spiritual)
  if (Math.abs(d) < 10) return `Sādhana held at about ${hm((light.spiritual + heavy.spiritual) / 2)} however full the routine`
  return d < 0
    ? `On the heaviest routine days, sādhana fell to ${hm(heavy.spiritual)}, from ${hm(light.spiritual)} on the lightest`
    : `On the heaviest routine days, sādhana rose to ${hm(heavy.spiritual)}, from ${hm(light.spiritual)} on the lightest`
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
  const a = m.a.spiritual ?? 0
  const b = m.b.spiritual ?? 0
  const [hi, lo] = a >= b ? [m.a, m.b] : [m.b, m.a]
  const d = Math.round(Math.abs(a - b))
  if (d < 5) return `${m.question} leaves the sādhana where it was`
  return `${hi.label} held ${hm(d)} more sādhana than ${lo.label.toLowerCase()}`
}

function weekdayTitle(weekdays: Array<{ name: string; days: number; byCategory: Record<CategoryKey, number> }>): string {
  const live = weekdays.filter((w) => w.days > 0)
  if (live.length < 2) return 'By day of the week'
  const rest = (w: typeof live[number]) => REST.reduce((s, k) => s + w.byCategory[k], 0)
  const most = live.reduce((a, b) => (b.byCategory.s > a.byCategory.s ? b : a))
  const busiest = live.reduce((a, b) => (rest(b) > rest(a) ? b : a))
  if (!most.byCategory.s) return `${busiest.name} carries the most`
  if (most.name === busiest.name || !rest(busiest)) return `${most.name} carries the most, sādhana and the rest alike`
  return `${most.name} holds the most sādhana, ${busiest.name} the most of the rest`
}
