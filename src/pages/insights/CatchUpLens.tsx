import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { DataTable, Figure } from '../../components/charts'
import { Tiles } from '../../components/figures'
import { Seg } from '../../components/ui'
import { formatDay, hm } from '../../lib/date'
import {
  boxLedgers, catchUpPlan, fallGrain, planCandidates, standing, PLAN_BOXES,
  type BoxLedger, type PlanBox,
} from '../../lib/insights/catchup'
import { GYM_ID } from '../../lib/insights/gym'
import { settledDays, type Range } from '../../lib/insights/range'
import { plural } from '../../lib/plural'
import { useStore } from '../../state/store'
import { ago, pc } from './parts'

const KEY = 'anchor.catchup'
type PerDay = '15' | '30' | '45' | '60'
const PER_DAY: Array<{ value: PerDay; label: string }> = [
  { value: '15', label: '15m' },
  { value: '30', label: '30m' },
  { value: '45', label: '45m' },
  { value: '60', label: '1h' },
]

interface Choice {
  perDay: PerDay
  /** Boxes switched in or out by hand; the rest follow the usual pick. */
  put: Record<string, boolean>
}

function remembered(): Choice {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Choice>
    return {
      perDay: PER_DAY.some((p) => p.value === raw.perDay) ? raw.perDay! : '30',
      put: raw.put && typeof raw.put === 'object' ? raw.put : {},
    }
  } catch {
    return { perDay: '30', put: {} }
  }
}

const day = (d: string) => formatDay(d, { weekday: 'short', year: undefined })

/**
 * What was asked of each box against what it was given: done, beyond, and
 * left wanting. Then a week's plan for making up what is still owed, and
 * where each box fell away. The rules live in lib/insights/catchup.
 */
export function CatchUpLens({ range }: { range: Range }) {
  const { activities, config, dayFor, days: stored, today } = useStore()
  const [choice, setChoice] = useState<Choice>(remembered)
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(choice))
    } catch {
      /* nothing to do if the browser will not keep it */
    }
  }, [choice])

  const ledgers = useMemo(
    () => boxLedgers(activities, stored, dayFor, config, range, today),
    [activities, stored, dayFor, config, range, today],
  )
  const candidates = useMemo(() => planCandidates(ledgers), [ledgers])
  const usual = new Set(candidates.slice(0, PLAN_BOXES).map((l) => l.activity.id))
  const isIn = (id: string) => choice.put[id] ?? usual.has(id)
  const chosen = candidates.filter((l) => isIn(l.activity.id))
  const plan = catchUpPlan(chosen, dayFor, config, today, Number(choice.perDay))

  if (!ledgers.length) {
    return (
      <p className="empty wide">
        {settledDays(range, today).length
          ? 'No box was in use in this range, so nothing was left wanting.'
          : 'This range holds only today, which is still being lived. Choose a longer one.'}
      </p>
    )
  }

  const sum = (f: (l: BoxLedger) => number) => ledgers.reduce((s, l) => s + f(l), 0)
  const asked = sum((l) => l.asked)
  const done = sum((l) => l.done)
  const short = sum((l) => l.short)
  const over = sum((l) => l.over)
  const madeUp = sum((l) => l.madeUp)
  // The gym is made up by the next session, not in minutes, so it stays out of this one.
  const owed = sum((l) => (l.activity.id === GYM_ID ? 0 : l.owed))
  const worst = ledgers[0]!
  const lapsed = ledgers.filter((l) => standing(l) === 'lapsed')
  const gym = ledgers.find((l) => standing(l) === 'sessions')
  const planned = plan.boxes.reduce((s, b) => s + b.planned, 0)

  // Bars share one scale: the whole of what each box was asked, then the time beyond it.
  const scale = Math.min(1.5, Math.max(1, ...ledgers.map((l) => (l.asked ? 1 + l.over / l.asked : 1))))
  const width = (m: number, l: BoxLedger) => (l.asked ? (m / l.asked / scale) * 100 : 0)

  return (
    <>
      <Figure
        wide
        title={short < 1
          ? `Nothing was left wanting over ${range.label}`
          : `${worst.activity.name} was left most wanting: ${hm(worst.short)} short of the ${hm(worst.asked)} asked`}
        note="Each day asks a box for that day’s own minimum. A resting day asks for nothing, today is not counted yet, and a box counts from the first day it held any time. A day with nothing recorded counts as nothing done. Time beyond the minimum makes up what the same box missed before it; it is not saved against a later miss."
        table={
          <DataTable
            columns={[
              { key: 'b', label: 'Box', lead: true }, { key: 'a', label: 'Asked' }, { key: 'd', label: 'Done' }, { key: 's', label: 'Wanting' },
              { key: 'o', label: 'Beyond' }, { key: 'm', label: 'Made up since' }, { key: 'w', label: 'Still to make up' },
              { key: 'f', label: 'Days in full' }, { key: 'p', label: 'In part' }, { key: 'n', label: 'Missed' },
            ]}
            rows={ledgers.map((l) => ({
              b: l.activity.name, a: hm(l.asked), d: hm(l.done), s: hm(l.short), o: hm(l.over), m: l.activity.id === GYM_ID ? '—' : hm(l.madeUp), w: l.activity.id === GYM_ID ? '—' : hm(l.owed),
              f: `${l.metDays} of ${l.askedDays}`, p: String(l.partDays), n: String(l.missedDays),
            }))}
          />
        }
      >
        <Tiles
          items={[
            { key: 'done', value: pc(asked ? (done / asked) * 100 : null), label: 'Of the asked time done', note: `${hm(done)} of ${hm(asked)}` },
            { key: 'over', value: hm(over), label: 'Beyond the minimums', note: madeUp >= 1 ? `${hm(madeUp)} of it made up an earlier miss` : 'none of it made up a miss' },
            { key: 'short', value: hm(short), label: 'Left wanting', note: `across ${plural(ledgers.filter((l) => l.short >= 1).length, 'box', 'boxes')}` },
            { key: 'owed', value: hm(owed), label: 'Still to make up', note: gym ? 'wanting, less what was made up, the gym aside' : 'wanting, less what was made up', lit: true },
          ]}
        />
        <ul className="cuKey" aria-hidden="true">
          <li><i className="b-done" />Done</li>
          <li><i className="b-short" />Wanting</li>
          <li><i className="b-over" />Beyond</li>
        </ul>
        <div className="cuRows">
          {ledgers.map((l) => (
            <div className="cuRow" key={l.activity.id}>
              <span className="nm">
                <span className="dot" style={{ background: `var(--${l.activity.category})` }} />
                <span>
                  {l.activity.name}
                  <small>{l.metDays} of {plural(l.askedDays, 'day')} in full{l.missedDays ? `, ${l.missedDays} missed` : ''}</small>
                </span>
              </span>
              <span className="cuBar" aria-hidden="true" style={{ color: `var(--${l.activity.category})` }}>
                {l.done > 0 && <i className="b-done" style={{ width: `${width(l.done, l)}%` }} />}
                {l.short >= 1 && <i className="b-short" style={{ width: `${width(l.short, l)}%` }} />}
                {l.over >= 1 && <i className="b-over" style={{ width: `${Math.min(width(l.over, l), 100 - 100 / scale)}%` }} />}
              </span>
              <span className="n"><b>{hm(l.done)}</b><small>done of {hm(l.asked)}</small></span>
              <span className="n"><b className={l.short >= 1 ? 'want' : undefined}>{l.short >= 1 ? hm(l.short) : '—'}</b><small>wanting</small></span>
              <span className="n"><b>{l.over >= 1 ? hm(l.over) : '—'}</b><small>beyond</small></span>
            </div>
          ))}
        </div>
      </Figure>

      <Figure
        wide
        title={!candidates.length
          ? 'Nothing here needs extra time'
          : !chosen.length
            ? 'Choose a box to make up'
            : plan.boxes.every((b) => b.clearOn)
              ? `All of it can be made up by ${day(plan.boxes.map((b) => b.clearOn!).sort().at(-1)!)}`
              : `The next seven days can make up ${hm(planned)}`}
        note={candidates.length
          ? 'The extra comes on top of each day’s minimum. No box is asked for more than double its minimum, a non-work day takes twice the extra of a work day, and boxes take turns, so no day is crowded. The plan is worked out afresh each day from what is still to make up.'
          : undefined}
        table={chosen.length ? (
          <DataTable
            columns={[{ key: 'd', label: 'Day', lead: true }, { key: 'b', label: 'Box' }, { key: 'e', label: 'Extra' }, { key: 't', label: 'With its minimum' }]}
            rows={plan.days.flatMap((d) => d.items.map((i) => ({ d: day(d.date), b: i.activity.name, e: hm(i.extra), t: hm(i.minimum + i.extra) })))}
          />
        ) : undefined}
      >
        {candidates.length > 0 && (
          <div className="cuSet">
            <div role="group" aria-label="Boxes to make up" className="cuPick">
              {candidates.map((l) => (
                <button
                  key={l.activity.id}
                  type="button"
                  aria-pressed={isIn(l.activity.id)}
                  onClick={() => setChoice((c) => ({ ...c, put: { ...c.put, [l.activity.id]: !isIn(l.activity.id) } }))}
                >
                  <span className="dot" style={{ background: `var(--${l.activity.category})` }} />
                  {l.activity.name} <small>{hm(l.owed)}</small>
                </button>
              ))}
            </div>
            <div className="cuPer">
              <span className="lab">Extra on a work day</span>
              <Seg label="Extra on a work day" value={choice.perDay} options={PER_DAY} onChange={(perDay) => setChoice((c) => ({ ...c, perDay }))} />
            </div>
          </div>
        )}
        {chosen.length > 0 && (
          <ol className="cuDays">
            {plan.days.map((d) => (
              <li key={d.date} className={d.items.length ? undefined : 'quiet'}>
                <span className="when">
                  {d.date === today ? <Link to="/today">Today</Link> : day(d.date)}
                  {d.off && <small>non-work day</small>}
                </span>
                <span className="what">
                  {d.items.length ? d.items.map((i) => (
                    <span className="it" key={i.activity.id}>
                      <span className="dot" style={{ background: `var(--${i.activity.category})` }} />
                      <span>
                        {i.activity.name} <b>+{extraWord(i.activity.id, i.extra, config.minutesPerRound)}</b>
                        <small>
                          {hm(i.minimum + i.extra)} in all{d.date === today && i.soFar > 0 ? `, ${hm(i.soFar)} so far` : ''}
                        </small>
                      </span>
                    </span>
                  )) : 'Minimums only'}
                </span>
              </li>
            ))}
          </ol>
        )}
        <ul className="cuAdvice">
          {plan.boxes.map((b) => <li key={b.activity.id}><b>{b.activity.name}.</b> {outcome(b)}{minimumFirst(ledgers.find((l) => l.activity.id === b.activity.id))}</li>)}
          {lapsed.map((l) => (
            <li key={l.activity.id}>
              <b>{l.activity.name}.</b> Last done {ago(l.daysSince!)}. Begin again with its {hm(l.activity.minWork)} a day; extra time can wait until that holds.
            </li>
          ))}
          {gym && (
            <li>
              <b>{gym.activity.name}.</b> {gym.missedDays ? `${plural(gym.missedDays, 'planned day')} missed` : `${hm(gym.owed)} short`}. A longer session does not make up a missed one, so just keep the next planned days. <Link to="/insights?lens=gym">See the Gym lens</Link>.
            </li>
          )}
          {!candidates.length && !lapsed.length && !gym && <li>Every box in use is at its minimum, or has made up what it missed.</li>}
        </ul>
      </Figure>

      <FallingOff ledgers={ledgers} range={range} counted={settledDays(range, today).length} />
    </>
  )
}

/** Japa's extra in rounds, everything else in time. */
function extraWord(id: string, extra: number, perRound: number): string {
  return id === 'japa' ? `${plural(Math.round(extra / perRound), 'round')}` : hm(extra)
}

function outcome(b: PlanBox): string {
  if (b.clearOn) return `${hm(b.owed)} to make up, done by ${day(b.clearOn)}.`
  if (b.planned <= 0) return `${hm(b.owed)} to make up, but this week has no room for it. Take out another box, or allow more extra a day.`
  // Another week or two would do it, or it is past the point of chasing.
  const weeks = Math.ceil(b.owed / b.planned)
  if (weeks <= 3) return `${hm(b.planned)} of the ${hm(b.owed)} this week. The rest would take about ${plural(weeks - 1, 'more week', 'more weeks')} at this pace.`
  return `${hm(b.planned)} of the ${hm(b.owed)} this week. The rest is more than is worth chasing: let it go, and keep the daily minimum from here.`
}

/** Extra on top of a minimum that is seldom met is not a plan: say which comes first. */
function minimumFirst(l: BoxLedger | undefined): string {
  if (!l || l.askedDays < 5 || l.metDays / l.askedDays >= 1 / 3) return ''
  return ` Its minimum was met on ${l.metDays} of ${l.askedDays} days, so see to that first and treat the extra as a bonus.`
}

/** Where each box fell away: its share of the asked time over the range, and against the window before. */
function FallingOff({ ledgers, range, counted }: { ledgers: BoxLedger[]; range: Range; counted: number }) {
  const rows = ledgers
    .filter((l) => l.short >= 1 && l.kept != null)
    .map((l) => ({ l, change: l.keptBefore == null ? null : l.kept! - l.keptBefore }))
    .sort((x, y) => (x.change ?? 0) - (y.change ?? 0) || y.l.missedInARow - x.l.missedInARow || y.l.short - x.l.short)
  if (!rows.length) return null
  const fell = rows.find((r) => r.change != null && Math.round(r.change) < 0)
  const run = rows.reduce((a, r) => (r.l.missedInARow > a.l.missedInARow ? r : a))
  const count = fallGrain(counted)
  return (
    <Figure
      wide
      title={fell
        ? `${fell.l.activity.name} has fallen off most: ${pc(fell.l.keptBefore)} of its asked time before, ${pc(fell.l.kept)} now`
        : run.l.missedInARow > 1
          ? `${run.l.activity.name} has been missed ${plural(run.l.missedInARow, 'day')} in a row`
          : 'No box has fallen off against the same stretch before'}
      note={`Each bar is one ${count}: how much of the asked time was done. A full bar is the minimum met, a flat line is none of it, and a gap is a time the box was not asked for. “Before” is the same number of days just before this range.`}
      table={
        <DataTable
          columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'n', label: 'Now' }, { key: 'p', label: 'Before' }, { key: 'm', label: 'Missed in a row' }, { key: 'd', label: 'Last done' }]}
          rows={rows.map(({ l }) => ({ b: l.activity.name, n: pc(l.kept), p: pc(l.keptBefore), m: plural(l.missedInARow, 'day'), d: l.daysSince == null ? '—' : ago(l.daysSince) }))}
        />
      }
    >
      <div className="cuFall">
        {rows.map(({ l, change }) => (
          <div className="cuF" key={l.activity.id}>
            <span className="nm">
              <span className="dot" style={{ background: `var(--${l.activity.category})` }} />
              <span>
                {l.activity.name}
                {l.since > range.from && <small>since {formatDay(l.since, { year: undefined })}</small>}
              </span>
            </span>
            <span className="cuSpark" aria-hidden="true" style={{ color: `var(--${l.activity.category})` }}>
              {l.points.map((p) => (
                <i
                  key={p.key}
                  className={p.share == null ? 'gap' : p.share <= 0 ? 'none' : undefined}
                  title={`${formatDay(p.key, { year: undefined })}: ${p.share == null ? 'not asked for' : pc(p.share)}`}
                  style={p.share ? { height: `${Math.max(12, p.share)}%` } : undefined}
                />
              ))}
            </span>
            <span className="n">
              <b>{pc(l.kept)}</b>
              <small>{change == null ? 'of the asked time' : Math.round(change) === 0 ? 'the same as before' : `${change < 0 ? 'down' : 'up'} from ${pc(l.keptBefore)}`}</small>
            </span>
            <span className="n"><b className={l.missedInARow >= 3 ? 'want' : undefined}>{l.missedInARow}</b><small>missed in a row</small></span>
            <span className="n"><b>{l.daysSince == null ? '—' : ago(l.daysSince)}</b><small>last done</small></span>
          </div>
        ))}
      </div>
    </Figure>
  )
}
