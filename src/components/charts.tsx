import { useEffect, useState, type ReactNode } from 'react'
import { formatDay } from '../lib/date'
import { MINUTE_STEPS, niceScale } from '../lib/insights/scale'
import { extremes } from '../lib/insights/trend'
import { shares } from '../lib/percent'

/**
 * Measures a box so charts can be drawn at real pixels, not stretched.
 *
 * The ref is a callback that keeps the element in state, so the box is
 * measured whenever it appears — including a chart that first rendered its
 * empty message and only later had something to draw.
 */
export function useSize<T extends HTMLElement>() {
  const [el, ref] = useState<T | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect
      if (r) setSize({ w: Math.round(r.width), h: Math.round(r.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [ref, size] as const
}

type Anchor = 'start' | 'middle' | 'end'

/**
 * Which axis labels to print so that none touches another. Labels are spaced
 * by their width, not their count; the last is always shown, and the one
 * before it gives way when the two would meet.
 */
export function pickLabels(at: number[], labels: string[], anchor: (i: number) => Anchor): Set<number> {
  const n = at.length
  if (!n) return new Set()
  // 12 px system text runs about 7 px a character; a gap follows.
  const width = (i: number) => (labels[i] ?? '').length * 7 + 10
  const span = (i: number): [number, number] => {
    const x = at[i] ?? 0
    const w = width(i)
    const a = anchor(i)
    return a === 'start' ? [x, x + w] : a === 'end' ? [x - w, x] : [x - w / 2, x + w / 2]
  }
  const step = n > 1 ? Math.abs((at[1] ?? 0) - (at[0] ?? 0)) || 1 : Infinity
  const widest = Math.max(...labels.map((_, i) => width(i)))
  const every = Math.max(1, Math.ceil(widest / step))
  const out: number[] = []
  for (let i = 0; i < n; i += every) {
    const prev = out[out.length - 1]
    if (prev == null || span(i)[0] >= span(prev)[1]) out.push(i)
  }
  const last = n - 1
  if (out[out.length - 1] !== last) {
    while (out.length && span(out[out.length - 1]!)[1] > span(last)[0]) out.pop()
    out.push(last)
  }
  return new Set(out)
}

export interface Column {
  key: string
  label: string
  /** Right-aligned unless this says otherwise. */
  lead?: boolean
}

export function DataTable({ columns, rows, caption }: {
  columns: Column[]
  rows: Array<Record<string, ReactNode>>
  caption?: string
}) {
  return (
    <div className="tableWrap">
      <table className="table">
        {caption && <caption className="lab" style={{ textAlign: 'left', paddingBottom: 8 }}>{caption}</caption>}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" style={c.lead ? { textAlign: 'left' } : undefined}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {columns.map((c, j) =>
                j === 0
                  ? <th key={c.key} scope="row" style={{ textAlign: 'left', fontWeight: 500 }}>{r[c.key]}</th>
                  : <td key={c.key}>{r[c.key]}</td>,
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * A card with a title that states the finding, and a switch to the numbers
 * behind it. Every chart in Anchor is reachable as a table.
 */
export function Figure({ title, note, table, wide, flex, children, aside }: {
  title: string
  note?: ReactNode
  table?: ReactNode
  wide?: boolean
  flex?: boolean
  children: ReactNode
  aside?: ReactNode
}) {
  const [showTable, setShowTable] = useState(false)
  return (
    <section className={`card2${wide ? ' wide' : ''}${flex ? ' flex' : ''}`}>
      <div className="hd3">
        <div>
          <h3>{title}</h3>
          {note && <p className="cap">{note}</p>}
        </div>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          {aside}
          {table && (
            <button type="button" className="swap" aria-pressed={showTable} onClick={() => setShowTable((v) => !v)}>
              Table
            </button>
          )}
        </div>
      </div>
      {showTable && table ? table : children}
    </section>
  )
}

export interface Series {
  id: string
  name: string
  /** A CSS colour, normally `var(--s)` and friends. */
  colour: string
  points: Array<{ x: string; y: number | null }>
  /** Draws the wash under the line. Only for a single series. */
  area?: boolean
  dashed?: boolean
  /**
   * Points left out of the line though their value still counts in the
   * average: a day with nothing recorded is a gap, not a dip to zero.
   */
  gaps?: Set<string>
  /** A point still being written — today — drawn hollow, apart from the line. */
  pending?: string
}

/** Whether a point is part of its series' line. */
function drawn(s: Series, p: { x: string; y: number | null }): p is { x: string; y: number } {
  return p.y != null && !s.gaps?.has(p.x) && s.pending !== p.x
}

const PAD = { top: 14, right: 16, bottom: 26, left: 42 }

/**
 * The axis gutter is measured from the widest tick label, so a label like
 * "2h 08m" is never clipped and a label like "40" never leaves a gap.
 */
function gutter(labels: string[]): number {
  const widest = labels.reduce((n, l) => Math.max(n, l.length), 1)
  return Math.max(28, Math.min(84, widest * 7 + 14))
}

/**
 * A line over dates. Gaps in the data stay gaps — a missing day is not joined
 * across, because a joined line would claim something that was never recorded.
 */
export function TimeLine({ series, format, max, min = 0, markLast, height = 280, integer, axis, minutes, xLabel, tipLabel, marks }: {
  series: Series[]
  format: (v: number) => string
  max?: number
  min?: number
  markLast?: boolean
  height?: number
  /** Keeps the axis on whole numbers, for counts. */
  integer?: boolean
  /** Exact tick values, for a scale with its own conventions — a clock's hours. */
  axis?: number[]
  /** Ticks on a duration ladder: whole hours and halves, never thirds. */
  minutes?: boolean
  /** How an x value reads under the axis; a date by default. */
  xLabel?: (x: string) => string
  /** How an x value reads in the tooltip. */
  tipLabel?: (x: string) => string
  /** The id of a series whose highest and lowest points, and mean, are marked. */
  marks?: string
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const axisLabel = xLabel ?? ((x: string) => formatDay(x, { year: undefined, month: 'short' }))
  const tipName = tipLabel ?? ((x: string) => formatDay(x, { year: undefined }))

  const xs = series[0]?.points.map((p) => p.x) ?? []
  const values = series.flatMap((s) => s.points.map((p) => p.y).filter((v): v is number => v != null))
  const scale = niceScale(Math.max(...values, 0) - min, 4, { integer, steps: minutes ? MINUTE_STEPS : undefined })
  const top = max ?? min + scale.top
  const ticks = axis ?? (max == null
    ? scale.ticks.map((t) => min + t)
    : [0, 0.25, 0.5, 0.75, 1].map((f) => min + (top - min) * f))
  const left = gutter(ticks.map(format))
  const plotW = Math.max(1, w - left - PAD.right)
  const plotH = Math.max(1, h - PAD.top - PAD.bottom)
  const xAt = (i: number) => left + (xs.length > 1 ? (i / (xs.length - 1)) * plotW : plotW / 2)
  const yAt = (v: number) => PAD.top + plotH - ((v - min) / (top - min)) * plotH
  const lineAnchor = (i: number): Anchor =>
    xs.length === 1 ? 'middle' : i === 0 ? 'start' : i === xs.length - 1 ? 'end' : 'middle'
  const shownX = pickLabels(xs.map((_, i) => xAt(i)), xs.map(axisLabel), lineAnchor)
  const marked = marks ? series.find((s) => s.id === marks) : undefined
  // Highest and lowest among the points drawn; the average over every
  // settled value, gaps included, as the figures above the chart count them.
  const ex = marked
    ? {
        ...extremes(marked.points.map((p) => (drawn(marked, p) ? p.y : null))),
        mean: extremes(marked.points.map((p) => (p.x === marked.pending ? null : p.y))).mean,
      }
    : null

  return (
    <>
      <div className="fig2" ref={ref} style={{ height }}>
        {w > 0 && (
          <svg
            width={w}
            height={h}
            role="img"
            aria-label={`${series.map((s) => s.name).join(' and ')} from ${xs[0] ? formatDay(xs[0]) : ''} to ${xs.length ? formatDay(xs[xs.length - 1]) : ''}.`}
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              const rel = e.clientX - box.left - left
              const i = Math.round((rel / plotW) * (xs.length - 1))
              setHover(Math.max(0, Math.min(xs.length - 1, i)))
            }}
            onPointerLeave={() => setHover(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={left} x2={w - PAD.right} y1={yAt(t)} y2={yAt(t)} stroke="var(--line)" strokeWidth="1" />
                <text x={left - 8} y={yAt(t) + 4} textAnchor="end" fontSize="12" fill="var(--mute)">
                  {format(t)}
                </text>
              </g>
            ))}

            {xs.map((x, i) =>
              shownX.has(i) ? (
                <text key={x} x={xAt(i)} y={h - 8} textAnchor={lineAnchor(i)} fontSize="12" fill="var(--mute)">
                  {axisLabel(x)}
                </text>
              ) : null,
            )}

            {ex?.mean != null && (
              <line
                x1={left} x2={w - PAD.right} y1={yAt(ex.mean)} y2={yAt(ex.mean)}
                stroke="var(--ink)" strokeOpacity="0.55" strokeWidth="1.25" strokeDasharray="2 4"
              />
            )}

            {series.map((s) => {
              const runs: Array<Array<[number, number]>> = []
              let run: Array<[number, number]> = []
              s.points.forEach((p, i) => {
                if (!drawn(s, p)) {
                  if (run.length) runs.push(run)
                  run = []
                } else run.push([xAt(i), yAt(p.y)])
              })
              if (run.length) runs.push(run)
              const pendingAt = s.pending == null ? -1 : s.points.findIndex((p) => p.x === s.pending)
              const pendingY = pendingAt >= 0 ? s.points[pendingAt]?.y : null

              return (
                <g key={s.id}>
                  {s.area && runs.map((r, i) => (
                    <path
                      key={`a${i}`}
                      d={`M ${r[0][0]} ${PAD.top + plotH} ${r.map(([x, y]) => `L ${x} ${y}`).join(' ')} L ${r[r.length - 1][0]} ${PAD.top + plotH} Z`}
                      fill={s.colour}
                      opacity="0.1"
                    />
                  ))}
                  {runs.map((r, i) => (
                    <path
                      key={`l${i}`}
                      d={r.map(([x, y], j) => `${j ? 'L' : 'M'} ${x} ${y}`).join(' ')}
                      fill="none"
                      stroke={s.colour}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={s.dashed ? '4 5' : undefined}
                    />
                  ))}
                  {/* A point with no neighbour still has to be seen. */}
                  {runs.filter((r) => r.length === 1).map((r, i) => (
                    <circle key={`d${i}`} cx={r[0]![0]} cy={r[0]![1]} r="2.5" fill={s.colour} />
                  ))}
                  {pendingY != null && (
                    <circle
                      cx={xAt(pendingAt)} cy={yAt(pendingY)} r="4"
                      fill="var(--panel)" stroke={s.colour} strokeWidth="2"
                    >
                      <title>So far today</title>
                    </circle>
                  )}
                  {r_last(runs) && markLast && (
                    <>
                      <circle cx={r_last(runs)![0]} cy={r_last(runs)![1]} r="6" fill="var(--panel)" />
                      <circle cx={r_last(runs)![0]} cy={r_last(runs)![1]} r="4" fill={s.colour} />
                    </>
                  )}
                </g>
              )
            })}

            {marked && ex && [ex.high, ex.low].map((m, k) => {
              if (!m || (k === 1 && ex.high && m.index === ex.high.index)) return null
              const x = xAt(m.index)
              const y = yAt(m.value)
              const above = k === 0
              // A low on the baseline has no room under it before the dates,
              // so its name goes beside the point, on the side with more room.
              const beside = !above && y + 19 > PAD.top + plotH - 2
              const anchor = beside
                ? (x > left + plotW / 2 ? 'end' : 'start')
                : x < left + 50 ? 'start' : x > w - PAD.right - 50 ? 'end' : 'middle'
              const tx = beside ? x + (anchor === 'end' ? -10 : 10) : x
              const ty = beside ? y - 8 : above ? Math.max(11, y - 10) : y + 19
              return (
                <g key={k === 0 ? 'hi' : 'lo'}>
                  <circle cx={x} cy={y} r="5.5" fill="var(--panel)" stroke={marked.colour} strokeWidth="2" />
                  <text
                    x={tx} y={ty}
                    textAnchor={anchor} fontSize="12" fontWeight="600" fill="var(--ink)"
                  >
                    {above ? 'Highest' : 'Lowest'} {format(m.value)}
                  </text>
                </g>
              )
            })}

            {hover != null && (
              <line
                x1={xAt(hover)} x2={xAt(hover)} y1={PAD.top} y2={PAD.top + plotH}
                stroke="var(--mute)" strokeWidth="1"
              />
            )}
            {hover != null && series.map((s) => {
              const v = s.points[hover]?.y
              return v == null ? null : (
                <g key={`h${s.id}`}>
                  <circle cx={xAt(hover)} cy={yAt(v)} r="6" fill="var(--panel)" />
                  <circle cx={xAt(hover)} cy={yAt(v)} r="4" fill={s.colour} />
                </g>
              )
            })}
          </svg>
        )}

        {hover != null && xs[hover] && (
          <div
            className="tip"
            style={{
              left: Math.min(Math.max(xAt(hover), 70), w - 70),
              top: PAD.top,
              transform: 'translate(-50%, -4px)',
            }}
          >
            {tipName(xs[hover])}
            {series.map((s) => {
              const v = s.points[hover]?.y
              return ` · ${s.name} ${v == null ? '—' : format(v)}`
            })}
          </div>
        )}
      </div>

      {(series.length > 1 || ex?.mean != null) && (
        <ul className="legend">
          {series.length > 1 && series.map((s) => (
            <li key={s.id}>
              <span className="dot" style={{ background: s.colour }} />
              {s.name}
            </li>
          ))}
          {ex?.mean != null && (
            <li>
              <span className="avgline" aria-hidden="true" />
              {series.length > 1 && marked ? `${marked.name} average` : 'Average'} {format(ex.mean)}
            </li>
          )}
        </ul>
      )}
    </>
  )
}

function r_last(runs: Array<Array<[number, number]>>): [number, number] | null {
  const last = runs[runs.length - 1]
  return last?.[last.length - 1] ?? null
}

/** Columns over a small set of names — weekdays, weeks, months. */
export function Columns({ bars, format, height = 240, colour = 'var(--s)', max, empty, integer, minutes }: {
  bars: Array<{ key: string; label: string; value: number; dim?: boolean; title?: string }>
  format: (v: number) => string
  height?: number
  colour?: string
  max?: number
  /** Shown instead of an axis with nothing under it. */
  empty?: string
  /** Keeps the axis on whole numbers, for counts. */
  integer?: boolean
  /** Ticks on a duration ladder: whole hours and halves, never thirds. */
  minutes?: boolean
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const anything = bars.some((b) => b.value > 0)
  const scale = niceScale(Math.max(0, ...bars.map((b) => b.value)), 2, { integer, steps: minutes ? MINUTE_STEPS : undefined })
  const top = max ?? scale.top
  const axis = max == null ? scale.ticks : [0, 0.5, 1].map((f) => top * f)
  const left = gutter(axis.map(format))
  const plotW = Math.max(1, w - left - PAD.right)
  const plotH = Math.max(1, h - PAD.top - PAD.bottom)
  const slot = bars.length ? plotW / bars.length : plotW
  const thickness = Math.max(1, Math.min(24, slot > 14 ? slot - 10 : slot * 0.7))
  const barAnchor = (i: number): Anchor => (bars.length > 8 && i === bars.length - 1 ? 'end' : 'middle')
  const shownBars = pickLabels(
    bars.map((_, i) => left + slot * i + slot / 2 + (barAnchor(i) === 'end' ? thickness / 2 : 0)),
    bars.map((b) => b.label),
    barAnchor,
  )
  const best = bars.reduce((a, b) => (b.value > a.value ? b : a), bars[0])

  if (!anything) return <p className="empty">{empty ?? 'Nothing to show for this range.'}</p>

  return (
    <div className="fig2" ref={ref} style={{ height }}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={bars.map((b) => `${b.label} ${format(b.value)}`).join(', ')}>
          {axis.map((t) => (
            <g key={t}>
              <line
                x1={left} x2={w - PAD.right}
                y1={PAD.top + plotH * (1 - t / top)} y2={PAD.top + plotH * (1 - t / top)}
                stroke="var(--line)" strokeWidth="1"
              />
              <text x={left - 8} y={PAD.top + plotH * (1 - t / top) + 4} textAnchor="end" fontSize="12" fill="var(--mute)">
                {format(t)}
              </text>
            </g>
          ))}
          {bars.map((b, i) => {
            const bh = (b.value / top) * plotH
            const x = left + slot * i + (slot - thickness) / 2
            const y = PAD.top + plotH - bh
            return (
              <g key={b.key}>
                <title>{b.title ?? `${b.label}: ${format(b.value)}`}</title>
                {bh > 0 && (
                  <path
                    d={roundedTop(x, y, thickness, bh, 4)}
                    fill={colour}
                    opacity={b.dim ? 0.4 : 1}
                  />
                )}
                {shownBars.has(i) ? (
                  <text x={x + thickness / 2 + (barAnchor(i) === 'end' ? thickness / 2 : 0)} y={h - 8} textAnchor={barAnchor(i)} fontSize="12" fill="var(--mute)">
                    {b.label}
                  </text>
                ) : null}
                {b === best && b.value > 0 && (
                  <text x={x + thickness / 2} y={y - 6} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--ink)">
                    {format(b.value)}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      )}
    </div>
  )
}

/** A column with a rounded cap and a square foot on the baseline. */
function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h)
  return [
    `M ${x} ${y + h}`,
    `L ${x} ${y + rr}`,
    `A ${rr} ${rr} 0 0 1 ${x + rr} ${y}`,
    `L ${x + w - rr} ${y}`,
    `A ${rr} ${rr} 0 0 1 ${x + w} ${y + rr}`,
    `L ${x + w} ${y + h}`,
    'Z',
  ].join(' ')
}

export interface Part {
  key: string
  name: string
  value: number
  colour: string
}

/**
 * One whole, split into its parts. The share is printed inside a block only
 * when it fits; the legend and the table carry the rest.
 */
export function SplitBar({ parts, format }: { parts: Part[]; format: (v: number) => string }) {
  const [focus, setFocus] = useState<string | null>(null)
  const total = parts.reduce((s, p) => s + p.value, 0)
  const live = parts.filter((p) => p.value > 0)
  // Shares that add up to 100, keyed by part.
  const pc = new Map(parts.map((p, i) => [p.key, shares(parts.map((x) => x.value))[i] ?? 0]))

  if (!total) return <p className="empty">Nothing logged in this range.</p>

  return (
    <>
      <div
        className="split"
        role="img"
        aria-label={live.map((p) => `${p.name} ${format(p.value)}, ${pc.get(p.key)} per cent`).join('; ')}
      >
        {live.map((p) => {
          const share = p.value / total
          return (
            <button
              key={p.key}
              type="button"
              className={`sg${focus && focus !== p.key ? ' dim' : ''}${focus === p.key ? ' on' : ''}`}
              style={{ width: `${share * 100}%`, background: p.colour }}
              aria-label={`${p.name}: ${format(p.value)}, ${pc.get(p.key)} per cent`}
              onPointerEnter={() => setFocus(p.key)}
              onPointerLeave={() => setFocus((f) => (f === p.key ? null : f))}
              onFocus={() => setFocus(p.key)}
              onBlur={() => setFocus(null)}
            />
          )
        })}
      </div>
      <div className="splitk">
        {parts.map((p) => (
          <button
            key={p.key}
            type="button"
            className={`sk${focus && focus !== p.key ? ' dim' : ''}${focus === p.key ? ' on' : ''}`}
            onPointerEnter={() => setFocus(p.key)}
            onPointerLeave={() => setFocus((f) => (f === p.key ? null : f))}
          >
            <b>{pc.get(p.key) ?? 0}%</b>
            <span>
              <span className="dot" style={{ background: p.colour }} />
              {p.name}
            </span>
            <small>{format(p.value)}</small>
          </button>
        ))}
      </div>
    </>
  )
}

export interface CalDay {
  date: string
  /** Minutes; null when nothing at all was recorded that day. */
  value: number | null
  /** Not asked for that day, and nothing given. */
  resting?: boolean
  isToday: boolean
  title: string
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEK_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', '']

/** The value at a quantile of a sorted list. */
function at(sorted: number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
}

/**
 * One square a day, weeks as columns, Monday at the top: a week or a year
 * reads the same way, and nothing has to be counted to be seen. Shade is
 * time given, in four steps cut at the range's own quarters, so a light
 * record and a heavy one both use the whole scale. A square opens its day.
 */
export function Calendar({ days, colour, onPick, label, format }: {
  days: CalDay[]
  colour: string
  onPick: (date: string) => void
  label: string
  format: (v: number) => string
}) {
  const lead = days.length ? (new Date(`${days[0]!.date}T12:00:00`).getDay() + 6) % 7 : 0
  const weeks = Math.ceil((lead + days.length) / 7)
  const given = days.map((d) => d.value ?? 0).filter((v) => v > 0).sort((a, b) => a - b)
  const cuts = given.length ? [at(given, 0.25), at(given, 0.5), at(given, 0.75)] : []
  const level = (v: number | null) => (v == null || v <= 0 ? 0 : 1 + cuts.filter((c) => v > c).length)

  const last = days.length - 1
  const [focus, setFocus] = useState(last)
  const f = Math.min(focus, Math.max(0, last))
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const newest = days[last]?.date
  useEffect(() => {
    setFocus(last)
    if (scroller) scroller.scrollLeft = scroller.scrollWidth
  }, [scroller, newest, last])

  function move(e: React.KeyboardEvent) {
    const step: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }
    let next: number | null = null
    if (e.key in step) next = f + step[e.key]!
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = last
    if (next == null) return
    e.preventDefault()
    const to = Math.max(0, Math.min(last, next))
    setFocus(to)
    scroller?.querySelector<HTMLElement>(`[data-i="${to}"]`)?.focus()
  }

  const months = Array.from({ length: weeks }, (_, w) => {
    const i = Math.max(0, w * 7 - lead)
    const d = days[i]?.date
    const prev = w > 0 ? days[Math.max(0, (w - 1) * 7 - lead)]?.date : undefined
    return d && (!prev || prev.slice(5, 7) !== d.slice(5, 7)) ? MONTH_SHORT[Number(d.slice(5, 7)) - 1] : ''
  })

  return (
    // Fewer weeks get larger squares, so a month is not a postage stamp.
    <div className="cal" data-size={weeks <= 14 ? 'l' : weeks <= 27 ? 'm' : undefined}>
      <div className="calScroll" ref={setScroller}>
        <div className="calDays" aria-hidden="true">
          <span />
          {WEEK_LABELS.map((w, i) => <span key={i}>{w}</span>)}
        </div>
        <div className="calCols">
          <div className="calMonths" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${weeks}, var(--cell))` }}>
            {months.map((m, i) => <span key={i}>{m}</span>)}
          </div>
          <div className="calGrid" role="group" aria-label={`${label}. The arrow keys move between days.`} onKeyDown={move}>
            {Array.from({ length: lead }, (_, i) => <span key={`p${i}`} className="pad" />)}
            {days.map((d, i) => (
              <button
                key={d.date}
                type="button"
                data-i={i}
                data-l={level(d.value)}
                tabIndex={i === f ? 0 : -1}
                className={[d.value == null ? 'none' : '', d.resting ? 'rest' : '', d.isToday ? 'td' : ''].filter(Boolean).join(' ') || undefined}
                style={{ '--c': colour } as React.CSSProperties}
                title={d.title}
                aria-label={d.title}
                onFocus={() => setFocus(i)}
                onClick={() => onPick(d.date)}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="calKey" aria-hidden="true">
        <span>Less</span>
        {[0, 1, 2, 3, 4].map((l) => <i key={l} data-l={l} style={{ '--c': colour } as React.CSSProperties} />)}
        <span>More</span>
        {cuts.length > 0 && <span className="cuts">Steps at {cuts.map(format).join(', ')}</span>}
        <span className="cuts"><i className="none" /> nothing recorded</span>
      </div>
    </div>
  )
}

/** Horizontal bars with a hairline where the minimum sits. */
export function BarRows({ rows, format }: {
  rows: Array<{ key: string; label: string; value: number; target?: number; colour: string; note?: string }>
  format: (v: number) => string
}) {
  const top = Math.max(1, ...rows.map((r) => Math.max(r.value, r.target ?? 0)))
  return (
    <div className="brows">
      {rows.map((r) => (
        <div className="brow" key={r.key}>
          <span>{r.label}</span>
          <div className="bt" title={`${r.label}: ${format(r.value)}${r.target ? ` of ${format(r.target)}` : ''}`}>
            <i style={{ width: `${(r.value / top) * 100}%`, background: r.colour }} />
            {r.target != null && r.target > 0 && <u style={{ left: `${(r.target / top) * 100}%` }} />}
          </div>
          <span className="v">{r.note ?? format(r.value)}</span>
        </div>
      ))}
    </div>
  )
}
