import { useMemo } from 'react'
import { Figure } from '../../components/charts'
import { engagedPerDay } from '../../lib/insights/boxes'
import { sadhanaSeries } from '../../lib/insights/sadhana'
import { buildFindings, formatArm, MIN_DAYS, type Finding } from '../../lib/insights/together'
import type { Range } from '../../lib/insights/range'
import { useStore } from '../../state/store'
import { plural } from '../../lib/plural'

export function TogetherLens({ range }: { range: Range }) {
  const { activities, config, dayFor, journal, today } = useStore()

  const sadhana = useMemo(
    () => sadhanaSeries(activities, dayFor, config, range, today),
    [activities, dayFor, config, range, today],
  )
  const totals = useMemo(
    () => engagedPerDay(activities, dayFor, config, range, today),
    [activities, dayFor, config, range, today],
  )
  const wroteOn = useMemo(() => new Set(journal.map((e) => e.date)), [journal])

  const { shown, withheld } = useMemo(
    () => buildFindings({ sadhana, totals, wroteOn }),
    [sadhana, totals, wroteOn],
  )

  return (
    <>
      <Figure
        wide
        title="Where the three records agree"
        note={`Each of these splits your days in two and averages both sides. Nothing is shown unless both sides have at least ${MIN_DAYS} days behind them. These are associations in your own record — not causes, and not advice.`}
      >
        {shown.length === 0 ? (
          <p className="empty">
            Nothing in {range.label} has enough behind it yet. Widen the range, or keep going — a
            comparison appears once both of its sides have {MIN_DAYS} days.
          </p>
        ) : (
          <div className="findings">
            {shown.map((f) => (
              <FindingCard key={f.id} finding={f} />
            ))}
          </div>
        )}
      </Figure>

      {withheld.length > 0 && (
        <Figure
          wide
          title={`${withheld.length} ${withheld.length === 1 ? 'comparison is' : 'comparisons are'} not shown`}
          note="Said plainly, so an absence is never mistaken for a finding. Each of these returns once there is enough on both sides."
        >
          <ul className="withheld">
            {withheld.map((w) => (
              <li key={w.id}>
                <b>{w.name}</b>
                <span>{w.reason}</span>
              </li>
            ))}
          </ul>
        </Figure>
      )}
    </>
  )
}

function FindingCard({ finding }: { finding: Finding }) {
  const a = formatArm(finding.a.value, finding.unit)
  const b = formatArm(finding.b.value, finding.unit)
  const widthA = finding.a.value + finding.b.value > 0
    ? (finding.a.value / (finding.a.value + finding.b.value)) * 100
    : 50

  return (
    <article className="finding">
      <p>{finding.title}</p>
      <div className="arms">
        <div className="arm">
          <span className="lab">{finding.when}</span>
          <div className="bt"><i style={{ width: `${widthA}%`, background: 'var(--s)' }} /></div>
          <b>{a}</b>
          <small>{plural(finding.a.n, 'day')}</small>
        </div>
        <div className="arm">
          <span className="lab">{finding.otherwise}</span>
          <div className="bt"><i style={{ width: `${100 - widthA}%`, background: 'var(--b)' }} /></div>
          <b>{b}</b>
          <small>{plural(finding.b.n, 'day')}</small>
        </div>
      </div>
    </article>
  )
}
