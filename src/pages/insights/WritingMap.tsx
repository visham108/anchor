import { useMemo } from 'react'
import { Figure } from '../../components/charts'
import { addDays, formatDay, weekStart, WEEKDAY_NAMES } from '../../lib/date'
import { writingHeat } from '../../lib/journal'
import { plural } from '../../lib/plural'
import { useStore } from '../../state/store'

const HEAT_WEEKS = 26

/** A map that scrolls opens on its latest weeks. */
const toEnd = (el: HTMLDivElement | null) => {
  if (el) el.scrollLeft = el.scrollWidth
}

/** Half a year of writing, one dot a day, whatever range is being looked at. */
export function WritingMap() {
  const { journal, today } = useStore()
  const from = weekStart(addDays(today, -7 * (HEAT_WEEKS - 1)))
  const heat = useMemo(() => writingHeat(journal, from, today), [journal, from, today])
  const weeks = useMemo(() => {
    const out: Array<Array<{ date: string; count: number }>> = []
    for (let i = 0; i < heat.length; i += 7) out.push(heat.slice(i, i + 7))
    return out
  }, [heat])
  const written = heat.filter((d) => d.count > 0).length

  return (
    <Figure wide title="Half a year of writing" note={`${written} of ${heat.length} days have something on them.`}>
      <div className="heatWrap" ref={toEnd} tabIndex={0} role="region" aria-label="Half a year of writing">
        <div className="heatDays" aria-hidden="true">
          <span />
          {/* The columns run Monday to Sunday; label Mon, Wed, Fri. */}
          {[1, 2, 3, 4, 5, 6, 0].map((d, i) => (
            <span key={d}>{i % 2 === 0 ? WEEKDAY_NAMES[d] : ''}</span>
          ))}
        </div>
        <div className="heatCols">
          <div className="heatMonths" aria-hidden="true">
            {weeks.map((w, i) => {
              const month = w[0].date.slice(0, 7)
              const turns = i === 0 || weeks[i - 1][0].date.slice(0, 7) !== month
              // The first month is named only if the next is not close enough to crowd it.
              const crowded = i === 0 && weeks.slice(1, 3).some((x) => x[0].date.slice(0, 7) !== month)
              return <span key={w[0].date}>{turns && !crowded ? formatDay(w[0].date, { day: undefined, year: undefined }) : ''}</span>
            })}
          </div>
          <div className="heat" role="img" aria-label={`Notes a day since ${formatDay(from)}.`}>
            {heat.map((d) => (
              <i
                key={d.date}
                data-n={d.count === 0 ? undefined : Math.min(3, d.count)}
                title={`${formatDay(d.date)}: ${d.count === 0 ? 'nothing written' : plural(d.count, 'note')}`}
              />
            ))}
          </div>
        </div>
      </div>
    </Figure>
  )
}
