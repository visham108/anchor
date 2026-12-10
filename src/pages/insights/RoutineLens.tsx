import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarRows, DataTable, DayGrid, Figure, TimeLine } from '../../components/charts'
import { Donut, StackedColumns, Tiles } from '../../components/figures'
import { Seg } from '../../components/ui'
import { formatDay, hm } from '../../lib/date'
import { CATEGORIES, type CategoryKey } from '../../lib/types'
import {
  boxStats, categorySplit, engagedPerDay, routineBuckets, routineDays, trackedCount, weekdayByCategory,
} from '../../lib/insights/boxes'
import { bucketize, bucketLabel, bucketName, defaultGrain, GRAINS, type Grain } from '../../lib/insights/trend'
import { rangeDays, settledDays, type Range } from '../../lib/insights/range'
import { useStore } from '../../state/store'
import { shares } from '../../lib/percent'

const ORDER: CategoryKey[] = ['s', 'm', 'f', 'b', 'p']
const STACKS = ORDER.map((k) => ({ key: k, name: CATEGORIES[k], colour: `var(--${k})` }))

const STATE_WORD: Record<string, string> = {
  met: 'minimum met',
  partial: 'part of the minimum',
  empty: 'nothing logged',
  resting: 'resting',
  untracked: 'nothing recorded',
}

/**
 * The whole routine: every box, in time given. No scores here — the sādhana
 * lens scores; this one shows where the hours went and how the days compare.
 */
export function RoutineLens({ range }: { range: Range }) {
  const { activities, config, dayFor, today } = useStore()
  const navigate = useNavigate()

  const stats = useMemo(
    () => boxStats(activities, dayFor, config, range, today),
    [activities, dayFor, config, range, today],
  )
  const totals = useMemo(
    () => engagedPerDay(activities, dayFor, config, range, today),
    [activities, dayFor, config, range, today],
  )
  const split = useMemo(() => categorySplit(stats), [stats])
  const daysAll = useMemo(
    () => routineDays(activities, dayFor, config, range, today),
    [activities, dayFor, config, range, today],
  )
  const [grainChoice, setGrain] = useState<Grain | null>(null)
  const grain = grainChoice ?? defaultGrain(daysAll.length)
  const buckets = useMemo(() => routineBuckets(daysAll, grain), [daysAll, grain])
  const weekdays = useMemo(() => weekdayByCategory(daysAll), [daysAll])
  const dates = rangeDays(range)
  const tracked = trackedCount(totals)
  const settled = settledDays(range, today).length

  const allMinutes = stats.reduce((s, b) => s + b.totalMinutes, 0)
  const allMet = stats.reduce((s, b) => s + b.metDays, 0)
  const allAsked = stats.reduce((s, b) => s + b.askedDays, 0)
  const recorded = daysAll.filter((d) => d.tracked && !d.isToday)
  const settledMinutes = recorded.reduce((s, d) => s + d.minutes, 0)
  const perDay = recorded.length ? settledMinutes / recorded.length : 0
  const best = recorded.reduce<typeof recorded[number] | null>((a, d) => (!a || d.minutes > a.minutes ? d : a), null)
  const beyondAll = stats.reduce((s, b) => s + b.beyondMinutes, 0)
  // One way of averaging throughout: over the recorded days, today left out.
  const aDay = (b: (typeof stats)[number]) =>
    recorded.length ? b.cells.reduce((sum, c) => sum + (c.isToday ? 0 : c.minutes), 0) / recorded.length : 0
  const engaged = bucketize(totals, grain).map(({ key, rows }) => {
    const rec = rows.filter((t) => t.tracked && !t.isToday)
    const asked = grain === 'day' ? rows : rec.length ? rec : rows
    return {
      key,
      minutes: rec.length ? rec.reduce((sum, t) => sum + t.minutes, 0) / rec.length : grain === 'day' && rows[0]?.tracked ? rows[0].minutes : null,
      budget: asked.reduce((sum, t) => sum + t.budget, 0) / Math.max(1, asked.length),
    }
  })
  const largest = split.slice().sort((a, b) => b.minutes - a.minutes)[0]
  const splitTotal = split.reduce((s, p) => s + p.minutes, 0)
  const axis = (k: string) => bucketLabel(k, grain)
  const tip = (k: string) => bucketName(k, grain)
  const grainWord = GRAINS.find((g) => g.value === grain)?.label.toLowerCase() ?? 'daily'
  // Boxes in category order, then by time, so the breakdown reads as groups.
  const byBox = stats
    .slice()
    .sort((a, b) => ORDER.indexOf(a.activity.category) - ORDER.indexOf(b.activity.category) || b.totalMinutes - a.totalMinutes)
  // Each box's share of the time given, adding up to exactly 100.
  const boxPcs = shares(byBox.map((b) => b.totalMinutes))
  const boxShare = new Map(byBox.map((b, i) => [b.activity.id, boxPcs[i] ?? 0]))

  if (tracked === 0) {
    return (
      <p className="empty wide">
        Nothing was recorded in {range.label}. Try a wider range.
      </p>
    )
  }

  return (
    <>
      <Figure
        wide
        title={`${hm(allMinutes)} given across ${tracked} of ${settled} days`}
        note={`Minimums were met ${allMet} times out of ${allAsked} they were asked for. Today is shown everywhere and counted nowhere.`}
        table={
          <DataTable
            columns={[
              { key: 'box', label: 'Box', lead: true },
              { key: 'met', label: 'Met' },
              { key: 'avg', label: 'A day' },
              { key: 'total', label: 'Total' },
              { key: 'beyond', label: 'Beyond' },
            ]}
            rows={stats.map((b) => ({
              box: b.activity.name,
              met: `${b.metDays} of ${b.askedDays}`,
              avg: hm(aDay(b)),
              total: hm(b.totalMinutes),
              beyond: b.beyondMinutes ? hm(b.beyondMinutes) : '—',
            }))}
          />
        }
      >
        <Tiles
          items={[
            { key: 'day', value: hm(perDay), label: 'A recorded day', note: `over ${recorded.length} ${recorded.length === 1 ? 'day' : 'days'}` },
            { key: 'imm', value: `${((perDay / 1440) * 100).toFixed(1)}%`, label: 'Total immersion', note: 'of the 24 hours, every box' },
            { key: 'met', value: allAsked ? `${Math.round((allMet / allAsked) * 100)}%` : '—', label: 'Minimums met', note: `${allMet} of ${allAsked}` },
            { key: 'beyond', value: hm(beyondAll), label: 'Beyond the minimums', note: 'in all', lit: beyondAll > 0 },
            { key: 'best', value: best ? hm(best.minutes) : '—', label: 'The fullest day', note: best ? formatDay(best.date, { weekday: 'short', year: undefined }) : undefined },
          ]}
        />
        <div className="sum" style={{ marginTop: 28 }}>
          <span className="hd">Box</span>
          <span className="hd tk">How the days went</span>
          <span className="hd r">Met</span>
          <span className="hd r">A day</span>
          <span className="hd r">Total</span>
          {stats.map((b) => (
            <div className="sr" key={b.activity.id}>
              <span className="snm">
                <span className="dot" style={{ background: `var(--${b.activity.category})` }} />
                {b.activity.name}
              </span>
              <span className="ticks tk" aria-hidden="true">
                {b.cells.slice(-28).map((c) => (
                  <i
                    key={c.date}
                    style={{
                      background:
                        c.state === 'met' ? `var(--${b.activity.category})`
                          : c.state === 'partial' ? `color-mix(in srgb, var(--${b.activity.category}) 45%, var(--track))`
                            : undefined,
                      opacity: c.isToday ? 0.45 : 1,
                    }}
                  />
                ))}
              </span>
              <span className="r">{b.metDays} of {b.askedDays}</span>
              <span className="r">{hm(aDay(b))}</span>
              <span className="r">{hm(b.totalMinutes)}</span>
            </div>
          ))}
          <span className="div" />
          <div className="sr all">
            <span className="snm">Every box</span>
            <span className="tk" />
            <span className="r">{allMet} of {allAsked}</span>
            <span className="r">{hm(perDay)}</span>
            <span className="r">{hm(allMinutes)}</span>
          </div>
        </div>
      </Figure>

      <Figure
        wide
        title={largest && splitTotal ? `${CATEGORIES[largest.key]} took the largest share, ${Math.round((largest.minutes / splitTotal) * 100)}% of the time given` : 'Where the time went'}
        note="Every minute logged in range, by category, and by box within each category. The ring is the categories; the bars beside it are the boxes, in their category's colour."
        table={
          <DataTable
            columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'c', label: 'Category' }, { key: 'm', label: 'Total' }, { key: 'd', label: 'A recorded day' }, { key: 's', label: 'Share' }]}
            rows={byBox.map((b) => ({
              b: b.activity.name,
              c: CATEGORIES[b.activity.category],
              m: hm(b.totalMinutes),
              d: hm(aDay(b)),
              s: splitTotal ? `${boxShare.get(b.activity.id) ?? 0}%` : '—',
            }))}
          />
        }
      >
        <div className="where">
          <Donut
            label="Time by category"
            format={hm}
            centre={<><b>{hm(perDay)}</b><span>a recorded day</span></>}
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
                      <span className="v">{hm(aDay(b))}</span>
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
        title="Every box against every day"
        note="A filled cell met its minimum; a part-filled one came short. A dashed cell was a rest; an outline means nothing was recorded. The gold dot marks a day you went beyond. Tap a cell to open that day."
        table={
          <DataTable
            columns={[
              { key: 'box', label: 'Box', lead: true },
              { key: 'met', label: 'Days met' },
              { key: 'part', label: 'Part' },
              { key: 'none', label: 'Nothing' },
              { key: 'rest', label: 'Resting' },
            ]}
            rows={stats.map((b) => ({
              box: b.activity.name,
              met: b.cells.filter((c) => c.state === 'met').length,
              part: b.cells.filter((c) => c.state === 'partial').length,
              none: b.cells.filter((c) => c.state === 'empty').length,
              rest: b.cells.filter((c) => c.state === 'resting').length,
            }))}
          />
        }
      >
        <DayGrid
          dates={dates}
          today={today}
          colourOf={(id) => `var(--${stats.find((s) => s.activity.id === id)?.activity.category ?? 's'})`}
          onPick={(date) => navigate(`/day/${date}`)}
          rows={stats.map((b) => ({
            id: b.activity.id,
            name: b.activity.name,
            cells: b.cells.map((c) => ({
              date: c.date,
              state: c.state,
              progress: c.progress,
              beyond: c.beyond,
              isToday: c.isToday,
              title: `${b.activity.name}, ${formatDay(c.date)} — ${STATE_WORD[c.state]}${
                c.state === 'partial' || c.state === 'met' ? ` (${hm(c.minutes)} of ${hm(c.target)})` : ''
              }`,
            })),
          }))}
        />
        <div className="key">
          <span><span className="c m"><i style={{ height: '100%', background: 'var(--s)' }} /></span>Met</span>
          <span><span className="c"><i style={{ height: '45%', background: 'var(--s)' }} /></span>Part</span>
          <span><span className="c" />Nothing logged</span>
          <span><span className="c o" />Resting</span>
          <span><span className="c u" />Not recorded</span>
          <span><span className="c x" />Beyond</span>
        </div>
      </Figure>

      <div className="insBar wide">
        <h2>Over time</h2>
        <Seg label="Show by" value={grain} options={GRAINS} onChange={setGrain} />
      </div>

      <Figure
        wide
        title="A recorded day, period by period"
        note={`How a recorded day was spent, ${grainWord}${grain === 'day' ? '' : ', averaged over the days recorded'}, by category. Hover a column for its parts.`}
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Period', lead: true }, ...ORDER.map((k) => ({ key: k, label: CATEGORIES[k] })), { key: 't', label: 'In all' }]}
            rows={buckets.map((b) => ({
              d: tip(b.key),
              ...Object.fromEntries(ORDER.map((k) => [k, b.days ? hm(b.byCategory[k]) : '—'])),
              t: b.days ? hm(b.minutes) : '—',
            }))}
          />
        }
      >
        <StackedColumns
          format={hm}
          minutes
          tipTitle={tip}
          stacks={STACKS}
          columns={buckets.map((b) => ({ key: b.key, label: axis(b.key), parts: b.byCategory }))}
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
            {
              id: 'budget',
              name: 'The day’s minimums',
              colour: 'var(--mute)',
              dashed: true,
              points: engaged.map((t) => ({ x: t.key, y: t.budget })),
            },
            {
              id: 'engaged',
              name: 'Engaged',
              colour: 'var(--ink)',
              area: true,
              points: engaged.map((t) => ({ x: t.key, y: t.minutes })),
            },
          ]}
        />
      </Figure>

      <Figure
        title="Each box against its minimum"
        note="The bar is a recorded day's average; the hairline is the minimum it was asked for, averaged over the days it was asked: off days, Ekādaśī and rest days each count at their own figure."
        table={
          <DataTable
            columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'a', label: 'A day' }, { key: 't', label: 'Minimum' }]}
            rows={stats.map((b) => ({
              b: b.activity.name,
              a: hm(aDay(b)),
              t: hm(b.askedMinimum),
            }))}
          />
        }
      >
        <BarRows
          format={hm}
          rows={stats.map((b) => ({
            key: b.activity.id,
            label: b.activity.name,
            value: aDay(b),
            target: b.askedMinimum,
            colour: `var(--${b.activity.category})`,
            note: `${hm(aDay(b))} of ${hm(b.askedMinimum)}`,
          }))}
        />
      </Figure>

      <Figure
        title={metTitle(buckets)}
        note={`The share of the day's minimums that were met, ${grainWord}, over recorded days. The marks name the best and the weakest; the dotted line is the average.`}
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Period', lead: true }, { key: 'm', label: 'Met' }, { key: 'n', label: 'Days recorded' }]}
            rows={buckets.map((b) => ({ d: tip(b.key), m: b.metShare == null ? '—' : `${Math.round(b.metShare)}%`, n: b.days }))}
          />
        }
      >
        <TimeLine
          format={(v) => `${Math.round(v)}%`}
          max={100}
          xLabel={axis}
          tipLabel={tip}
          marks="met"
          series={[{ id: 'met', name: 'Minimums met', colour: 'var(--b)', area: true, points: buckets.map((b) => ({ x: b.key, y: b.metShare })) }]}
        />
      </Figure>

      <Figure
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

      <Figure
        wide
        title="Runs of days at the minimum"
        note="A rest day neither breaks a run nor extends it — the box was not asked for."
      >
        <div className="streaks">
          {stats
            .slice()
            .sort((a, b) => b.currentRun - a.currentRun || b.longestRun - a.longestRun)
            .map((b) => (
              <div className={b.currentRun > 0 ? 'stk lit' : 'stk'} key={b.activity.id}>
                <b>{b.currentRun}</b>
                <span>{b.activity.name}</span>
                <small>Longest {b.longestRun}</small>
              </div>
            ))}
        </div>
      </Figure>
    </>
  )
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

function metTitle(buckets: Array<{ metShare: number | null }>): string {
  const live = buckets.filter((b) => b.metShare != null)
  if (!live.length) return 'Minimums met'
  const avg = live.reduce((s, b) => s + (b.metShare ?? 0), 0) / live.length
  return `${Math.round(avg)}% of the minimums were met`
}
