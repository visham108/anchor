import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { hm } from '../lib/date'
import { trailingMean } from '../lib/insights/trend'
import type { ImmersionParts, ImmersionSplit } from '../lib/sadhana/immersion'
import type { CategoryKey } from '../lib/types'
import { useSize } from './charts'

const pct = (v: number) => `${v.toFixed(1)}%`

/**
 * The i-th of n parts of one category, in a shade of the category's colour:
 * the largest in the full colour, each smaller one a step lighter (towards the
 * card), down to half strength. One hue per category, so a block still reads
 * as its category; the steps and the gaps between blocks tell its parts apart.
 */
export function shade(key: CategoryKey, i: number, n: number): string {
  const p = n > 1 ? 100 - (i * 50) / (n - 1) : 100
  return p >= 100 ? `var(--${key})` : `color-mix(in oklab, var(--${key}) ${Math.round(p)}%, var(--panel))`
}

/**
 * A block's fill: its own colour for the time done on its own, then stripes of
 * that colour for the time it shared with another box, so shared time reads as
 * the same practice, done at once with something else.
 */
function fill(c: string, minutes: number, parallel: number): string {
  if (!(parallel > 0) || !(minutes > 0)) return c
  const solid = Math.max(0, Math.min(100, ((minutes - parallel) / minutes) * 100))
  const stripes = `repeating-linear-gradient(-45deg, ${c} 0 2.5px, color-mix(in oklab, ${c} 30%, var(--panel)) 2.5px 5px)`
  return solid > 0 ? `linear-gradient(to right, ${c} ${solid}%, transparent ${solid}%), ${stripes}` : stripes
}

/** What is held: one box or practice, or a whole category of the rest. */
type Pick = { kind: 'part'; id: string } | { kind: 'cat'; key: CategoryKey } | null

/**
 * The time given as one bar: sādhana first, practice by practice in shades of
 * the spiritual saffron, then the rest, box by box in shades of each
 * category's own colour. The bar is the time given, not the day, so it is
 * never mostly empty; the share of the day sits beside the hours instead.
 * Under the bar, each half is listed with what it is made of.
 *
 * A part can be picked out: a click on its block, or on its name in the list
 * (a button, so the keyboard reaches it), holds it and fades the rest, and a
 * line under the bar says its time and shares. The same click lets it go.
 */
export function ImmersionBar({ split, parts, base, basis, given = 'given', empty, brief = false, children }: {
  split: ImmersionSplit
  parts: ImmersionParts
  /** The minutes immersion is a share of. */
  base: number
  basis: 'day' | 'waking'
  /** The words after the hours, such as "given today". */
  given?: string
  /** What to say when nothing is given. */
  empty: string
  /** Only the figure and its shares, for a page that is not where the parts are looked at. */
  brief?: boolean
  /** More, under the breakdown, inside the same card. */
  children?: ReactNode
}) {
  const [pick, setPick] = useState<Pick>(null)
  const over = split.totalPct > 100
  const total = split.totalMinutes
  const of = basis === 'waking' ? `of the ${hm(base)} awake` : 'of the day'
  const share = (m: number) => (total > 0 ? Math.round((m / total) * 100) : 0)
  const width = (m: number) => `${total > 0 ? (m / total) * 100 : 0}%`
  const said = (xs: Array<{ name: string; minutes: number }>) => xs.map((x) => `${x.name} ${hm(x.minutes)}`).join(', ')
  // Each half as its boxes hold it. With nothing shared these are exactly the
  // split's two parts; with time shared, they add up to more than the time
  // given, by the shared time, which the line under the list accounts for.
  const sadhanaHeld = parts.sadhana.reduce((t, p) => t + p.minutes, 0)
  const restHeld = parts.rest.reduce((t, g) => t + g.minutes, 0)
  const sharedParts = [...parts.sadhana, ...parts.rest.flatMap((g) => g.boxes)].filter((p) => p.parallel > 0)
  const label = total > 0
    ? `${hm(total)} ${given}, ${pct(split.totalPct)} ${of}. Sādhana ${hm(split.sadhanaMinutes)}${parts.sadhana.length ? `: ${said(parts.sadhana)}` : ''}. The rest ${hm(restHeld)}${parts.rest.length ? `: ${said(parts.rest)}` : ''}.${parts.overlap > 0 ? ` ${hm(parts.overlap)} of it done in parallel, counted once.` : ''}`
    : `Nothing given yet, 0% ${of}.`

  // What is held, if it is still there: a part whose minutes went to nothing lets go.
  const boxes = parts.rest.flatMap((g) => g.boxes.map((b) => ({ ...b, key: g.key })))
  const held = pick?.kind === 'part'
    ? parts.sadhana.find((p) => p.id === pick.id) ?? boxes.find((b) => b.id === pick.id) ?? null
    : pick?.kind === 'cat' ? parts.rest.find((g) => g.key === pick.key) ?? null : null
  const live: Pick = held ? pick : null
  const parSaid = (p: { minutes: number; parallel: number }) => (p.parallel >= p.minutes ? 'All in parallel' : `${hm(p.parallel)} in parallel`)
  const lit = (id: string, key: CategoryKey) =>
    !live || (live.kind === 'part' ? live.id === id : live.key === key)
  const catLit = (key: CategoryKey, ids: string[]) =>
    !live || (live.kind === 'cat' ? live.key === key : ids.includes(live.id))
  const same = (a: Pick, b: Pick) =>
    !!a && !!b && a.kind === b.kind && (a.kind === 'part' ? a.id === (b as { id: string }).id : a.key === (b as { key: CategoryKey }).key)
  const toggle = (p: Pick) => setPick((now) => (same(now, p) ? null : p))
  const partPick = (id: string): Pick => ({ kind: 'part', id })
  const catPick = (key: CategoryKey): Pick => ({ kind: 'cat', key })

  return (
    <div className={over ? 'imm over' : 'imm'}>
      <div className="immHead">
        <p className="immBig">
          <b>{total > 0 ? hm(total) : '0m'}</b>{' '}
          <span>{given}</span>
        </p>
        <p className="immCap">
          {total > 0
            ? (
              <>
                {of[0].toUpperCase() + of.slice(1)}:{' '}
                <span className="fig"><b className="tot">{pct(split.totalPct)}</b> total immersion</span>,{' '}
                <span className="fig sad"><span className="dot" aria-hidden="true" /><b className="sad">{pct(split.sadhanaPct)}</b> sādhana immersion</span>
              </>
            )
            : empty}
        </p>
      </div>
      {!brief && <div className={live ? 'immBar held' : 'immBar'} role="img" aria-label={label}>
        {split.sadhanaMinutes > 0 && (
          <span className="half sad" style={{ flexGrow: sadhanaHeld }}>
            {parts.sadhana.map((p, i) => (
              <i
                key={p.id}
                data-id={p.id}
                className={lit(p.id, 's') ? undefined : 'dim'}
                style={{ flexGrow: p.minutes, background: fill(shade('s', i, parts.sadhana.length), p.minutes, p.parallel) }}
                onClick={() => toggle(partPick(p.id))}
              />
            ))}
          </span>
        )}
        {restHeld > 0 && (
          <span className="half rest" style={{ flexGrow: restHeld }}>
            {parts.rest.map((g) => (
              <span key={g.key} className="cat" style={{ flexGrow: g.minutes }}>
                {g.boxes.map((b, i) => (
                  <i
                    key={b.id}
                    data-id={b.id}
                    className={lit(b.id, g.key) ? undefined : 'dim'}
                    style={{ flexGrow: b.minutes, background: fill(shade(g.key, i, g.boxes.length), b.minutes, b.parallel) }}
                    onClick={() => toggle(partPick(b.id))}
                  />
                ))}
              </span>
            ))}
          </span>
        )}
      </div>}
      {!brief && total > 0 && (
        <p className="immPick" aria-live="polite">
          {held
            ? <><b>{held.name}</b> {hm(held.minutes)}, {share(held.minutes)}% of the time given, {pct((held.minutes / base) * 100)} {of}</>
            : <span className="hint">Pick a part to see its share</span>}
        </p>
      )}
      {!brief && total > 0 && (
        <div className="immParts">
          <div className="immGroup sad">
            <p className="gh"><span className="k">Sādhana</span><b>{hm(split.sadhanaMinutes)}</b><small>{share(split.sadhanaMinutes)}%</small></p>
            {parts.sadhana.length > 0
              ? (
                <dl>
                  {parts.sadhana.map((p, i) => {
                    const c = shade('s', i, parts.sadhana.length)
                    return (
                      <div className={lit(p.id, 's') ? 'r' : 'r dim'} key={p.id}>
                        <dt className="n">
                          <button type="button" className="pick" aria-label={`Pick out ${p.name}`} aria-pressed={same(live, partPick(p.id))} onClick={() => toggle(partPick(p.id))}>
                            <span className="sw" style={{ background: c }} aria-hidden="true" />
                            {p.name}
                          </button>
                        </dt>
                        <dd className="t">{hm(p.minutes)}</dd>
                        <dd className="sz" aria-hidden="true"><i style={{ width: width(p.minutes), background: fill(c, p.minutes, p.parallel) }} /></dd>
                        {p.parallel > 0 && <dd className="of par">{parSaid(p)}</dd>}
                      </div>
                    )
                  })}
                </dl>
              )
              : <p className="none">No sādhana yet</p>}
          </div>
          <div className="immGroup rest">
            <p className="gh"><span className="k">The rest</span><b>{hm(restHeld)}</b><small>{share(restHeld)}%</small></p>
            {parts.rest.length > 0
              ? (
                <dl>
                  {parts.rest.map((g) => (
                    <div className={catLit(g.key, g.boxes.map((b) => b.id)) ? 'r' : 'r dim'} key={g.key}>
                      <dt className="n">
                        <button type="button" className="pick" aria-label={`Pick out ${g.name}`} aria-pressed={same(live, catPick(g.key))} onClick={() => toggle(catPick(g.key))}>
                          <span className="dot" style={{ background: `var(--${g.key})` }} aria-hidden="true" />
                          {g.name}
                        </button>
                      </dt>
                      <dd className="t">{hm(g.minutes)}</dd>
                      <dd className="sz" aria-hidden="true"><i style={{ width: width(g.minutes), background: `var(--${g.key})` }} /></dd>
                      {g.boxes.length > 1
                        ? (
                          <dd className="subs">
                            <dl>
                              {g.boxes.map((b, i) => (
                                <div className={lit(b.id, g.key) ? 's' : 's dim'} key={b.id}>
                                  <dt className="n">
                                    <button type="button" className="pick" aria-label={`Pick out ${b.name}`} aria-pressed={same(live, partPick(b.id))} onClick={() => toggle(partPick(b.id))}>
                                      <span className="sw" style={{ background: shade(g.key, i, g.boxes.length) }} aria-hidden="true" />
                                      {b.name}
                                    </button>
                                  </dt>
                                  <dd className="t">{hm(b.minutes)}</dd>
                                  {b.parallel > 0 && <dd className="of par">{parSaid(b)}</dd>}
                                </div>
                              ))}
                            </dl>
                          </dd>
                        )
                        : <dd className="of">{g.boxes[0]?.name}{g.boxes[0] && g.boxes[0].parallel > 0 ? `, ${parSaid(g.boxes[0]).toLowerCase()}` : ''}</dd>}
                    </div>
                  ))}
                </dl>
              )
              : <p className="none">Nothing else yet</p>}
          </div>
        </div>
      )}
      {!brief && total > 0 && parts.overlap > 0 && (
        <p className="immShared">
          <span className="sw" aria-hidden="true" />
          <span>
            <b>{hm(parts.overlap)}</b> done in parallel ({sharedParts.map((p) => p.name).join(', ')}), counted once:{' '}
            {hm(sadhanaHeld + restHeld)} in the boxes, {hm(total)} of time given.
          </span>
        </p>
      )}
      {over && (
        <p className="immOver">
          {basis === 'waking'
            ? 'More is logged than the hours between waking and bed. Check the times?'
            : 'More is logged than the day holds. Check the boxes?'}
        </p>
      )}
      {children}
    </div>
  )
}

export interface ImmersionDay {
  date: string
  /** Short date for the tooltip, e.g. "12 Dec". */
  label: string
  logged: boolean
  sadhanaPct: number
  restPct: number
}

/** Past this many days the lines are averages: day to day they only jump about. */
const DRAWN_AS_THEY_ARE = 14
const WEEK = 7

/**
 * Total immersion and the sādhana in it over a window, each as a line and each
 * day as a faint dot on it. Over a month the lines are the average of the last
 * seven days, a day not filled in counting as nothing; over a week they join
 * the days themselves. Today stands apart, hollow, still being written.
 * Pointing at a day, tapping it, or moving along with the arrow keys once the
 * chart has focus, says that day's figures.
 */
export function ImmersionDays({ days, earlier, today, label }: {
  days: ImmersionDay[]
  /** The days before the window, so its first averages are whole. */
  earlier: Array<Omit<ImmersionDay, 'label' | 'date'>>
  today: string
  label: string
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const [at, setAt] = useState<number | null>(null)
  const peak = Math.max(0, ...days.map((d) => d.sadhanaPct + d.restPct))
  // A scale to the window's own highest day, never under half a day, rounded
  // up to a tidy step so the guide lines fall on whole tens.
  const top = Math.max(50, Math.ceil(peak / 10) * 10)
  const guides = [top / 2, top]
  const shown = at == null ? null : days[at]
  const smooth = days.length > DRAWN_AS_THEY_ARE

  const lines = [
    { key: 'total', name: 'Total', colour: 'var(--imm-rest)', of: (d: Omit<ImmersionDay, 'label' | 'date'>) => d.sadhanaPct + d.restPct },
    { key: 'sad', name: 'Sādhana', colour: 'var(--s)', of: (d: Omit<ImmersionDay, 'label' | 'date'>) => d.sadhanaPct },
  ].map((l) => {
    const known = [...earlier, ...days].map((d) => (d.logged ? l.of(d) : null))
    const drawn = (smooth ? trailingMean(known, WEEK) : known).slice(earlier.length)
    return { ...l, points: drawn.map((v, i) => (days[i]!.date === today ? null : v)) }
  })
  const x = (i: number) => ((i + 0.5) / days.length) * w
  const y = (v: number) => h - (v / top) * h
  const path = (points: Array<number | null>) =>
    points.map((v, i) => (v == null ? '' : `${points[i - 1] == null ? 'M' : 'L'} ${x(i)} ${y(v)}`)).join(' ')

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.floor(((e.clientX - r.left) / r.width) * days.length)
    setAt(Math.max(0, Math.min(days.length - 1, i)))
  }
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const last = days.length - 1
    setAt((i) => {
      if (e.key === 'Home') return 0
      if (e.key === 'End') return last
      if (i == null) return last
      return Math.max(0, Math.min(last, i + (e.key === 'ArrowLeft' ? -1 : 1)))
    })
  }

  return (
    <div className="immDays">
      <div className="immTip" aria-live="polite">
        {shown
          ? shown.logged
            ? <><b>{shown.label}</b> total {pct(shown.sadhanaPct + shown.restPct)}: sādhana {pct(shown.sadhanaPct)}, the rest {pct(shown.restPct)}</>
            : <><b>{shown.label}</b> nothing recorded</>
          : <span className="hint">Tap a day for its figures</span>}
      </div>
      <div className="immPlot">
        <div className="immAxis" aria-hidden="true">
          {guides.map((g) => (
            <span key={g} style={{ bottom: `${(g / top) * 100}%` }}>{g}%</span>
          ))}
        </div>
        <div
          className="immLines"
          role="img"
          aria-label={label}
          tabIndex={0}
          ref={ref}
          onPointerMove={pick}
          onPointerDown={pick}
          // A finger rests on nothing: what it tapped stays read until it taps elsewhere.
          onPointerLeave={(e) => { if (e.pointerType !== 'touch') setAt(null) }}
          onKeyDown={key}
          onBlur={() => setAt(null)}
        >
          {guides.map((g) => (
            <em key={g} className="guide" style={{ bottom: `${(g / top) * 100}%` }} aria-hidden="true" />
          ))}
          {w > 0 && (
            <svg width={w} height={h} aria-hidden="true">
              {shown && at != null && <line x1={x(at)} x2={x(at)} y1={0} y2={h} stroke="var(--mute)" strokeWidth="1" />}
              {days.map((d, i) => (
                <g key={d.date} className={`day${d.logged ? '' : ' none'}${d.date === today ? ' now' : ''}${i === at ? ' on' : ''}`}>
                  {d.logged && lines.map((l) => (
                    <circle key={l.key} cx={x(i)} cy={y(l.of(d))} r={i === at ? 4.5 : d.date === today ? 3.5 : 2.5} style={{ ['--c' as string]: l.colour }} />
                  ))}
                </g>
              ))}
              {lines.map((l) => <path key={l.key} className={l.key} d={path(l.points)} stroke={l.colour} />)}
              {/* Named where they end: the total over its line, sādhana under its own, so the two never meet. */}
              {lines.map((l) => {
                const i = l.points.reduce<number>((last, v, j) => (v == null ? last : j), -1)
                if (i < 0) return null
                // Clear of the stretch of line the word stands beside, not only its last point.
                const beside = l.points.slice(Math.max(0, i - Math.ceil((54 / Math.max(1, w)) * days.length)), i + 1).filter((v): v is number => v != null).map(y)
                const ty = l.key === 'total' ? Math.max(12, Math.min(...beside) - 9) : Math.max(...beside) + 19
                return ty > h - 2 ? null : <text key={l.key} x={x(i)} y={ty} textAnchor={i < days.length / 2 ? 'start' : 'end'}>{l.name}</text>
              })}
            </svg>
          )}
        </div>
      </div>
      <div className="immEnds" aria-hidden="true"><span>{days[0]?.label}</span><span>{days[days.length - 1]?.label}</span></div>
      <p className="immSaid">{smooth ? 'The lines are the average of the last 7 days; each dot is a day.' : 'Each dot is a day.'}</p>
    </div>
  )
}
