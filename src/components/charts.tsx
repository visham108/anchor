import { createContext, useContext, useEffect, useState, type PointerEvent, type ReactNode } from 'react'
import { formatDay } from '../lib/date'
import { Info, Reveal } from './ui'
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

/**
 * Which point of a chart is being read. A mouse reads what it rests on. A
 * finger rests on nothing, so what it tapped stays read until it taps elsewhere.
 */
export function useReading(indexAt: (x: number) => number | null) {
  const [at, setAt] = useState<number | null>(null)
  const read = (e: PointerEvent<Element>) => setAt(indexAt(e.clientX - e.currentTarget.getBoundingClientRect().left))
  const on = at != null
  useEffect(() => {
    if (!on) return
    const clear = () => setAt(null)
    // Before the chart's own handler, so a tap on another point reads that one.
    window.addEventListener('pointerdown', clear, true)
    return () => window.removeEventListener('pointerdown', clear, true)
  }, [on])
  return [at, {
    onPointerDown: read,
    onPointerMove: read,
    onPointerLeave: (e: PointerEvent<Element>) => { if (e.pointerType !== 'touch') setAt(null) },
    onPointerCancel: () => setAt(null),
  }] as const
}

type Anchor = 'start' | 'middle' | 'end'

/** The shortest step, in points, that may be one longer or shorter without looking uneven. */
const EVEN = 5

/** Points closer than this, in pixels, are drawn as the line alone: their dots would run together. */
const DOT_ROOM = 12

/**
 * Which axis labels to print so that none touches another. Labels are spaced
 * by their width, not their count, and stand at even steps, the last always
 * shown. The first is shown too where the steps can reach it: over a long
 * line a point more or less in one step is not seen, over a short one it is,
 * so there the steps are counted back from the last.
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
  const last = n - 1
  const fits = (out: number[]) => out.every((i, k) => k === 0 || span(i)[0] >= span(out[k - 1]!)[1])
  let ends = [last]
  for (let gaps = last; gaps > 0 && ends.length === 1; gaps--) {
    if (last % gaps && last / gaps < EVEN) continue
    const out = Array.from({ length: gaps + 1 }, (_, k) => Math.round((k * last) / gaps))
    if (fits(out)) ends = out
  }
  let back = [last]
  for (let step = 1; step < last && back.length === 1; step++) {
    const out = Array.from({ length: Math.floor(last / step) + 1 }, (_, k) => last - k * step).reverse()
    // The first label starts at the axis, so it can need more room than its neighbours.
    if (fits(out)) back = out
    else if (fits(out.slice(1))) back = out.slice(1)
  }
  return new Set(back.length > ends.length ? back : ends)
}

export interface Column {
  key: string
  label: string
  /** Right-aligned unless this says otherwise. */
  lead?: boolean
}

/** The name a table inside a figure is known by: the figure's own title. */
const TableName = createContext('The numbers')

export function DataTable({ columns, rows, caption, label }: {
  columns: Column[]
  rows: Array<Record<string, ReactNode>>
  caption?: string
  label?: string
}) {
  const fromFigure = useContext(TableName)
  return (
    // Focusable, so a table wider than the screen scrolls from the keyboard too.
    <div className="tableWrap" tabIndex={0} role="region" aria-label={caption ?? label ?? fromFigure}>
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
export function Figure({ title, note, table, tableLabel = 'Show the numbers', wide, flex, children, aside }: {
  title: string
  note?: ReactNode
  table?: ReactNode
  /** What the fold under the picture is called. */
  tableLabel?: string
  wide?: boolean
  flex?: boolean
  children: ReactNode
  aside?: ReactNode
}) {
  // A long note keeps its first sentence in view and folds the rest under (i),
  // so a chart is read before its small print.
  const [lead, more] = typeof note === 'string' ? splitNote(note) : [note, null]
  const lastWord = String(lead).lastIndexOf(' ') + 1
  return (
    <section className={`card2${wide ? ' wide' : ''}${flex ? ' flex' : ''}`}>
      <div className="hd3">
        <div>
          <h3>{whole(title)}</h3>
          {lead && (
            <p className="cap">
              {/* The mark is held to the last word, so it never falls on a line of its own. */}
              {more ? (
                <>
                  {String(lead).slice(0, lastWord)}
                  <span className="hold">{String(lead).slice(lastWord)}<Info label={title}>{more}</Info></span>
                </>
              ) : lead}
            </p>
          )}
        </div>
        {aside && <div className="row" style={{ flexWrap: 'nowrap' }}>{aside}</div>}
      </div>
      {/* Header, picture, numbers: a pair of cards side by side shares all three rows. */}
      <div className="fbody">
        <div className="fmain">{children}</div>
        {table && (
          <Reveal className="numbers" summary={tableLabel}>
            <TableName.Provider value={`The numbers: ${title}`}>{table}</TableName.Provider>
          </Reveal>
        )}
      </div>
    </section>
  )
}

/** A time such as 3h 24m stays on one line of a heading. */
const whole = (title: string) => title.replace(/(\d+h) (\d\dm)/g, '$1\u00a0$2')

/** The first sentence of a note, and what follows it. */
export function splitNote(note: string): [string, string | null] {
  const at = note.search(/\.\s(?=[A-Z0-9])/)
  if (at < 0 || at > note.length - 12) return [note, null]
  return [note.slice(0, at + 1).trim(), note.slice(at + 1).trim()]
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
  /** Points that cover only part of their period, drawn hollow and left out of the average. */
  partial?: Set<string>
}

/** Whether a point is not whole yet, so it stands apart from the line. */
const unfinished = (s: Series, x: string) => s.pending === x || !!s.partial?.has(x)

/** Whether a point is part of its series' line. */
function drawn(s: Series, p: { x: string; y: number | null }): p is { x: string; y: number } {
  return p.y != null && !s.gaps?.has(p.x) && !unfinished(s, p.x)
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
export function TimeLine({ series, format, max, min = 0, markLast, height = 280, integer, axis, minutes, xLabel, tipLabel, marks, average, dots: dotted }: {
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
  /**
   * The marked series' average, worked out over the days themselves. Without
   * it the points are averaged, which weighs a two-day week like a whole one.
   */
  average?: number | null
  /** Draws every point, where there is room to tell them apart. */
  dots?: boolean
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  // With several lines on one plot, one can be picked out: held by a click,
  // a tap or a key, or shown for as long as a pointer rests on its name.
  const [held, setHeld] = useState<string | null>(null)
  const [resting, setResting] = useState<string | null>(null)
  const many = series.length > 2
  const picked = many ? resting ?? held : null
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
  const dots = dotted && plotW / Math.max(1, xs.length - 1) >= DOT_ROOM
  const [read, reading] = useReading((x) => Math.max(0, Math.min(xs.length - 1, Math.round(((x - left) / plotW) * (xs.length - 1)))))
  const hover = read != null && read < xs.length ? read : null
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
        mean: average !== undefined ? average : extremes(marked.points.map((p) => (unfinished(marked, p.x) ? null : p.y))).mean,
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
            {...reading}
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

            {(picked ? [...series.filter((s) => s.id !== picked), ...series.filter((s) => s.id === picked)] : series).map((s) => {
              const runs: Array<Array<[number, number]>> = []
              let run: Array<[number, number]> = []
              s.points.forEach((p, i) => {
                if (!drawn(s, p)) {
                  if (run.length) runs.push(run)
                  run = []
                } else run.push([xAt(i), yAt(p.y)])
              })
              if (run.length) runs.push(run)

              return (
                <g key={s.id} opacity={picked && picked !== s.id ? 0.16 : 1}>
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
                  {runs.filter((r) => dots || r.length === 1).flat().map(([x, y]) => (
                    <circle key={`d${x}`} cx={x} cy={y} r={dots ? 4 : 2.5} fill={s.colour} stroke="var(--panel)" strokeWidth={dots ? 1.5 : 0} />
                  ))}
                  {s.points.map((p, i) => (p.y == null || !unfinished(s, p.x) ? null : (
                    <circle
                      key={`u${p.x}`} className="unfinished" cx={xAt(i)} cy={yAt(p.y)} r="4"
                      fill="var(--panel)" stroke={s.colour} strokeWidth="2"
                    >
                      <title>{s.pending === p.x ? 'So far today' : 'Part of a week'}</title>
                    </circle>
                  )))}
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
            style={many ? {
              // A list of lines is wider than a line of text: it opens beside
              // the hairline, on whichever side has the room.
              left: xAt(hover),
              top: PAD.top,
              width: 'max-content',
              transform: xAt(hover) > w / 2 ? 'translate(calc(-100% - 12px), 0)' : 'translate(12px, 0)',
            } : {
              left: Math.min(Math.max(xAt(hover), 70), w - 70),
              top: PAD.top,
              transform: 'translate(-50%, -4px)',
            }}
          >
            {many ? (
              <>
                <b>{tipName(xs[hover])}</b>
                {/* Largest first, the order the lines stand in at that point. */}
                {[...series]
                  .sort((a, b) => (b.points[hover]?.y ?? -1) - (a.points[hover]?.y ?? -1))
                  .map((s) => {
                    const v = s.points[hover]?.y
                    return (
                      <div className="tr" key={s.id}>
                        <span><i className="dot" style={{ background: s.colour }} />{s.name}</span>
                        {v == null ? '—' : format(v)}
                      </div>
                    )
                  })}
              </>
            ) : (
              <>
                {tipName(xs[hover])}
                {series.map((s) => {
                  const v = s.points[hover]?.y
                  return ` · ${s.name} ${v == null ? '—' : format(v)}`
                })}
              </>
            )}
          </div>
        )}
      </div>

      {(series.length > 1 || ex?.mean != null) && (
        <ul className="legend">
          {series.length > 1 && series.map((s) => (
            <li key={s.id}>
              {many ? (
                <button
                  type="button"
                  className={`pick${picked && picked !== s.id ? ' dim' : ''}`}
                  aria-pressed={held === s.id}
                  onPointerEnter={(e) => { if (e.pointerType !== 'touch') setResting(s.id) }}
                  onPointerLeave={(e) => { if (e.pointerType !== 'touch') setResting(null) }}
                  onClick={() => { setResting(null); setHeld((f) => (f === s.id ? null : s.id)) }}
                >
                  <span className="dot" style={{ background: s.colour }} />
                  {s.name}
                </button>
              ) : (
                <>
                  <span className="dot" style={{ background: s.colour }} />
                  {s.name}
                </>
              )}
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
export function Columns({ bars, format, height = 280, colour = 'var(--s)', max, empty, integer, minutes }: {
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
export function SplitBar({ parts, of, format }: {
  parts: Part[]
  /**
   * What the shares are of, when that is not the parts added up: time held by
   * two parts at once is counted once in it, so the shares pass 100 together.
   */
  of?: number
  format: (v: number) => string
}) {
  const [focus, setFocus] = useState<string | null>(null)
  const total = parts.reduce((s, p) => s + p.value, 0)
  const live = parts.filter((p) => p.value > 0)
  // The first part's share is its plain rounding, as it is said elsewhere; the rest bring it to 100.
  const whole = shares(parts.map((x) => x.value), 0)
  const pc = new Map(parts.map((p, i) => [p.key, of ? Math.round((p.value / of) * 100) : whole[i] ?? 0]))

  if (!total) return <p className="empty">Nothing logged in this range.</p>

  return (
    <>
      <div
        className="split"
        role="group"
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
            aria-pressed={focus === p.key}
            // A pointer picks out a part by resting on it; a finger, which leaves
            // nothing resting, picks it with a tap and lets it go with another.
            onPointerEnter={(e) => { if (e.pointerType !== 'touch') setFocus(p.key) }}
            onPointerLeave={(e) => { if (e.pointerType !== 'touch') setFocus((f) => (f === p.key ? null : f)) }}
            onPointerUp={(e) => { if (e.pointerType === 'touch') setFocus((f) => (f === p.key ? null : p.key)) }}
            // Enter and Space click with no pointer at all (detail 0).
            onClick={(e) => { if (e.detail === 0) setFocus((f) => (f === p.key ? null : p.key)) }}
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


/** Horizontal bars with a hairline where the minimum sits. */
export function BarRows({ rows, format, max }: {
  rows: Array<{ key: string; label: string; value: number; target?: number; colour: string; note?: string }>
  format: (v: number) => string
  /** A fixed full length, such as 100 for shares; otherwise the largest row. */
  max?: number
}) {
  const top = max ?? Math.max(1, ...rows.map((r) => Math.max(r.value, r.target ?? 0)))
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
