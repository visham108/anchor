import { useEffect, useMemo, useState } from 'react'
import { DataTable, Figure } from '../../components/charts'
import { Seg } from '../../components/ui'
import { formatDay, hm } from '../../lib/date'
import { boxLedgers, catchUpPlan, pickBoxes, planCandidates } from '../../lib/insights/catchup'
import { extraWord, keepChoice, keptChoice, overOf, PER_DAY, type CatchUpChoice } from '../../lib/insights/catchupChoice'
import { settledDays, type Range } from '../../lib/insights/range'
import { plural } from '../../lib/plural'
import { useStore } from '../../state/store'
import { pc } from './parts'

const day = (d: string) => formatDay(d, { weekday: 'short', year: undefined })

/**
 * Where each box stands over the range, one line each: the time given against
 * the time asked, what is short, and how that compares with before. Then a
 * week's plan for making it up. The rules live in lib/insights/catchup.
 */
export function CatchUpLens({ range }: { range: Range }) {
  const { activities, config, dayFor, days: stored, today } = useStore()
  const [choice, setChoice] = useState<CatchUpChoice>(keptChoice)
  // Today asks for its extra from the plan as it stands here, range and all.
  useEffect(() => keepChoice({ ...choice, over: overOf(range) }), [choice, range])

  const ledgers = useMemo(
    () => boxLedgers(activities, stored, dayFor, config, range, today),
    [activities, stored, dayFor, config, range, today],
  )
  const candidates = useMemo(() => planCandidates(ledgers), [ledgers])
  const chosen = pickBoxes(ledgers, choice.put)
  const isIn = (id: string) => chosen.some((l) => l.activity.id === id)
  const plan = catchUpPlan(chosen, dayFor, config, today, Number(choice.perDay))

  if (!ledgers.length) {
    return (
      <p className="empty wide">
        {settledDays(range, today).length
          ? 'No box was in use in this range, so nothing fell short.'
          : 'This range holds only today, which is still being lived. Choose a longer one.'}
      </p>
    )
  }

  const worst = ledgers[0]!
  const planned = plan.boxes.reduce((s, b) => s + b.planned, 0)
  // One scale for every bar: the hairline is all that was asked, wherever a bar ends.
  const scale = Math.min(1.5, Math.max(1, ...ledgers.map((l) => (l.share ?? 0) / 100)))

  return (
    <>
      <Figure
        wide
        title={worst.short < 1
          ? `Every box was given all it asked over ${range.label}`
          : `${worst.activity.name} is furthest behind: ${hm(worst.short)} short of the ${hm(worst.asked)} asked`}
        note="The bar is all the time given, and the line is what was asked. A long day covers a missed one in the same box. Today and resting days are not counted against you, a day with nothing recorded counts as missed, and a box counts from the first day it was used. “Was” is the same number of days just before."
        table={
          <DataTable
            columns={[
              { key: 'b', label: 'Box', lead: true }, { key: 'g', label: 'Given' }, { key: 'a', label: 'Asked' }, { key: 's', label: 'Short' },
              { key: 'n', label: 'Share' }, { key: 'p', label: 'Before' }, { key: 'f', label: 'Days in full' }, { key: 'm', label: 'Days missed' }, { key: 'r', label: 'Missed in a row' },
            ]}
            rows={ledgers.map((l) => ({
              b: l.activity.name, g: hm(l.given), a: hm(l.asked), s: hm(l.short), n: pc(l.share), p: pc(l.shareBefore),
              f: `${l.metDays} of ${l.askedDays}`, m: String(l.missedDays), r: String(l.missedInARow),
            }))}
          />
        }
      >
        <div className="cuRows">
          {ledgers.map((l) => (
            <div className="cuRow" key={l.activity.id}>
              <span className="nm">
                <span className="dot" style={{ background: `var(--${l.activity.category})` }} />
                <span>
                  {l.activity.name}
                  <small>{l.missedDays ? `${l.missedDays} of ${plural(l.askedDays, 'day')} missed` : 'no day missed'}</small>
                </span>
              </span>
              <span className="cuBar" aria-hidden="true">
                <i style={{ width: `${Math.min(100, (l.share ?? 0) / scale)}%`, background: `var(--${l.activity.category})` }} />
                <u style={{ left: `${100 / scale}%` }} />
              </span>
              <span className="n"><b>{hm(l.given)}</b><small>of {hm(l.asked)}</small></span>
              <span className="n"><b className={l.short >= 1 ? 'want' : undefined}>{l.short >= 1 ? hm(l.short) : '—'}</b><small>short</small></span>
              <span className="n"><b>{pc(l.share)}</b><small>{l.shareBefore == null ? 'given' : `was ${pc(l.shareBefore)}`}</small></span>
              <span className="n"><b className={l.missedInARow >= 3 ? 'want' : undefined}>{l.missedInARow || '—'}</b><small>missed in a row</small></span>
            </div>
          ))}
        </div>
      </Figure>

      {candidates.length > 0 && (
        <Figure
          wide
          title={!chosen.length
            ? 'Choose a box to make up'
            : plan.boxes.every((b) => b.clearOn)
              ? `All of it can be made up by ${day(plan.boxes.map((b) => b.clearOn!).sort().at(-1)!)}`
              : `The next seven days can make up ${hm(planned)}`}
          note="The extra comes on top of each day’s minimum. No box is asked for more than double its minimum, and a non-work day takes twice the extra of a work day. A box untouched for ten days or more waits until you tap it in. The gym is left out, since a longer session does not make up a missed one."
        >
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
          {chosen.length > 0 && (
            <ol className="cuDays">
              {plan.days.filter((d) => d.items.length).map((d) => (
                <li key={d.date}>
                  <span className="when">
                    {d.date === today ? 'Today' : day(d.date)}
                    {d.off && <small>non-work day</small>}
                  </span>
                  <span className="what">
                    {d.items.map((i) => (
                      <span className="it" key={i.activity.id}>
                        <span className="dot" style={{ background: `var(--${i.activity.category})` }} />
                        <span>
                          {i.activity.name} <b>+{extraWord(i.activity.id, i.extra, config.minutesPerRound)}</b>
                          <small>
                            {hm(i.minimum + i.extra)} in all{d.date === today && i.soFar > 0 ? `, ${hm(i.soFar)} so far` : ''}
                          </small>
                        </span>
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Figure>
      )}
    </>
  )
}
