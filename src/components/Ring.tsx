import { useState } from 'react'
import type { Activity, CategoryKey, Config, Day } from '../lib/types'
import { CATEGORIES } from '../lib/types'
import { hm } from '../lib/date'
import { mins, prog, target, toward, budget } from '../lib/day'

const BOX = 400
const C = BOX / 2
const R = 156
/* Thin. At 26 the arcs were fat enough that a round cap on an empty one read
   as a stray dot, and thirteen of them read as damage rather than as a ring. */
const W = 13
const BEYOND_R = R + W / 2 + 7
const GAP = 2.6

function polar(r: number, deg: number): readonly [number, number] {
  const a = ((deg - 90) * Math.PI) / 180
  return [C + r * Math.cos(a), C + r * Math.sin(a)]
}

/** An arc from `from` to `to`, degrees clockwise from the top. */
function arcPath(r: number, from: number, to: number): string {
  const sweep = to - from
  // A full circle cannot be drawn as one arc; nudge it closed.
  const end = sweep >= 359.9 ? from + 359.9 : to
  const [x0, y0] = polar(r, from)
  const [x1, y1] = polar(r, end)
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`
}

interface Arc {
  id: string
  name: string
  category: CategoryKey
  from: number
  to: number
  progress: number
  over: number
  target: number
  logged: number
}

export function Ring({
  activities, day, config, onPick,
}: {
  activities: Activity[]
  day: Day
  config: Config
  onPick?: (id: string) => void
}) {
  const [focus, setFocus] = useState<string | null>(null)

  const live = activities.filter((a) => target(a, day, config) > 0)
  const total = live.reduce((s, a) => s + target(a, day, config), 0)
  const span = Math.max(0, 360 - GAP * live.length)

  const arcs: Arc[] = []
  let cursor = 0
  for (const a of live) {
    const t = target(a, day, config)
    const width = total ? (span * t) / total : 0
    const m = mins(a, day)
    arcs.push({
      id: a.id,
      name: a.name,
      category: a.category,
      from: cursor,
      to: cursor + width,
      progress: prog(a, day, config),
      over: Math.max(0, m - t),
      target: t,
      logged: m,
    })
    cursor += width + GAP
  }

  const done = toward(activities, day, config)
  const whole = budget(activities, day, config)
  const pct = whole ? Math.round((done / whole) * 100) : 0
  const metCount = arcs.filter((x) => x.progress >= 1).length

  const hot = arcs.find((x) => x.id === focus) ?? null
  const tipAt = hot ? polar(R, (hot.from + hot.to) / 2) : null

  const summary = `Day ring: ${metCount} of ${arcs.length} minimums met, ${pct} per cent of the day's ${hm(whole)} of minimums.`

  return (
    <>
      <div className="fig">
        <svg viewBox={`0 0 ${BOX} ${BOX}`} role="img" aria-label={summary}>
          <circle cx={C} cy={C} r={R - W / 2 - 13} fill="none" stroke="var(--line)" strokeWidth="1" />
          {arcs.map((x) => {
            const on = focus === x.id
            const fillTo = x.from + (x.to - x.from) * x.progress
            return (
              <g
                key={x.id}
                onPointerEnter={() => setFocus(x.id)}
                onPointerLeave={() => setFocus((f) => (f === x.id ? null : f))}
                onClick={() => onPick?.(x.id)}
                style={{ cursor: onPick ? 'pointer' : 'default' }}
              >
                <path
                  d={arcPath(R, x.from, x.to)}
                  fill="none"
                  stroke="var(--ringtrack)"
                  strokeWidth={W}
                  strokeLinecap="butt"
                />
                {x.progress > 0.004 && (
                  <path
                    className="arc"
                    d={arcPath(R, x.from, fillTo)}
                    fill="none"
                    stroke={`var(--${x.category})`}
                    strokeWidth={W}
                    strokeLinecap="round"
                    opacity={focus && !on ? 0.5 : 1}
                  />
                )}
                {x.over > 0 && (
                  <path
                    d={arcPath(BEYOND_R, x.from, x.from + (x.to - x.from) * Math.min(1, x.over / x.target))}
                    fill="none"
                    stroke="var(--brass)"
                    strokeWidth={5}
                    strokeLinecap="round"
                    opacity={focus && !on ? 0.5 : 1}
                  />
                )}
                {/* A wider invisible path, so a finger finds the arc. */}
                <path d={arcPath(R, x.from, x.to)} fill="none" stroke="transparent" strokeWidth={W + 20} />
              </g>
            )
          })}
        </svg>

        <div className="mid" aria-hidden="true">
          <b>{pct}<small>%</small></b>
          <span>{metCount} of {arcs.length} minimums met</span>
          <span>{hm(done)} of {hm(whole)}</span>
        </div>

        {hot && tipAt && (
          <div
            className="tip"
            style={{
              left: `${(tipAt[0] / BOX) * 100}%`,
              top: `${(tipAt[1] / BOX) * 100}%`,
              transform: 'translate(-50%, -150%)',
            }}
          >
            {hot.name} · {hm(hot.logged)} of {hm(hot.target)}
            {hot.over > 0 ? ` · ${hm(hot.over)} beyond` : ''}
          </div>
        )}
      </div>

      <ul className="legend">
        {(Object.keys(CATEGORIES) as CategoryKey[]).map((k) => (
          <li key={k}>
            <span className="dot" style={{ background: `var(--${k})` }} />
            {CATEGORIES[k]}
          </li>
        ))}
        <li>
          <span className="dot" style={{ background: 'var(--brass)', width: 14, height: 4, borderRadius: 2 }} />
          Beyond the minimum
        </li>
      </ul>
    </>
  )
}
