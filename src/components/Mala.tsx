import { useMemo, useState } from 'react'
import type { Activity, CategoryKey, Config, Day } from '../lib/types'
import { CATEGORIES } from '../lib/types'
import { hm } from '../lib/date'
import { budget, extra, met, mins, target, toward } from '../lib/day'
import { percent } from '../lib/percent'

/**
 * The day as a mālā.
 *
 * A japa mālā has 108 beads and a head bead where the strand meets itself.
 * Here the 108 are the day's minimums, shared between the categories by how
 * much each asks for, and a bead lights in its category's colour as the time
 * goes in. The head bead lights when every minimum has been met: the round is
 * complete. Time beyond the minimums is the gold thread outside the strand.
 *
 * Beads go to categories, not to boxes. Thirteen runs, some of one bead,
 * would read as noise; five read as the shape of the day. The boxes
 * themselves are listed below, each with its own measure.
 */

const BOX = 400
const C = BOX / 2
const R = 166
const BEADS = 108
const BEAD_R = 3.7
/** Degrees left clear either side of the head bead. */
const OPEN = 8
/** Extra degrees between one category's run and the next. */
const GAP = 2.4

function polar(r: number, deg: number): readonly [number, number] {
  const a = ((deg - 90) * Math.PI) / 180
  return [C + r * Math.cos(a), C + r * Math.sin(a)]
}

function arcPath(r: number, from: number, to: number): string {
  const sweep = Math.min(359.9, to - from)
  const [x0, y0] = polar(r, from)
  const [x1, y1] = polar(r, from + sweep)
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`
}

/** Shares `total` whole beads by weight, each live part getting at least one. */
function share(weights: number[], total: number): number[] {
  const sum = weights.reduce((s, w) => s + w, 0)
  if (!sum) return weights.map(() => 0)
  const live = weights.filter((w) => w > 0).length
  const spare = total - live
  const raw = weights.map((w) => (w > 0 ? (w / sum) * spare : 0))
  const out = raw.map((r, i) => (weights[i] > 0 ? 1 + Math.floor(r) : 0))
  let left = total - out.reduce((s, n) => s + n, 0)
  const order = raw
    .map((r, i) => ({ i, rem: r - Math.floor(r) }))
    .filter(({ i }) => weights[i] > 0)
    .sort((a, b) => b.rem - a.rem)
  for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length, left--) out[order[k].i]++
  return out
}

export interface CategoryTally {
  key: CategoryKey
  name: string
  want: number
  got: number
  asked: number
  done: number
  /** Boxes in the category, asked for today or not. */
  boxes: number
}

export function tallyCategories(activities: Activity[], day: Day, config: Config): CategoryTally[] {
  return (Object.keys(CATEGORIES) as CategoryKey[])
    .map((key) => {
      const items = activities.filter((a) => a.category === key)
      const asked = items.filter((a) => target(a, day, config) > 0)
      return {
        key,
        name: CATEGORIES[key],
        want: items.reduce((n, a) => n + target(a, day, config), 0),
        got: items.reduce((n, a) => n + Math.min(mins(a, day), target(a, day, config)), 0),
        asked: asked.length,
        done: asked.filter((a) => met(a, day, config)).length,
        boxes: items.length,
      }
    })
    .filter((t) => t.boxes > 0)
}

interface Run extends CategoryTally {
  beads: number[]
  lit: number
  from: number
  to: number
}

export function Mala({
  activities, day, config, onPick,
}: {
  activities: Activity[]
  day: Day
  config: Config
  onPick?: (category: CategoryKey) => void
}) {
  const [focus, setFocus] = useState<CategoryKey | null>(null)
  const tallies = useMemo(() => tallyCategories(activities, day, config), [activities, day, config])
  const live = tallies.filter((t) => t.want > 0)

  const whole = budget(activities, day, config)
  const done = toward(activities, day, config)
  const beyond = extra(activities, day, config)
  const asked = live.reduce((n, t) => n + t.asked, 0)
  const metCount = live.reduce((n, t) => n + t.done, 0)
  const pct = percent(done, whole)
  const complete = whole > 0 && done >= whole

  const runs: Run[] = useMemo(() => {
    const asking = tallies.filter((t) => t.want > 0)
    const counts = share(asking.map((t) => t.want), BEADS)
    const span = 360 - OPEN * 2 - GAP * Math.max(0, asking.length - 1)
    const step = span / (BEADS - 1)
    let angle = OPEN
    return asking.map((t, i) => {
      const n = counts[i]
      const beads = Array.from({ length: n }, (_, k) => angle + k * step)
      angle += n * step + GAP
      // A bead lights only for time actually given, and the last one only
      // when the category is whole: a run that looks complete must be.
      const lit = t.got >= t.want
        ? n
        : t.got > 0 ? Math.min(n - 1, Math.max(1, Math.round((t.got / t.want) * n))) : 0
      return { ...t, beads, lit, from: beads[0] - step / 2, to: beads[n - 1] + step / 2 }
    })
  }, [tallies])

  const hot = runs.find((r) => r.key === focus) ?? null
  const tipAt = hot ? polar(R - 34, (hot.from + hot.to) / 2) : null
  const beyondSweep = whole ? Math.min(1, beyond / whole) * (360 - OPEN * 2) : 0

  const summary = `Day mālā: ${metCount} of ${asked} minimums met, ${pct} per cent of the day's ${hm(whole)} of minimums${beyond > 0 ? `, and ${hm(beyond)} beyond them` : ''}.`

  return (
    <div className={complete ? 'mala complete' : 'mala'}>
      <div className="malaFig">
        <svg viewBox={`0 0 ${BOX} ${BOX}`} role="img" aria-label={summary}>
          <defs>
            <radialGradient id="malaGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--gold)" stopOpacity="0.16" />
              <stop offset="70%" stopColor="var(--gold)" stopOpacity="0" />
            </radialGradient>
          </defs>
          {complete && <circle cx={C} cy={C} r={R - 12} fill="url(#malaGlow)" />}

          {/* The thread the beads are strung on. */}
          <path d={arcPath(R, OPEN - 2, 360 - OPEN + 2)} className="thread" />

          {beyond > 0 && (
            <path d={arcPath(R + 15, OPEN, OPEN + Math.max(1.5, beyondSweep))} className="beyond" />
          )}

          {runs.map((run) => {
            const dim = focus != null && focus !== run.key
            return (
              <g
                key={run.key}
                className={dim ? 'run dim' : 'run'}
                onPointerEnter={() => setFocus(run.key)}
                onPointerLeave={() => setFocus((f) => (f === run.key ? null : f))}
                onClick={() => onPick?.(run.key)}
              >
                {run.beads.map((deg, i) => {
                  const [x, y] = polar(R, deg)
                  const on = i < run.lit
                  return (
                    <circle
                      key={i}
                      cx={x.toFixed(2)}
                      cy={y.toFixed(2)}
                      r={on ? BEAD_R + 0.5 : BEAD_R}
                      className={on ? 'bead on' : 'bead'}
                      style={on ? { fill: `var(--${run.key})` } : undefined}
                    />
                  )
                })}
                {/* A wider, invisible band, so a finger finds the run. */}
                <path d={arcPath(R, run.from, run.to)} className="hit" />
              </g>
            )
          })}

          {/* The head bead, and its tassel. */}
          <path d={`M ${C} ${C - R - 9} L ${C} ${C - R - 24}`} className="tassel" />
          <circle cx={C} cy={C - R} r={8.5} className={complete ? 'head on' : 'head'} />
        </svg>

        <div className="malaMid" aria-hidden="true">
          <b>{pct}<small>%</small></b>
          <span>{complete ? 'Every minimum met' : `${metCount} of ${asked} minimums met`}</span>
        </div>

        {hot && tipAt && (
          <div
            className="tip"
            style={{ left: `${(tipAt[0] / BOX) * 100}%`, top: `${(tipAt[1] / BOX) * 100}%` }}
          >
            <b>{hot.name}</b>
            {hm(hot.got)} of {hm(hot.want)}
          </div>
        )}
      </div>

      <ul className="malaKey">
        {tallies.map((t) => (
          <li key={t.key}>
            <button
              type="button"
              disabled={!onPick}
              onClick={() => onPick?.(t.key)}
              onPointerEnter={() => setFocus(t.key)}
              onPointerLeave={() => setFocus((f) => (f === t.key ? null : f))}
              onFocus={() => setFocus(t.key)}
              onBlur={() => setFocus(null)}
            >
              <span className="dot" style={{ background: `var(--${t.key})` }} />
              <span className="nm">{t.name}</span>
              <span className="ct">{t.asked ? `${t.done} of ${t.asked}` : 'resting'}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
