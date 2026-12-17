import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { hm } from '../lib/date'
import type { ImmersionSplit } from '../lib/sadhana/immersion'

const pct = (v: number) => `${v.toFixed(1)}%`

/**
 * The day as one bar, and how much of it was given: sādhana first, in the
 * spiritual saffron, then the rest of the time given, then the part of the day
 * left over. The bar is the base (the whole day, or the hours awake), so the
 * two filled parts read straight off it as shares of that.
 */
export function ImmersionBar({ split, base, basis, caption, action, children }: {
  split: ImmersionSplit
  /** The minutes the bar stands for. */
  base: number
  basis: 'day' | 'waking'
  /** A line under the figure: what this is of. */
  caption: string
  /** Set beside the figure, such as a link. */
  action?: ReactNode
  /** More, under the key, inside the same card. */
  children?: ReactNode
}) {
  // Past a full day the bar stays full, in the parts' own proportion, and the
  // note below says why rather than leaving a number that reads as a fault.
  const over = split.totalPct > 100
  const scale = over ? 100 / split.totalPct : 1
  const sW = split.sadhanaPct * scale
  const rW = split.restPct * scale
  const span = basis === 'waking' ? `the ${hm(base)} awake` : 'the day'
  const label = split.totalMinutes > 0
    ? `Total immersion ${pct(split.totalPct)} of ${span}: sādhana ${pct(split.sadhanaPct)}, ${hm(split.sadhanaMinutes)}; the rest ${pct(split.restPct)}, ${hm(split.restMinutes)}.`
    : `Total immersion 0% of ${span}: nothing given yet.`
  const hours = Math.round(base / 60)
  const ticks = basis === 'waking'
    ? [{ at: 0, t: 'Woke' }, { at: 50, t: `${Math.round(hours / 2)}h` }, { at: 100, t: 'Bed' }]
    : [0, 6, 12, 18, 24].map((h) => ({ at: (h / 24) * 100, t: `${h}h` }))

  return (
    <div className={over ? 'imm over' : 'imm'}>
      <div className="immHead">
        <p className="immBig">
          <b>{pct(split.totalPct)}</b>{' '}
          <span>total immersion</span>
        </p>
        <p className="immCap">{caption}</p>
        {action}
      </div>
      <div className="immBar" role="img" aria-label={label}>
        {sW > 0 && <i className="sad" style={{ width: `${sW}%` }} />}
        {rW > 0 && <i className="rest" style={{ width: `${rW}%` }} />}
      </div>
      <div className="immTicks" aria-hidden="true">
        {ticks.map((k) => (
          <span key={k.t} style={{ left: `${k.at}%` }}>{k.t}</span>
        ))}
      </div>
      <ul className="immKey">
        <li className="sad">
          <span className="dot" aria-hidden="true" />
          <span className="k">Sādhana</span>
          <b>{pct(split.sadhanaPct)}</b>
          <small>{hm(split.sadhanaMinutes)}</small>
        </li>
        <li className="rest">
          <span className="dot" aria-hidden="true" />
          <span className="k">The rest</span>
          <b>{pct(split.restPct)}</b>
          <small>{hm(split.restMinutes)}</small>
        </li>
        {split.share != null && split.sadhanaMinutes > 0 && (
          <li className="share">Sādhana is <b>{Math.round(split.share * 100)}%</b> of the time given</li>
        )}
      </ul>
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
