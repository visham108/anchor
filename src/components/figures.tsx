import { useState, type ReactNode } from 'react'
import { MINUTE_STEPS, niceScale } from '../lib/insights/scale'
import { pickLabels, useSize } from './charts'

/*
 * The rounder figures: a gauge, a ring, a web and stacked columns. They follow
 * the rules the line and column charts already keep — marks in the series'
 * colour, every word in a text colour, a 2px surface gap between fills, and
 * the numbers one switch away as a table.
 */

export interface Slice {
  key: string
  name: string
  value: number
  colour: string
  /** Drawn as an empty, hatched slice: time that was not given. */
  hollow?: boolean
}

/** A point on a circle, with 0 at twelve o'clock and angles running clockwise. */
function at(cx: number, cy: number, r: number, a: number): [number, number] {
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)]
}

/** A ring segment from angle a0 to a1, between radii r0 and r1. */
function sector(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string {
  const span = Math.min(a1 - a0, Math.PI * 2 - 1e-4)
  const end = a0 + span
  const large = span > Math.PI ? 1 : 0
  const [x0, y0] = at(cx, cy, r1, a0)
  const [x1, y1] = at(cx, cy, r1, end)
  const [x2, y2] = at(cx, cy, r0, end)
  const [x3, y3] = at(cx, cy, r0, a0)
  return [
    `M ${x0} ${y0}`,
    `A ${r1} ${r1} 0 ${large} 1 ${x1} ${y1}`,
    `L ${x2} ${y2}`,
    `A ${r0} ${r0} 0 ${large} 0 ${x3} ${y3}`,
    'Z',
  ].join(' ')
}

/**
 * A ring and its key. The key is a table in all but name — name, amount and
 * share in fixed columns — so the figures line up however long a name runs.
 */
export function Donut({ slices, format, centre, label, size = 196, thickness = 26 }: {
  slices: Slice[]
  format: (v: number) => string
  centre: ReactNode
  /** What the whole ring is, for a screen reader. */
  label: string
  size?: number
  thickness?: number
}) {
  const [focus, setFocus] = useState<string | null>(null)
  const total = slices.reduce((s, p) => s + Math.max(0, p.value), 0)
  const c = size / 2
  const r1 = c - 2
  const r0 = r1 - thickness
  let angle = 0

  return (
    <div className="donut">
      <div className="ring" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          role="img"
          aria-label={`${label}: ${slices.map((s) => `${s.name} ${format(s.value)}, ${total ? Math.round((s.value / total) * 100) : 0} per cent`).join('; ')}`}
        >
          <defs>
            <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="var(--track)" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--line2)" strokeWidth="2" />
            </pattern>
          </defs>
          {total <= 0 && <circle cx={c} cy={c} r={(r0 + r1) / 2} fill="none" stroke="var(--track)" strokeWidth={thickness} />}
          {total > 0 && slices.map((s) => {
            if (s.value <= 0) return null
            const a0 = angle
            const a1 = angle + (s.value / total) * Math.PI * 2
            angle = a1
            const on = focus === s.key
            return (
              <path
                key={s.key}
                d={sector(c, c, on ? r0 - 3 : r0, r1, a0, a1)}
                fill={s.hollow ? 'url(#hatch)' : s.colour}
                stroke="var(--panel)"
                strokeWidth="2"
                strokeLinejoin="round"
                opacity={focus && !on ? 0.35 : 1}
                onPointerEnter={() => setFocus(s.key)}
                onPointerLeave={() => setFocus((f) => (f === s.key ? null : f))}
              >
                <title>{`${s.name}: ${format(s.value)}, ${Math.round((s.value / total) * 100)}%`}</title>
              </path>
            )
          })}
        </svg>
        <div className="centre">{centre}</div>
      </div>
      <div className="dkey" role="list">
        {slices.map((s) => (
          <div
            role="listitem"
            key={s.key}
            className={`dk${focus && focus !== s.key ? ' dim' : ''}`}
            onPointerEnter={() => setFocus(s.key)}
            onPointerLeave={() => setFocus((f) => (f === s.key ? null : f))}
          >
            <span className="nm">
              <span className={s.hollow ? 'dot hollow' : 'dot'} style={s.hollow ? undefined : { background: s.colour }} />
              {s.name}
            </span>
            <span className="v">{format(s.value)}</span>
            <span className="pc">{total ? `${Math.round((s.value / total) * 100)}%` : '—'}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** The barometer's bands. Each starts where the one before it ends. */
export const BANDS = [
  { from: 0, to: 50, name: 'Rebuilding' },
  { from: 50, to: 70, name: 'Consistent' },
  { from: 70, to: 90, name: 'Good Standing' },
  { from: 90, to: 100, name: 'Excellent' },
] as const

/**
 * A half dial from 0 to 100, cut into the barometer's bands. The band the
 * score sits in is lit; the needle says exactly where.
 */
export function Gauge({ value, tier }: { value: number | null; tier: string | null }) {
  const w = 320
  const h = 184
  const cx = w / 2
  const cy = 160
  const r1 = 136
  const r0 = 114
  const angleOf = (v: number) => -Math.PI / 2 + (Math.max(0, Math.min(100, v)) / 100) * Math.PI
  const active = value == null ? -1 : BANDS.findIndex((b) => value < b.to || (b.to === 100 && value >= 100))

  return (
    <div className="gauge">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={value == null ? 'No score in this range.' : `Average score ${value.toFixed(1)} of 100: ${tier}.`}
      >
        {BANDS.map((b, i) => (
          <path
            key={b.name}
            d={sector(cx, cy, r0, r1, angleOf(b.from), angleOf(b.to))}
            fill={i === active ? 'var(--gold)' : 'var(--track)'}
            stroke="var(--panel)"
            strokeWidth="3"
          >
            <title>{`${b.name}: ${b.from}–${b.to}`}</title>
          </path>
        ))}
        {[50, 70, 90].map((t) => {
          const [x, y] = at(cx, cy, r1 + 13, angleOf(t))
          return (
            <text key={t} x={x} y={y + 4} textAnchor="middle" fontSize="12" fill="var(--mute)">{t}</text>
          )
        })}
        {/* The ends are labelled under the arc, where they cannot run off the edge. */}
        {[0, 100].map((t) => (
          <text key={t} x={t === 0 ? cx - (r0 + r1) / 2 : cx + (r0 + r1) / 2} y={cy + 17} textAnchor="middle" fontSize="12" fill="var(--mute)">{t}</text>
        ))}
        {value != null && (() => {
          // A pointer across the band, not a needle from the centre: the
          // number lives in the bowl and nothing should cross it.
          const [x0, y0] = at(cx, cy, r0 - 9, angleOf(value))
          const [x1, y1] = at(cx, cy, r1 + 4, angleOf(value))
          return (
            <g>
              <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="var(--panel)" strokeWidth="7" strokeLinecap="round" />
              <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
            </g>
          )
        })()}
      </svg>
      <div className="gv">
        <span className="bigscore">{value == null ? '—' : value.toFixed(1)}</span>
        <span className="lab">{tier ?? 'Nothing recorded'}</span>
      </div>
    </div>
  )
}

/** A web of values on a shared 0–100 scale, one spoke per name. */
export function Radar({ points, colour = 'var(--s)', format, height = 300 }: {
  points: Array<{ key: string; label: string; value: number; title?: string }>
  colour?: string
  format: (v: number) => string
  height?: number
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const cx = w / 2
  const cy = h / 2
  // The side labels sit beside the web, so on a narrow screen the web
  // shrinks until the widest of them fits rather than running off the edge.
  const labelW = Math.max(0, ...points.map((p) => (p.label.length + format(p.value).length) * 7 + 5))
  const R = Math.max(10, Math.min(h / 2 - 40, w / 2 - 24 - labelW))
  const n = points.length
  const angle = (i: number) => (i / n) * Math.PI * 2
  const ring = (f: number) => points.map((_, i) => at(cx, cy, R * f, angle(i)).join(',')).join(' ')
  const best = points.reduce((a, b) => (b.value > a.value ? b : a), points[0])

  return (
    <div className="fig2" ref={ref} style={{ height }}>
      {w > 0 && n > 2 && (
        <svg width={w} height={h} role="img" aria-label={points.map((p) => `${p.label} ${format(p.value)}`).join(', ')}>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <polygon key={f} points={ring(f)} fill="none" stroke="var(--line)" strokeWidth="1" />
          ))}
          {points.map((p, i) => {
            const [x, y] = at(cx, cy, R, angle(i))
            return <line key={p.key} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--line)" strokeWidth="1" />
          })}
          <polygon
            points={points.map((p, i) => at(cx, cy, R * Math.min(1, p.value / 100), angle(i)).join(',')).join(' ')}
            fill={colour}
            fillOpacity="0.14"
            stroke={colour}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {points.map((p, i) => {
            const [x, y] = at(cx, cy, R * Math.min(1, p.value / 100), angle(i))
            const [lx, ly] = at(cx, cy, R + 20, angle(i))
            const anchor = Math.abs(lx - cx) < 8 ? 'middle' : lx > cx ? 'start' : 'end'
            return (
              <g key={p.key}>
                <title>{p.title ?? `${p.label}: ${format(p.value)}`}</title>
                <circle cx={x} cy={y} r="6" fill="var(--panel)" />
                <circle cx={x} cy={y} r="4" fill={colour} />
                <text x={lx} y={ly} textAnchor={anchor} fontSize="12" fill="var(--mute)">
                  <tspan fontWeight="600" fill="var(--ink)">{p.label}</tspan>
                  <tspan dx="5" fontWeight={p === best ? 600 : 400}>{format(p.value)}</tspan>
                </text>
              </g>
            )
          })}
        </svg>
      )}
    </div>
  )
}

export interface Stack {
  key: string
  name: string
  colour: string
}

const SPAD = { top: 14, right: 16, bottom: 26 }

/**
 * Columns cut into their parts. The parts keep one order from the baseline up
 * in every column, so a part can be followed across; the top of a column is
 * its total, and hovering it names every part.
 */
export function StackedColumns({ columns, stacks, format, height = 280, minutes, max, tipTitle }: {
  columns: Array<{ key: string; label: string; parts: Record<string, number> }>
  stacks: Stack[]
  format: (v: number) => string
  height?: number
  minutes?: boolean
  max?: number
  tipTitle?: (key: string) => string
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const totals = columns.map((c) => stacks.reduce((s, k) => s + Math.max(0, c.parts[k.key] ?? 0), 0))
  const scale = niceScale(Math.max(0, ...totals), 4, { steps: minutes ? MINUTE_STEPS : undefined })
  const top = max ?? scale.top
  const ticks = max == null ? scale.ticks : [0, 0.25, 0.5, 0.75, 1].map((f) => top * f)
  const widest = ticks.map(format).reduce((n, l) => Math.max(n, l.length), 1)
  const left = Math.max(28, Math.min(84, widest * 7 + 14))
  const plotW = Math.max(1, w - left - SPAD.right)
  const plotH = Math.max(1, h - SPAD.top - SPAD.bottom)
  const slot = columns.length ? plotW / columns.length : plotW
  const gap = slot > 14 ? Math.min(14, slot * 0.3) : slot > 4 ? 1 : 0
  const thick = Math.max(1, Math.min(40, slot - gap))
  const colAnchor = (i: number): 'middle' | 'end' =>
    columns.length > 1 && i === columns.length - 1 && slot < 40 ? 'end' : 'middle'
  const shownCols = pickLabels(
    columns.map((_, i) => left + slot * i + (slot - thick) / 2 + thick / 2),
    columns.map((c) => c.label),
    colAnchor,
  )
  const y = (v: number) => SPAD.top + plotH - (v / top) * plotH

  if (!totals.some((t) => t > 0)) return <p className="empty">Nothing to show for this range.</p>

  return (
    <>
      <div className="fig2" ref={ref} style={{ height }}>
        {w > 0 && (
          <svg
            width={w}
            height={h}
            role="img"
            aria-label={`${stacks.map((s) => s.name).join(', ')}, stacked, for ${columns.length} periods.`}
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              const i = Math.floor((e.clientX - box.left - left) / slot)
              setHover(i >= 0 && i < columns.length ? i : null)
            }}
            onPointerLeave={() => setHover(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={left} x2={w - SPAD.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" />
                <text x={left - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="var(--mute)">{format(t)}</text>
              </g>
            ))}
            {hover != null && (
              <rect x={left + slot * hover} y={SPAD.top} width={slot} height={plotH} fill="var(--track)" />
            )}
            {columns.map((c, i) => {
              const x = left + slot * i + (slot - thick) / 2
              let base = 0
              const live = stacks.filter((s) => (c.parts[s.key] ?? 0) > 0)
              return (
                <g key={c.key}>
                  {live.map((s, j) => {
                    const v = c.parts[s.key] ?? 0
                    const y0 = y(base)
                    base += v
                    const y1 = y(base)
                    const hgt = Math.max(0, y0 - y1)
                    const last = j === live.length - 1
                    return (
                      <path
                        key={s.key}
                        d={last ? capped(x, y1, thick, hgt, Math.min(4, thick / 2)) : `M ${x} ${y1} h ${thick} v ${hgt} h ${-thick} Z`}
                        fill={s.colour}
                        stroke={thick > 3 ? 'var(--panel)' : 'none'}
                        strokeWidth={thick > 3 ? 1 : 0}
                      />
                    )
                  })}
                  {shownCols.has(i) && (
                    <text
                      x={x + thick / 2}
                      y={h - 8}
                      textAnchor={colAnchor(i)}
                      fontSize="12"
                      fill="var(--mute)"
                    >
                      {c.label}
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
        )}
        {hover != null && columns[hover] && (
          <div
            className="tip"
            style={{ left: Math.min(Math.max(left + slot * (hover + 0.5), 90), w - 90), top: SPAD.top, transform: 'translate(-50%, -4px)' }}
          >
            <b>{tipTitle ? tipTitle(columns[hover].key) : columns[hover].label} · {format(totals[hover])}</b>
            {stacks.slice().reverse().filter((s) => (columns[hover].parts[s.key] ?? 0) > 0).map((s) => (
              <span key={s.key}>{s.name} {format(columns[hover].parts[s.key] ?? 0)}</span>
            ))}
          </div>
        )}
      </div>
      <ul className="legend">
        {stacks.map((s) => (
          <li key={s.key}><span className="dot" style={{ background: s.colour }} />{s.name}</li>
        ))}
      </ul>
    </>
  )
}

/** A block with a rounded top, square on the side that meets the block below. */
function capped(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.max(0, Math.min(r, w / 2, h))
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

/** A row of figures with a label under each — the period at a glance. */
export function Tiles({ items }: { items: Array<{ key: string; value: string; label: string; note?: string; lit?: boolean }> }) {
  return (
    <div className="tiles">
      {items.map((t) => (
        <div className={t.lit ? 'tile lit' : 'tile'} key={t.key}>
          <b>{t.value}</b>
          <span>{t.label}</span>
          {t.note && <small>{t.note}</small>}
        </div>
      ))}
    </div>
  )
}

export interface Night {
  key: string
  label: string
  /** Bedtime in minutes past the evening's midnight-before, so 23:30 is 1410 and 00:30 is 1470. */
  bed: number | null
  /** The next morning's waking, on the same clock: 04:30 is 1710. */
  wake: number | null
  title: string
}

/**
 * Each night as a bar hanging from bedtime down to the next waking. Time runs
 * down the page, the way a night is lived, and the bar's length is the sleep.
 */
export function NightBars({ nights, height = 300, clock }: {
  nights: Night[]
  height?: number
  clock: (m: number) => string
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const beds = nights.map((n) => n.bed).filter((v): v is number => v != null)
  const wakes = nights.map((n) => n.wake).filter((v): v is number => v != null)
  if (!beds.length || !wakes.length) return <p className="empty">No night in range has both a bedtime and a waking.</p>
  const step = 120
  const lo = Math.floor((Math.min(...beds, ...wakes) - 30) / step) * step
  const hi = Math.ceil((Math.max(...beds, ...wakes) + 30) / step) * step
  const ticks: number[] = []
  for (let t = lo; t <= hi; t += step) ticks.push(t)
  const left = 56
  const plotW = Math.max(1, w - left - SPAD.right)
  const plotH = Math.max(1, h - SPAD.top - SPAD.bottom)
  const y = (m: number) => SPAD.top + ((m - lo) / (hi - lo)) * plotH
  const slot = nights.length ? plotW / nights.length : plotW
  const thick = Math.max(1, Math.min(22, slot > 10 ? slot - Math.min(10, slot * 0.35) : slot * 0.75))
  const every = Math.max(1, Math.ceil(nights.length / Math.max(1, Math.floor(plotW / 64))))

  return (
    <div className="fig2" ref={ref} style={{ height }}>
      {w > 0 && (
        <svg
          width={w}
          height={h}
          role="img"
          aria-label={`Bedtime to waking for ${nights.length} nights.`}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            const i = Math.floor((e.clientX - box.left - left) / slot)
            setHover(i >= 0 && i < nights.length ? i : null)
          }}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={w - SPAD.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" />
              <text x={left - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="var(--mute)">{clock(t)}</text>
            </g>
          ))}
          {hover != null && <rect x={left + slot * hover} y={SPAD.top} width={slot} height={plotH} fill="var(--track)" />}
          {nights.map((n, i) => {
            const x = left + slot * i + (slot - thick) / 2
            const label = (i % every === 0 && nights.length - 1 - i >= every) || i === nights.length - 1
            return (
              <g key={n.key}>
                {n.bed != null && n.wake != null && n.wake > n.bed && (
                  <rect x={x} y={y(n.bed)} width={thick} height={Math.max(1, y(n.wake) - y(n.bed))} rx={Math.min(4, thick / 2)} fill="var(--k-sleep)" />
                )}
                {label && (
                  <text x={x + thick / 2} y={h - 8} textAnchor={nights.length > 8 && i === nights.length - 1 ? 'end' : 'middle'} fontSize="12" fill="var(--mute)">
                    {n.label}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      )}
      {hover != null && nights[hover] && (
        <div className="tip" style={{ left: Math.min(Math.max(left + slot * (hover + 0.5), 100), w - 100), top: SPAD.top, transform: 'translate(-50%, -4px)' }}>
          {nights[hover].title}
        </div>
      )}
    </div>
  )
}
