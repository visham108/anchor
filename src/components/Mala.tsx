import { useMemo, useState, type ReactNode } from 'react'
import type { Activity, CategoryKey, Config, Day } from '../lib/types'
import { CATEGORIES } from '../lib/types'
import { hm } from '../lib/date'
import { budget, givenMinutes, isOffDay, target, toward } from '../lib/day'
import { percent } from '../lib/percent'
import { dayGiven } from '../lib/sadhana/immersion'

/**
 * The day as a ring of its minimums.
 *
 * Every box asked for today has a section, as long as its minimum is a share
 * of the day's, and the sections sit together by category. A section fills
 * from its start as time goes in, so an empty ring is the whole day's
 * minimum still open and a full one is every minimum met. Time beyond the
 * minimums is the gold arc outside.
 *
 * What is done is what stands out: the filled part is the full colour and the
 * full width, and what is open is a thinner band of the same colour, dimmed.
 * The middle says the same in hours and minutes, the time done first and what
 * is still to go under it. Pointing at a section puts that box in the middle
 * instead.
 */

const BOX = 400
const C = BOX / 2
const R = 168
const WIDTH = 22
/** Degrees of clear space after each section. */
const GAP = 1.8
const ORDER: CategoryKey[] = ['s', 'm', 'f', 'b', 'p']

function polar(r: number, deg: number): readonly [number, number] {
  const a = ((deg - 90) * Math.PI) / 180
  return [C + r * Math.cos(a), C + r * Math.sin(a)]
}

function arcPath(r: number, from: number, to: number): string {
  const sweep = Math.min(359.99, Math.max(0, to - from))
  const [x0, y0] = polar(r, from)
  const [x1, y1] = polar(r, from + sweep)
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`
}

export interface CategoryTally {
  key: CategoryKey
  name: string
  want: number
  /** Minutes toward the minimums: each box counted only up to its own. */
  got: number
  /** Every minute given in the category, beyond the minimums included. */
  given: number
  /** Boxes in the category, asked for today or not. */
  boxes: number
}

export function tallyCategories(activities: Activity[], day: Day, config: Config): CategoryTally[] {
  return ORDER
    .map((key) => {
      const items = activities.filter((a) => a.category === key)
      return {
        key,
        name: CATEGORIES[key],
        want: items.reduce((n, a) => n + target(a, day, config), 0),
        got: items.reduce((n, a) => n + Math.min(givenMinutes(a, day, config), target(a, day, config)), 0),
        given: items.reduce((n, a) => n + (a.enabled ? givenMinutes(a, day, config) : 0), 0),
        boxes: items.length,
      }
    })
    .filter((t) => t.boxes > 0)
}

interface Section {
  activity: Activity
  want: number
  got: number
  from: number
  to: number
}

/** The sections of the ring, in category order, each as long as its minimum. */
export function ringSections(activities: Activity[], day: Day, config: Config): Section[] {
  const asked = ORDER.flatMap((k) =>
    activities.filter((a) => a.category === k && target(a, day, config) > 0),
  )
  const whole = asked.reduce((n, a) => n + target(a, day, config), 0)
  if (!whole) return []
  const span = 360 - GAP * asked.length
  let angle = GAP / 2
  return asked.map((activity) => {
    const want = target(activity, day, config)
    const len = (want / whole) * span
    const section = { activity, want, got: Math.min(givenMinutes(activity, day, config), want), from: angle, to: angle + len }
    angle += len + GAP
    return section
  })
}

function dayKind(day: Day, config: Config): string {
  const off = isOffDay(day, config)
  if (day.type === 'ek') return off ? 'Ekādaśī, non-work day' : 'Ekādaśī'
  return off ? 'non-work day' : 'work day'
}

export function Mala({
  activities, day, config, isToday = true, onPick, onPickBox,
}: {
  activities: Activity[]
  day: Day
  config: Config
  isToday?: boolean
  onPick?: (category: CategoryKey) => void
  onPickBox?: (activity: Activity) => void
}) {
  const [focus, setFocus] = useState<string | null>(null)
  const tallies = useMemo(() => tallyCategories(activities, day, config), [activities, day, config])
  const sections = useMemo(() => ringSections(activities, day, config), [activities, day, config])

  const whole = budget(activities, day, config)
  const done = toward(activities, day, config)
  const { given, beyond } = dayGiven(activities, day, config)
  const open = Math.max(0, whole - done)
  const pct = percent(done, whole)
  const complete = whole > 0 && open === 0
  const kind = dayKind(day, config)
  const hot = sections.find((s) => s.activity.id === focus) ?? null
  const beyondSweep = whole ? Math.min(1, beyond / whole) * 360 : 0

  const summary = !whole
    ? `Day ring: a day of rest, ${hm(given)} given.`
    : complete
      ? `Day ring: every minimum met, ${hm(given)} given${beyond > 0 ? `, ${hm(beyond)} beyond the minimum` : ''}.`
      : `Day ring: ${hm(done)} completed, ${pct}% of the ${hm(whole)} minimum, ${hm(open)} ${isToday ? 'to go' : 'left open'}${beyond > 0 ? `, and ${hm(beyond)} beyond it` : ''}.`

  let eyebrow: string, big: string, line: string, small: string | null
  if (hot) {
    eyebrow = CATEGORIES[hot.activity.category]
    big = hm(hot.got)
    line = `${hot.activity.name}, of ${hm(hot.want)}`
    small = hot.got >= hot.want ? 'Minimum met' : `${hm(hot.want - hot.got)} ${isToday ? 'to go' : 'left open'}`
  } else if (!whole) {
    eyebrow = 'A day of rest'
    big = hm(given)
    line = 'given'
    small = null
  } else if (complete) {
    eyebrow = 'Every minimum met'
    big = hm(given)
    line = beyond > 0 ? `given, ${hm(beyond)} beyond the minimum` : 'given, the minimum in full'
    small = kind
  } else {
    eyebrow = isToday ? 'Completed so far' : 'Completed that day'
    big = hm(done)
    line = `${hm(open)} ${isToday ? 'to go' : 'left open'}`
    small = `${pct}% of ${hm(whole)}, ${kind}`
  }

  return (
    <div className={complete ? 'mala complete' : 'mala'}>
      <div className="malaFig">
        <svg viewBox={`0 0 ${BOX} ${BOX}`} role="img" aria-label={summary}>
          {/* The inner hairline, and the ring's empty track for a day of rest. */}
          <circle cx={C} cy={C} r={R - WIDTH / 2 - 10} className="inner" />
          {!sections.length && <circle cx={C} cy={C} r={R} className="restTrack" />}

          {beyond > 0 && (
            <path d={arcPath(R + WIDTH / 2 + 8, 0, Math.max(1.5, beyondSweep))} className="beyond" />
          )}

          {sections.map((s) => {
            const colour = `var(--${s.activity.category})`
            const fillTo = s.from + (s.got / s.want) * (s.to - s.from)
            const dim = focus != null && focus !== s.activity.id
            return (
              <g
                key={s.activity.id}
                className={dim ? 'sec dim' : 'sec'}
                onPointerEnter={() => setFocus(s.activity.id)}
                onPointerLeave={() => setFocus((f) => (f === s.activity.id ? null : f))}
                onClick={() => onPickBox?.(s.activity)}
              >
                <path d={arcPath(R, s.from, s.to)} className="track" style={{ stroke: colour }} />
                {s.got > 0 && <path d={arcPath(R, s.from, fillTo)} className="fill" pathLength={1} style={{ stroke: colour }} />}
                {/* A wider, invisible band, so a finger finds the section. */}
                <path d={arcPath(R, s.from, s.to)} className="hit" />
              </g>
            )
          })}
        </svg>

        <div className="malaMid" aria-hidden="true">
          <span className="eb">{eyebrow}</span>
          <b>{big}</b>
          <span className="ln">{line}</span>
          {small && <span className="sm">{small}</span>}
        </div>
      </div>

      <ul className="malaKey">
        {tallies.map((t) => (
          <li key={t.key}>
            <button
              type="button"
              disabled={!onPick}
              onClick={() => onPick?.(t.key)}
            >
              <span className="dot" style={{ background: `var(--${t.key})` }} />
              <span className="nm">{t.name}</span>
              <span className="ct">{t.want ? `${hm(t.got)} of ${hm(t.want)}` : t.given > 0 ? `resting, ${hm(t.given)} given` : 'resting'}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The same ring, still and small, for Home: every section and its fill, and
 * the gold arc for time beyond, with whatever the caller puts in the middle.
 * It is a picture, not a control; whatever wraps it does the pressing.
 */
export function DayRing({ activities, day, config, children }: {
  activities: Activity[]
  day: Day
  config: Config
  children?: ReactNode
}) {
  const sections = ringSections(activities, day, config)
  const whole = budget(activities, day, config)
  const { beyond } = dayGiven(activities, day, config)
  const beyondSweep = whole ? Math.min(1, beyond / whole) * 360 : 0
  return (
    <div className="dayRing">
      <svg viewBox={`0 0 ${BOX} ${BOX}`} aria-hidden="true">
        {!sections.length && <circle cx={C} cy={C} r={R} className="restTrack" />}
        {sections.map((s) => {
          const colour = `var(--${s.activity.category})`
          const fillTo = s.from + (s.want ? (s.got / s.want) * (s.to - s.from) : 0)
          return (
            <g key={s.activity.id}>
              <path d={arcPath(R, s.from, s.to)} className="track" style={{ stroke: colour }} />
              {s.got > 0 && <path d={arcPath(R, s.from, fillTo)} className="fill" pathLength={1} style={{ stroke: colour }} />}
            </g>
          )
        })}
        {beyond > 0 && <path d={arcPath(R + WIDTH / 2 + 8, 0, Math.max(1.5, beyondSweep))} className="beyond" />}
      </svg>
      <div className="ringMid">{children}</div>
    </div>
  )
}
