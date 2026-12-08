import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarRows, Columns, DataTable, DayGrid, Figure, SplitBar, TimeLine } from '../../components/charts'
import { formatDay, hm } from '../../lib/date'
import { CATEGORIES, type CategoryKey } from '../../lib/types'
import { boxStats, byWeekday, categorySplit, engagedPerDay, trackedCount } from '../../lib/insights/boxes'
import { rangeDays, settledDays, type Range } from '../../lib/insights/range'
import { useStore } from '../../state/store'

const STATE_WORD: Record<string, string> = {
  met: 'minimum met',
  partial: 'part of the minimum',
  empty: 'nothing logged',
  resting: 'resting',
  untracked: 'nothing recorded',
}

export function BoxesLens({ range }: { range: Range }) {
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
  const weekdays = useMemo(() => byWeekday(totals), [totals])
  const dates = rangeDays(range)
  const tracked = trackedCount(totals)
  const settled = settledDays(range, today).length

  const allMinutes = stats.reduce((s, b) => s + b.totalMinutes, 0)
  const allMet = stats.reduce((s, b) => s + b.metDays, 0)
  const allAsked = stats.reduce((s, b) => s + b.askedDays, 0)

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
              avg: hm(b.averageMinutes),
              total: hm(b.totalMinutes),
              beyond: b.beyondMinutes ? hm(b.beyondMinutes) : '—',
            }))}
          />
        }
      >
        <div className="sum">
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
              <span className="r">{hm(b.averageMinutes)}</span>
              <span className="r">{hm(b.totalMinutes)}</span>
            </div>
          ))}
          <span className="div" />
          <div className="sr all">
            <span className="snm">Every box</span>
            <span className="tk" />
            <span className="r">{allMet} of {allAsked}</span>
            <span className="r">{hm(settled ? allMinutes / settled : 0)}</span>
            <span className="r">{hm(allMinutes)}</span>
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

      <Figure
        title={`${CATEGORIES[(split.slice().sort((a, b) => b.minutes - a.minutes)[0]?.key ?? 's') as CategoryKey]} took the largest share`}
        note="Every minute logged in the range, by category."
        table={
          <DataTable
            columns={[{ key: 'c', label: 'Category', lead: true }, { key: 'm', label: 'Total' }, { key: 's', label: 'Share' }]}
            rows={split.map((p) => ({
              c: CATEGORIES[p.key],
              m: hm(p.minutes),
              s: `${Math.round(p.share * 100)}%`,
            }))}
          />
        }
      >
        <SplitBar
          format={hm}
          parts={split.map((p) => ({ key: p.key, name: CATEGORIES[p.key], value: p.minutes, colour: `var(--${p.key})` }))}
        />
      </Figure>

      <Figure
        title="Minutes engaged each day"
        note="Against the day's own budget, which moves with Ekādaśī and rest days."
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Day', lead: true }, { key: 'm', label: 'Engaged' }, { key: 'b', label: 'Budget' }]}
            rows={totals.map((t) => ({ d: formatDay(t.date), m: t.tracked ? hm(t.minutes) : '—', b: hm(t.budget) }))}
          />
        }
      >
        <TimeLine
          format={(v) => hm(v)}
          markLast
          minutes
          series={[
            {
              id: 'budget',
              name: 'The day’s minimums',
              colour: 'var(--mute)',
              dashed: true,
              points: totals.map((t) => ({ x: t.date, y: t.budget })),
            },
            {
              id: 'engaged',
              name: 'Engaged',
              colour: 'var(--s)',
              area: true,
              points: totals.map((t) => ({ x: t.date, y: t.tracked ? t.minutes : null })),
            },
          ]}
        />
      </Figure>

      <Figure
        title="Each box against its minimum"
        note="The bar is the daily average; the hairline is the minimum it was measured against."
        table={
          <DataTable
            columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'a', label: 'A day' }, { key: 't', label: 'Minimum' }]}
            rows={stats.map((b) => ({
              b: b.activity.name,
              a: hm(b.averageMinutes),
              t: hm(b.activity.minWork),
            }))}
          />
        }
      >
        <BarRows
          format={hm}
          rows={stats.map((b) => ({
            key: b.activity.id,
            label: b.activity.name,
            value: b.averageMinutes,
            target: b.activity.minWork,
            colour: `var(--${b.activity.category})`,
            note: `${hm(b.averageMinutes)} of ${hm(b.activity.minWork)}`,
          }))}
        />
      </Figure>

      <Figure
        title={bestWeekday(weekdays)}
        note="Average minutes engaged, by day of the week, over the tracked days in range."
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Day', lead: true }, { key: 'a', label: 'Average' }, { key: 'n', label: 'Days' }]}
            rows={weekdays.map((w) => ({ d: w.name, a: hm(w.average), n: w.days }))}
          />
        }
      >
        <Columns
          format={hm}
          colour="var(--m)"
          minutes
          bars={weekdays.map((w) => ({
            key: w.name,
            label: w.name,
            value: w.average,
            dim: w.days === 0,
            title: `${w.name}: ${hm(w.average)} over ${w.days} ${w.days === 1 ? 'day' : 'days'}`,
          }))}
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
                <span>
                  {b.activity.name} · best {b.longestRun}
                </span>
              </div>
            ))}
        </div>
      </Figure>
    </>
  )
}

function bestWeekday(weekdays: ReturnType<typeof byWeekday>): string {
  const live = weekdays.filter((w) => w.days > 0)
  if (!live.length) return 'By day of the week'
  const best = live.reduce((a, b) => (b.average > a.average ? b : a))
  const worst = live.reduce((a, b) => (b.average < a.average ? b : a))
  if (best.name === worst.name) return 'By day of the week'
  return `${best.name} carries the most, ${worst.name} the least`
}
