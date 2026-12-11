import { useMemo, useState } from 'react'
import { BarRows, DataTable, Figure, SplitBar, TimeLine } from '../../components/charts'
import { StackedColumns, Tiles } from '../../components/figures'
import { Seg } from '../../components/ui'
import { formatDay, hm, weekday, WEEKDAY_NAMES } from '../../lib/date'
import { CATEGORIES, type CategoryKey } from '../../lib/types'
import { boxStats } from '../../lib/insights/boxes'
import {
  dayRows, habits, SIDE_MIN, settledRows, whatChanged, whatMovesADay, windowBefore, type DayRow, type Influence,
} from '../../lib/insights/routine'
import { median, type Measure } from '../../lib/insights/sadhana'
import { bucketize, bucketLabel, bucketName, defaultGrain, GRAINS, type Grain } from '../../lib/insights/trend'
import { rangeDays, type Range } from '../../lib/insights/range'
import { useStore } from '../../state/store'
import { shares } from '../../lib/percent'
import { daysWord, HabitsFigure, signed } from './parts'

/** The routine is every box outside sādhana: work and growth, family, body, projects. */
const REST: CategoryKey[] = ['m', 'f', 'b', 'p']
const STACKS = REST.map((k) => ({ key: k, name: CATEGORIES[k], colour: `var(--${k})` }))

function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q
  const lo = Math.floor(at)
  const hi = Math.ceil(at)
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo)
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/**
 * The routine on its own, read the way the Sādhana lens reads sādhana: how
 * much of it there is and of what, the period at a glance, how it moves over
 * time box by box, which days carry it, what moves it, and which habits are
 * holding. Sādhana is left to its own lens, and the two meet in Balance.
 *
 * The routine is counted from the first day anything in it was recorded, and
 * each box from its own first day, so a box begun later never thins the day.
 */
export function RoutineLens({ range }: { range: Range }) {
  const { activities, config, dayFor, today } = useStore()
  const live = useMemo(() => activities.filter((a) => a.enabled), [activities])
  const boxes = useMemo(() => live.filter((a) => a.category !== 's').sort((a, b) => REST.indexOf(a.category) - REST.indexOf(b.category) || a.position - b.position), [live])

  const dates = useMemo(() => rangeDays(range), [range])
  const rows = useMemo(() => dayRows(activities, dayFor, config, dates, today), [activities, dayFor, config, dates, today])
  const before = useMemo(
    () => (range.preset === 'all' ? [] : dayRows(activities, dayFor, config, windowBefore(dates), today)),
    [activities, dayFor, config, dates, today, range.preset],
  )
  const stats = useMemo(() => boxStats(activities, dayFor, config, range, today), [activities, dayFor, config, range, today])
  const kept = useMemo(() => habits(activities, rows, today), [activities, rows, today])
  const change = useMemo(() => whatChanged(activities, rows, before), [activities, rows, before])

  const [measure, setMeasure] = useState<Measure>('average')
  const [grainChoice, setGrain] = useState<Grain | null>(null)
  const grain = grainChoice ?? defaultGrain(dates.length)

  const sinceOf = new Map(kept.map((h) => [h.activity.id, h.since]))
  const used = boxes.filter((a) => sinceOf.get(a.id))
  const restSince = used.map((a) => sinceOf.get(a.id)!).sort()[0] ?? null
  const settledAll = settledRows(rows)
  const days = restSince ? settledAll.filter((r) => r.date >= restSince) : []
  const inRoutine = restSince ? rows.filter((r) => r.date >= restSince) : []
  const moves = whatMovesADay(inRoutine)

  if (!restSince || !days.length) {
    return (
      <p className="empty wide">
        Nothing outside sādhana was recorded in {range.label}. The Sādhana and Balance lenses hold what was.
      </p>
    )
  }

  // A box's day, averaged or the middle value, over the recorded days from its first.
  const boxDays = (id: string) => {
    const since = sinceOf.get(id)
    return since ? days.filter((r) => r.date >= since) : []
  }
  const aDay = (id: string) => avg(boxDays(id).map((r) => r.byBox[id] ?? 0)) ?? 0
  const midDay = (id: string) => median(boxDays(id).map((r) => r.byBox[id] ?? 0)) ?? 0
  const perBox = new Map(used.map((a) => [a.id, aDay(a.id)]))
  const catDay = (k: CategoryKey) => used.filter((a) => a.category === k).reduce((s, a) => s + (perBox.get(a.id) ?? 0), 0)
  const restDay = REST.reduce((s, k) => s + catDay(k), 0)
  const topCat = REST.reduce((a, b) => (catDay(b) > catDay(a) ? b : a))

  const sorted = days.map((r) => r.rest).sort((a, b) => a - b)
  const typical = quantile(sorted, 0.5)
  const fullest = days.reduce((a, r) => (r.rest > a.rest ? r : a))
  const withRoutine = days.filter((r) => r.rest > 0).length
  const work = avg(days.filter((r) => !r.off).map((r) => r.rest))
  const off = avg(days.filter((r) => r.off).map((r) => r.rest))

  const boxChanges = change ? change.boxes.filter((b) => b.activity.category !== 's') : []
  const restChange = change ? boxChanges.reduce((s, b) => s + b.delta, 0) : null
  const grew = boxChanges.filter((b) => Math.round(b.delta) >= 1).slice(0, 4)
  const fell = boxChanges.filter((b) => Math.round(b.delta) <= -1).reverse().slice(0, 4)
  const n = dates.length

  const axis = (k: string) => bucketLabel(k, grain)
  const tip = (k: string) => bucketName(k, grain)
  const grainWord = GRAINS.find((g) => g.value === grain)?.label.toLowerCase() ?? 'daily'

  const buckets = bucketize(rows, grain).map(({ key, rows: rs }) => {
    const rec = rs.filter((r) => r.tracked && !r.isToday && r.date >= restSince)
    const box: Record<string, number | null> = {}
    for (const a of used) {
      const since = sinceOf.get(a.id)!
      box[a.id] = avg(rec.filter((r) => r.date >= since).map((r) => r.byBox[a.id] ?? 0))
    }
    return {
      key,
      days: rec.length,
      rest: avg(rec.map((r) => r.rest)),
      asked: avg((rec.length ? rec : rs.filter((r) => r.date >= restSince)).map((r) => r.restAsked)),
      box,
    }
  })
  // The line starts where the routine does, so the axis is not mostly empty.
  const firstAt = Math.max(0, buckets.findIndex((b) => b.rest != null))
  const shown = buckets.slice(firstAt)
  const boxMax = Math.max(0, ...shown.flatMap((b) => used.map((a) => b.box[a.id] ?? 0)))
  const boxTop = Math.max(30, Math.ceil(boxMax / 30) * 30)

  const weekdays = [1, 2, 3, 4, 5, 6, 0].map((w) => {
    const on = days.filter((r) => weekday(r.date) === w)
    const byCategory = {} as Record<CategoryKey, number>
    for (const k of REST) byCategory[k] = avg(on.map((r) => catOf(r, k, boxes))) ?? 0
    return { weekday: w, name: WEEKDAY_NAMES[w]!, days: on.length, byCategory }
  })

  const restGap = (m: Influence) => Math.abs((m.a.rest ?? 0) - (m.b.rest ?? 0))
  const ready = moves.filter((m) => m.enough).sort((x, y) => restGap(y) - restGap(x))
  const waiting = moves.filter((m) => !m.enough)
  const routineStats = stats.filter((b) => b.activity.category !== 's')

  return (
    <>
      <Figure
        wide
        title={`${hm(restDay)} a day went to the routine, most of it ${CATEGORIES[topCat].toLowerCase()}`}
        note={`Counted from ${formatDay(restSince, { year: undefined })}, the first day anything outside sādhana was recorded: ${daysWord(days.length)}. Each box is averaged from its own first day, and the categories are those averages added up. Today is shown and not counted.`}
        table={
          <DataTable
            columns={[{ key: 'c', label: 'Category', lead: true }, { key: 'd', label: 'A day' }, { key: 's', label: 'Share of the routine' }]}
            rows={REST.map((k, i) => ({ c: CATEGORIES[k], d: hm(catDay(k)), s: restDay ? `${shares(REST.map(catDay))[i]}%` : '—' }))}
          />
        }
      >
        <SplitBar
          format={(v) => `${hm(v)} a day`}
          parts={REST.map((k) => ({ key: k, name: CATEGORIES[k], value: catDay(k), colour: `var(--${k})` }))}
        />
        <Tiles
          items={[
            { key: 'day', value: hm(restDay), label: 'The routine a day', note: restChange == null ? undefined : boxChanges.every((b) => b.before === 0) ? `begun in this period` : `${signed(restChange)} on the ${n} days before`, lit: true },
            { key: 'typ', value: hm(typical), label: 'A typical routine day', note: days.length > 3 ? `half fall between ${hm(quantile(sorted, 0.25))} and ${hm(quantile(sorted, 0.75))}` : 'the middle day' },
            { key: 'full', value: hm(fullest.rest), label: 'The fullest', note: formatDay(fullest.date, { weekday: 'short', year: undefined }) },
            { key: 'with', value: `${withRoutine} of ${days.length}`, label: 'Days with any routine' },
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
                      <b>{b.isNew ? `new, ${hm(perBox.get(b.activity.id) ?? b.now)} a day` : `${signed(b.delta)} a day`}</b>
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
        title={`The period at a glance, as ${measure === 'average' ? 'an average' : 'a median'}`}
        note={measure === 'average'
          ? 'Each box averaged over the recorded days from its first; work and non-work days over the routine’s days.'
          : 'The middle recorded day for each box, from its first, which a few unusual days do not move. A box kept on fewer than half the days has a middle of nothing.'}
        aside={<Seg label="Measure" value={measure} options={[{ value: 'average', label: 'Average' }, { value: 'median', label: 'Median' }]} onChange={setMeasure} />}
      >
        <Tiles
          items={[
            ...used.map((a) => ({ key: a.id, value: hm(measure === 'average' ? aDay(a.id) : midDay(a.id)), label: a.name, note: CATEGORIES[a.category] })),
            { key: 'work', value: work == null ? '—' : hm(work), label: 'A work day', note: 'all routine' },
            { key: 'off', value: off == null ? '—' : hm(off), label: 'A non-work day', note: 'all routine' },
          ]}
        />
      </Figure>

      <div className="insBar wide">
        <h2>Over time</h2>
        <Seg label="Show by" value={grain} options={GRAINS} onChange={setGrain} />
      </div>

      <Figure
        wide
        title={grain === 'day' ? 'The routine each day, against its minimums' : `The routine, ${grainWord}, against its minimums`}
        note={`A recorded day’s routine${grain === 'day' ? '' : ', averaged over the recorded days'}, with its highest, lowest and average marked. The dashed line is what the routine boxes asked of the day, which moves with Ekādaśī and non-work days.`}
        table={
          <DataTable
            columns={[{ key: 'd', label: grain === 'day' ? 'Day' : 'Period', lead: true }, { key: 'r', label: 'Routine' }, { key: 'a', label: 'Minimums' }, { key: 'n', label: 'Days' }]}
            rows={shown.map((b) => ({ d: tip(b.key), r: b.rest == null ? '—' : hm(b.rest), a: b.asked == null ? '—' : hm(b.asked), n: b.days }))}
          />
        }
      >
        <TimeLine
          format={(v) => hm(v)}
          minutes
          xLabel={axis}
          tipLabel={tip}
          marks="routine"
          series={[
            { id: 'asked', name: 'Minimums', colour: 'var(--mute)', dashed: true, points: shown.map((b) => ({ x: b.key, y: b.asked })) },
            { id: 'routine', name: 'Routine', colour: 'var(--m)', area: true, points: shown.map((b) => ({ x: b.key, y: b.rest })) },
          ]}
        />
      </Figure>

      <Figure
        wide
        title={boxTitle(used, perBox)}
        note={`Minutes a day in each box, ${grainWord}${grain === 'day' ? '' : ' on average'}, all on one scale so the lines can be set against each other. A box’s line starts on its first day.`}
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Period', lead: true }, ...used.map((a) => ({ key: a.id, label: a.name }))]}
            rows={shown.map((b) => ({ d: tip(b.key), ...Object.fromEntries(used.map((a) => [a.id, b.box[a.id] == null ? '—' : hm(b.box[a.id]!)])) }))}
          />
        }
      >
        <div className="practices">
          {used.map((a) => (
            <div className="pr" key={a.id}>
              <h4>
                <span className="dot" style={{ background: `var(--${a.category})` }} />
                {a.name}
                <b>{hm(measure === 'average' ? aDay(a.id) : midDay(a.id))}</b>
                <small>{measure === 'average' ? 'a day' : 'a day, median'}</small>
              </h4>
              <TimeLine
                height={150}
                format={hm}
                axis={[0, boxTop / 2, boxTop]}
                max={boxTop}
                xLabel={axis}
                tipLabel={tip}
                series={[{ id: a.id, name: a.name, colour: `var(--${a.category})`, area: true, points: shown.map((b) => ({ x: b.key, y: b.box[a.id] ?? null })) }]}
              />
            </div>
          ))}
        </div>
      </Figure>

      <Figure
        title={weekdayTitle(weekdays)}
        note="A recorded day’s routine on each day of the week, by category."
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Day', lead: true }, ...REST.map((k) => ({ key: k, label: CATEGORIES[k] })), { key: 'n', label: 'Days' }]}
            rows={weekdays.map((w) => ({ d: w.name, ...Object.fromEntries(REST.map((k) => [k, hm(w.byCategory[k])])), n: w.days }))}
          />
        }
      >
        <StackedColumns
          format={hm}
          minutes
          height={260}
          stacks={STACKS}
          tipTitle={(k) => k}
          columns={weekdays.map((w) => ({ key: w.name, label: w.name, parts: w.byCategory }))}
        />
      </Figure>

      <Figure
        title="Each box against its minimum"
        note="The bar is a recorded day’s average from the day the box began; the hairline is the minimum it was asked for, averaged over the days it was asked."
        table={
          <DataTable
            columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'a', label: 'A day' }, { key: 't', label: 'Minimum' }]}
            rows={routineStats.map((b) => ({ b: b.activity.name, a: hm(perBox.get(b.activity.id) ?? 0), t: hm(b.askedMinimum) }))}
          />
        }
      >
        <BarRows
          format={hm}
          rows={routineStats.map((b) => ({
            key: b.activity.id,
            label: b.activity.name,
            value: perBox.get(b.activity.id) ?? 0,
            target: b.askedMinimum,
            colour: `var(--${b.activity.category})`,
            note: `${hm(perBox.get(b.activity.id) ?? 0)} of ${hm(b.askedMinimum)}`,
          }))}
        />
      </Figure>

      <Figure
        wide
        title={ready[0] ? moveTitle(ready[0]) : 'What moves the routine'}
        note={`The routine’s days split by what was true of them. Early and late are split at the middle of your own days. A side needs ${SIDE_MIN} days before it is shown.`}
        table={
          <DataTable
            columns={[{ key: 'q', label: 'Split', lead: true }, { key: 'a', label: 'One side' }, { key: 'b', label: 'The other' }]}
            rows={moves.map((m) => ({
              q: m.question,
              a: `${m.a.label}: ${m.a.rest == null ? '—' : hm(m.a.rest)} (${daysWord(m.a.days)})`,
              b: `${m.b.label}: ${m.b.rest == null ? '—' : hm(m.b.rest)} (${daysWord(m.b.days)})`,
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
                  rows={[m.a, m.b].map((x, i) => ({
                    key: `${m.id}-${i}`,
                    label: x.label,
                    value: x.rest ?? 0,
                    colour: i === 0 ? 'var(--m)' : 'var(--mute)',
                    note: `${hm(x.rest ?? 0)}, ${daysWord(x.days)}`,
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

      <HabitsFigure habits={kept.filter((h) => h.activity.category !== 's')} from={range.from} rangeLabel={range.label} what="routine" />
    </>
  )
}

function catOf(r: DayRow, k: CategoryKey, boxes: Array<{ id: string; category: CategoryKey }>): number {
  return boxes.filter((a) => a.category === k).reduce((s, a) => s + (r.byBox[a.id] ?? 0), 0)
}

function boxTitle(used: Array<{ id: string; name: string }>, perBox: Map<string, number>): string {
  const top = used.reduce<{ id: string; name: string } | null>((a, b) => (!a || (perBox.get(b.id) ?? 0) > (perBox.get(a.id) ?? 0) ? b : a), null)
  return top ? `${top.name} took the most time, ${hm(perBox.get(top.id) ?? 0)} a day` : 'Each box, over time'
}

function weekdayTitle(weekdays: Array<{ name: string; days: number; byCategory: Record<CategoryKey, number> }>): string {
  const live = weekdays.filter((w) => w.days > 0)
  const total = (w: typeof live[number]) => REST.reduce((s, k) => s + w.byCategory[k], 0)
  if (live.length < 2) return 'By day of the week'
  const most = live.reduce((a, b) => (total(b) > total(a) ? b : a))
  const least = live.reduce((a, b) => (total(b) < total(a) ? b : a))
  if (most.name === least.name) return 'By day of the week'
  return `${most.name} carries the most routine, ${least.name} the least`
}

function moveTitle(m: Influence): string {
  const a = m.a.rest ?? 0
  const b = m.b.rest ?? 0
  const [hi, lo] = a >= b ? [m.a, m.b] : [m.b, m.a]
  const d = Math.round(Math.abs(a - b))
  if (d < 5) return `${m.question} leaves the routine where it was`
  return `${hi.label} held ${hm(d)} more routine than ${lo.label.toLowerCase()}`
}
