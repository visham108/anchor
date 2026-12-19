import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { hm } from '../lib/date'
import type { ImmersionParts, ImmersionSplit } from '../lib/sadhana/immersion'

const pct = (v: number) => `${v.toFixed(1)}%`

/**
 * The time given as one bar: sādhana first, practice by practice in the
 * spiritual saffron, then the rest, category by category in each category's
 * own colour. The bar is the time given, not the day, so it is never mostly
 * empty; the share of the day sits beside the hours instead. Under the bar,
 * each half is listed with what it is made of.
 */
export function ImmersionBar({ split, parts, base, basis, given = 'given', empty, action, children }: {
  split: ImmersionSplit
  parts: ImmersionParts
  /** The minutes immersion is a share of. */
  base: number
  basis: 'day' | 'waking'
  /** The words after the hours, such as "given today". */
  given?: string
  /** What to say when nothing is given. */
  empty: string
  /** Set beside the figure, such as a link. */
  action?: ReactNode
  /** More, under the breakdown, inside the same card. */
  children?: ReactNode
}) {
  const over = split.totalPct > 100
  const total = split.totalMinutes
  const of = basis === 'waking' ? `of the ${hm(base)} awake` : 'of the day'
  const share = (m: number) => (total > 0 ? Math.round((m / total) * 100) : 0)
  const width = (m: number) => `${total > 0 ? (m / total) * 100 : 0}%`
  const said = (xs: Array<{ name: string; minutes: number }>) => xs.map((x) => `${x.name} ${hm(x.minutes)}`).join(', ')
  const label = total > 0
    ? `${hm(total)} ${given}, ${pct(split.totalPct)} ${of}. Sādhana ${hm(split.sadhanaMinutes)}${parts.sadhana.length ? `: ${said(parts.sadhana)}` : ''}. The rest ${hm(split.restMinutes)}${parts.rest.length ? `: ${said(parts.rest)}` : ''}.`
    : `Nothing given yet, 0% ${of}.`

  return (
    <div className={over ? 'imm over' : 'imm'}>
      <div className="immHead">
        <p className="immBig">
          <b>{total > 0 ? hm(total) : '0m'}</b>{' '}
          <span>{given}</span>
        </p>
        <p className="immCap">
          {total > 0 ? <><b>{pct(split.totalPct)}</b> {of}, total immersion</> : empty}
        </p>
        {action}
      </div>
      <div className="immBar" role="img" aria-label={label}>
        {split.sadhanaMinutes > 0 && (
          <span className="half sad" style={{ flexGrow: split.sadhanaMinutes }}>
            {parts.sadhana.map((p) => <i key={p.id} style={{ flexGrow: p.minutes }} />)}
          </span>
        )}
        {split.restMinutes > 0 && (
          <span className="half rest" style={{ flexGrow: split.restMinutes }}>
            {parts.rest.map((g) => <i key={g.key} style={{ flexGrow: g.minutes, background: `var(--${g.key})` }} />)}
          </span>
        )}
      </div>
      {total > 0 && (
        <div className="immParts">
          <div className="immGroup sad">
            <p className="gh"><span className="k">Sādhana</span><b>{hm(split.sadhanaMinutes)}</b><small>{share(split.sadhanaMinutes)}%</small></p>
            {parts.sadhana.length > 0
              ? (
                <dl>
                  {parts.sadhana.map((p) => (
                    <div className="r" key={p.id}>
                      <dt className="n">{p.name}</dt>
                      <dd className="t">{hm(p.minutes)}</dd>
                      <dd className="sz" aria-hidden="true"><i style={{ width: width(p.minutes) }} /></dd>
                    </div>
                  ))}
                </dl>
              )
              : <p className="none">No sādhana yet</p>}
          </div>
          <div className="immGroup rest">
            <p className="gh"><span className="k">The rest</span><b>{hm(split.restMinutes)}</b><small>{share(split.restMinutes)}%</small></p>
            {parts.rest.length > 0
              ? (
                <dl>
                  {parts.rest.map((g) => (
                    <div className="r" key={g.key}>
                      <dt className="n">
                        <span className="dot" style={{ background: `var(--${g.key})` }} aria-hidden="true" />
                        {g.name}
                      </dt>
                      <dd className="t">{hm(g.minutes)}</dd>
                      <dd className="sz" aria-hidden="true"><i style={{ width: width(g.minutes), background: `var(--${g.key})` }} /></dd>
                      <dd className="of">{g.boxes.map((p) => (g.boxes.length > 1 ? `${p.name} ${hm(p.minutes)}` : p.name)).join(', ')}</dd>
                    </div>
                  ))}
                </dl>
              )
              : <p className="none">Nothing else yet</p>}
          </div>
        </div>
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

/**
 * Each day of a window as one column, sādhana at the foot and the rest above
 * it, both as shares of that day. A day with nothing recorded is an empty
 * slot. Pointing at a column, or moving along with the arrow keys once the
 * chart has focus, says that day's figures.
 */
export function ImmersionDays({ days, label }: { days: ImmersionDay[]; label: string }) {
  const [at, setAt] = useState<number | null>(null)
  const peak = Math.max(0, ...days.map((d) => d.sadhanaPct + d.restPct))
  // A scale to the window's own highest day, never under half a day, rounded
  // up to a tidy step so the guide lines fall on whole tens.
  const top = Math.max(50, Math.ceil(peak / 10) * 10)
  const guides = [top / 2, top]
  const shown = at == null ? null : days[at]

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
          : <span className="quiet">Point at a day, or focus the chart and use the arrow keys</span>}
      </div>
      <div className="immPlot">
        <div className="immAxis" aria-hidden="true">
          {guides.map((g) => (
            <span key={g} style={{ bottom: `${(g / top) * 100}%` }}>{g}%</span>
          ))}
        </div>
        <div
          className="immCols"
          role="img"
          aria-label={label}
          tabIndex={0}
          style={{ ['--n' as string]: days.length }}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setAt(null)}
          onKeyDown={key}
          onBlur={() => setAt(null)}
        >
          {guides.map((g) => (
            <em key={g} className="guide" style={{ bottom: `${(g / top) * 100}%` }} aria-hidden="true" />
          ))}
          {days.map((d, i) => (
            <span key={d.date} className={i === at ? 'col on' : d.logged ? 'col' : 'col none'}>
              {d.restPct > 0 && <i className="rest" style={{ height: `${(d.restPct / top) * 100}%` }} />}
              {d.sadhanaPct > 0 && <i className="sad" style={{ height: `${(d.sadhanaPct / top) * 100}%` }} />}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
