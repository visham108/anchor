import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { formatDay } from '../lib/date'
import { MINUTE_STEPS, niceScale } from '../lib/insights/scale'
import { extremes } from '../lib/insights/trend'
import { shares } from '../lib/percent'

/** Measures a box so charts can be drawn at real pixels, not stretched. */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect
      if (r) setSize({ w: Math.round(r.width), h: Math.round(r.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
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
              {showTable ? 'Chart' : 'Table'}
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
  const labelEvery = Math.max(1, Math.ceil(xs.length / Math.max(2, Math.min(6, Math.floor(plotW / 70)))))
  const marked = marks ? series.find((s) => s.id === marks) : undefined
  const ex = marked ? extremes(marked.points.map((p) => p.y)) : null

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
                <text x={left - 8} y={yAt(t) + 4} textAnchor="end" fontSize="11" fill="var(--mute)">
                  {format(t)}
                </text>
              </g>
            ))}

            {xs.map((x, i) =>
              (i % labelEvery === 0 && xs.length - 1 - i >= labelEvery / 2) || i === xs.length - 1 ? (
                <text key={x} x={xAt(i)} y={h - 8} textAnchor={xs.length === 1 ? 'middle' : i === 0 ? 'start' : i === xs.length - 1 ? 'end' : 'middle'} fontSize="11" fill="var(--mute)">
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
                if (p.y == null) {
                  if (run.length) runs.push(run)
                  run = []
                } else run.push([xAt(i), yAt(p.y)])
              })
              if (run.length) runs.push(run)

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
              const anchor = x < left + 50 ? 'start' : x > w - PAD.right - 50 ? 'end' : 'middle'
              return (
                <g key={k === 0 ? 'hi' : 'lo'}>
                  <circle cx={x} cy={y} r="5.5" fill="var(--panel)" stroke={marked.colour} strokeWidth="2" />
                  <text
                    x={x} y={above ? Math.max(11, y - 10) : Math.min(PAD.top + plotH + 14, y + 19)}
                    textAnchor={anchor} fontSize="11" fontWeight="600" fill="var(--ink)"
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
  const every = Math.max(1, Math.ceil(bars.length / Math.max(1, Math.floor(plotW / 56))))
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
              <text x={left - 8} y={PAD.top + plotH * (1 - t / top) + 4} textAnchor="end" fontSize="11" fill="var(--mute)">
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
                {(i % every === 0 && (bars.length - 1 - i >= every || i === bars.length - 1)) || i === bars.length - 1 ? (
                  <text x={x + thickness / 2} y={h - 8} textAnchor={bars.length > 8 && i === bars.length - 1 ? 'end' : 'middle'} fontSize="11" fill="var(--mute)">
                    {b.label}
                  </text>
                ) : null}
                {b === best && b.value > 0 && (
                  <text x={x + thickness / 2} y={y - 6} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--ink)">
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

export interface GridRow {
  id: string
  name: string
  cells: Array<{
    date: string
    state: 'met' | 'partial' | 'empty' | 'resting' | 'untracked'
    progress: number
    beyond: number
    isToday: boolean
    title: string
  }>
}

const STATE_CLASS: Record<GridRow['cells'][number]['state'], string> = {
  met: 'c m',
  partial: 'c',
  empty: 'c',
  resting: 'c o',
  untracked: 'c u',
}

/** Every box against every day. A cell is a link into that date. */
export function DayGrid({ rows, dates, colourOf, onPick }: {
  rows: GridRow[]
  dates: string[]
  colourOf: (id: string) => string
  onPick: (date: string) => void
}) {
  const every = dates.length > 40 ? 7 : dates.length > 16 ? 3 : 1
  return (
    <div className="scroll">
      <div
        className="grid"
        style={{ gridTemplateColumns: `minmax(7.5em, max-content) repeat(${dates.length}, minmax(15px, 1fr))` }}
      >
        <span />
        {dates.map((d, i) => (
          <span key={d} className={`h${d === dates[dates.length - 1] ? ' today' : ''}`}>
            {i % every === 0 ? d.slice(8).replace(/^0/, '') : ''}
          </span>
        ))}
        {rows.map((row) => (
          <Fragment key={row.id}>
            <span className="n">{row.name}</span>
            {row.cells.map((cell) => (
              <button
                key={cell.date}
                type="button"
                className={[
                  STATE_CLASS[cell.state],
                  cell.beyond > 0 ? 'x' : '',
                  cell.isToday ? 'td ip' : '',
                ].filter(Boolean).join(' ')}
                title={cell.title}
                aria-label={cell.title}
                onClick={() => onPick(cell.date)}
              >
                {cell.progress > 0 && (
                  <i style={{ height: `${Math.round(cell.progress * 100)}%`, background: colourOf(row.id) }} />
                )}
              </button>
            ))}
          </Fragment>
        ))}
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
