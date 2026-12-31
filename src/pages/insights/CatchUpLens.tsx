import { useMemo } from 'react'
import { DataTable, Figure } from '../../components/charts'
import { hm } from '../../lib/date'
import { boxLedgers, ledgerTimes } from '../../lib/insights/catchup'
import { bloopStatus } from '../../lib/home'
import { settledDays, type Range } from '../../lib/insights/range'
import { plural } from '../../lib/plural'
import { useStore } from '../../state/store'
import { pc } from './parts'

/**
 * Where each box stands over the range, one line each: the time given against
 * the time asked, what is short, and how that compares with before.
 * The rules live in lib/insights/catchup.
 */
export function CatchUpLens({ range }: { range: Range }) {
  const { activities, config, dayFor, days: stored, today } = useStore()
  const ledgers = useMemo(
    () => boxLedgers(activities, stored, dayFor, config, range, today),
    [activities, stored, dayFor, config, range, today],
  )

  const bloop = useMemo(() => bloopStatus(dayFor, today), [dayFor, today])
  const bloops = useMemo(() => settledDays(range, today).filter((d) => dayFor(d).blooped).length, [range, today, dayFor])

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
  const behind = ledgerTimes(worst)
  // One scale for every bar: the hairline is all that was asked, wherever a bar ends.
  const scale = Math.min(1.5, Math.max(1, ...ledgers.map((l) => (l.share ?? 0) / 100)))

  return (
    <Figure
      wide
      title={worst.short < 1
        ? `Every box was given all it asked over ${range.label}`
        : `${worst.activity.name} is furthest behind: ${behind.short} short of the ${behind.asked} asked`}
      note="The bar is all the time given, and the line is what was asked. A long day covers a missed one in the same box. Today and resting days are not counted against you, a day with nothing recorded counts as missed, and a box counts from the first day it was used. Missed in a row runs back as far as it goes, even past the start of the range. “Was” is the same number of days just before."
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
        {bloop && (
          <div className="cuRow cuBloop">
            <span className="nm">
              <span className="dot" />
              <span>
                Bloops
                <small>{bloops || 'none'} over {range.label}</small>
              </span>
            </span>
            <span className="n">
              <b className={bloop.blooping ? 'bad' : undefined}>{plural(bloop.days, 'day')}</b>
              <small>{bloop.blooping ? 'of bloops in a row' : bloop.last ? 'since the last bloop' : 'without a bloop'}</small>
            </span>
          </div>
        )}
        {ledgers.map((l) => {
          const t = ledgerTimes(l)
          return (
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
            <span className="n"><b>{t.given}</b><small>of {t.asked}</small></span>
            <span className="n"><b className={l.short >= 1 ? 'want' : undefined}>{l.short >= 1 ? t.short : '—'}</b><small>short</small></span>
            <span className="n"><b>{pc(l.share)}</b><small>{l.shareBefore == null ? 'given' : `was ${pc(l.shareBefore)}`}</small></span>
            <span className="n"><b className={l.missedInARow >= 3 ? 'want' : undefined}>{l.missedInARow || '—'}</b><small>missed in a row</small></span>
          </div>
          )
        })}
      </div>
    </Figure>
  )
}
