import { useState, type PointerEvent, type ReactNode } from 'react'
import { useReading, useSize } from './charts'
import { shares } from '../lib/percent'

/*
 * The rounder figures: a gauge, a ring, a web and the nights. They follow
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
export function Donut({ slices, format, centre, label, digits = 0, size = 196, thickness = 26 }: {
  slices: Slice[]
  format: (v: number) => string
  centre: ReactNode
  /** What the whole ring is, for a screen reader. */
  label: string
  /** Decimals on the shares. Whole numbers are made to add up to 100. */
  digits?: number
  size?: number
  thickness?: number
}) {
  const [focus, setFocus] = useState<string | null>(null)
  const total = slices.reduce((s, p) => s + Math.max(0, p.value), 0)
  const whole = shares(slices.map((s) => s.value))
  const pcOf = new Map(slices.map((s, i) => [s.key, digits ? (total ? (Math.max(0, s.value) / total) * 100 : 0).toFixed(digits) : String(whole[i] ?? 0)]))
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
          aria-label={`${label}: ${slices.map((s) => `${s.name} ${format(s.value)}, ${pcOf.get(s.key)} per cent`).join('; ')}`}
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
                <title>{`${s.name}: ${format(s.value)}, ${pcOf.get(s.key)}%`}</title>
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
            <span className="pc">{total ? `${pcOf.get(s.key)}%` : '—'}</span>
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

const SPAD = { top: 14, right: 16, bottom: 26 }

/** The number of columns that leaves the last row full, or as nearly full as can be. */
export function evenColumns(count: number, choices: number[]): number {
  const filled = (c: number) => ((count - 1) % c + 1) / c
  return choices.reduce((best, c) => (filled(c) > filled(best) ? c : best))
}

/** A row of figures with a label under each — the period at a glance. */
export function Tiles({ items }: { items: Array<{ key: string; value: string; label: string; note?: string; lit?: boolean }> }) {
  return (
    <div
      className="tiles"
      style={{
        ['--cols' as string]: evenColumns(items.length, [5, 4, 6, 3]),
        ['--colsMid' as string]: evenColumns(items.length, [4, 3, 5]),
      }}
    >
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
 * The nights as two lines, going to bed and waking, with the sleep shaded
 * between them. Time runs down the page, the way a night is lived. A night
 * missing either end breaks the band, and a line is never joined across a gap.
 */
export function NightLines({ nights, height = 300, clock }: {
  nights: Night[]
  height?: number
  clock: (m: number) => string
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const left = 56
  const plotW = Math.max(1, w - left - SPAD.right)
  const slot = nights.length ? plotW / nights.length : plotW
  const [read, reading] = useReading((x) => {
    const i = Math.floor((x - left) / slot)
    return i >= 0 && i < nights.length ? i : null
  })
  const beds = nights.map((n) => n.bed).filter((v): v is number => v != null)
  const wakes = nights.map((n) => n.wake).filter((v): v is number => v != null)
  if (!beds.length || !wakes.length) return <p className="empty">No night in range has both a bedtime and a waking.</p>
  const step = 120
  const lo = Math.floor((Math.min(...beds, ...wakes) - 30) / step) * step
  const hi = Math.ceil((Math.max(...beds, ...wakes) + 30) / step) * step
  const ticks: number[] = []
  for (let t = lo; t <= hi; t += step) ticks.push(t)
  const plotH = Math.max(1, h - SPAD.top - SPAD.bottom)
  const x = (i: number) => left + slot * (i + 0.5)
  const y = (m: number) => SPAD.top + ((m - lo) / (hi - lo)) * plotH
  const every = Math.max(1, Math.ceil(nights.length / Math.max(1, Math.floor(plotW / 64))))
  const hover = read != null && nights[read] ? read : null

  /** Stretches of nights next to each other that all pass a test, by index. */
  const stretches = (has: (n: Night) => boolean) => nights.reduce<number[][]>((out, n, i) => {
    if (!has(n)) return out
    const last = out[out.length - 1]
    if (last && last[last.length - 1] === i - 1) last.push(i)
    else out.push([i])
    return out
  }, [])
  const path = (is: number[], v: (n: Night) => number) => is.map((i, j) => `${j ? 'L' : 'M'} ${x(i)} ${y(v(nights[i]!))}`).join(' ')
  const slept = stretches((n) => n.bed != null && n.wake != null && n.wake > n.bed)
  const lines = [
    { key: 'bed', name: 'In bed', colour: 'var(--k-sleep)', of: (n: Night) => n.bed },
    { key: 'wake', name: 'Awake', colour: 'var(--gold)', of: (n: Night) => n.wake },
  ]

  return (
    <>
      <div className="fig2 nights" ref={ref} style={{ height }}>
        {w > 0 && (
          <svg width={w} height={h} role="img" aria-label={`Bedtime and waking for ${nights.length} nights, with the sleep between them.`} {...reading}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={left} x2={w - SPAD.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" />
                <text x={left - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="var(--mute)">{clock(t)}</text>
              </g>
            ))}
            {slept.map((is) => (is.length > 1 ? (
              <path
                key={is[0]} className="slept" fill="var(--k-sleep)" opacity="0.16"
                d={`${path(is, (n) => n.bed!)} ${path([...is].reverse(), (n) => n.wake!).replace('M', 'L')} Z`}
              />
            ) : (
              // A night on its own has no neighbour to shade towards.
              <line key={is[0]} className="slept" x1={x(is[0]!)} x2={x(is[0]!)} y1={y(nights[is[0]!]!.bed!)} y2={y(nights[is[0]!]!.wake!)} stroke="var(--k-sleep)" strokeWidth="6" opacity="0.16" />
            )))}
            {lines.map((l) => stretches((n) => l.of(n) != null).map((is) => (is.length > 1 ? (
              <path key={l.key + is[0]} className={l.key} d={path(is, (n) => l.of(n)!)} fill="none" stroke={l.colour} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            ) : (
              <circle key={l.key + is[0]} className={l.key} cx={x(is[0]!)} cy={y(l.of(nights[is[0]!]!)!)} r="3" fill={l.colour} />
            ))))}
            {nights.map((n, i) => ((i % every === 0 && nights.length - 1 - i >= every) || i === nights.length - 1 ? (
              <text key={n.key} x={i === nights.length - 1 && nights.length > 8 ? w - SPAD.right : x(i)} y={h - 8} textAnchor={nights.length > 8 && i === nights.length - 1 ? 'end' : 'middle'} fontSize="12" fill="var(--mute)">
                {n.label}
              </text>
            ) : null))}
            {hover != null && (
              <>
                <line x1={x(hover)} x2={x(hover)} y1={SPAD.top} y2={SPAD.top + plotH} stroke="var(--mute)" strokeWidth="1" />
                {lines.map((l) => {
                  const v = l.of(nights[hover]!)
                  return v == null ? null : <circle key={l.key} cx={x(hover)} cy={y(v)} r="5" fill={l.colour} stroke="var(--panel)" strokeWidth="2" />
                })}
              </>
            )}
          </svg>
        )}
        {hover != null && (
          <div className="tip" style={{ left: Math.min(Math.max(x(hover), 100), w - 100), top: SPAD.top, transform: 'translate(-50%, -4px)' }}>
            {nights[hover]!.title}
          </div>
        )}
      </div>
      <ul className="legend">
        {lines.map((l) => <li key={l.key}><span className="dot" style={{ background: l.colour }} />{l.name}</li>)}
        <li><span className="dot" style={{ background: 'color-mix(in srgb, var(--k-sleep) 24%, var(--panel))' }} />Asleep</li>
      </ul>
    </>
  )
}

export interface DotDay {
  date: string
  /** Null for a day with nothing recorded: neither clear nor a bloop. */
  hit: boolean | null
  /** The day in words, for a pointer or a tap. */
  title: string
}

/**
 * A dot a day, oldest first, for something that either came or did not. Rare
 * events leave a column chart nearly empty; here the clear runs between them
 * are what shows.
 */
export function DayDots({ days, label, note, names }: {
  days: DotDay[]
  label: string
  /** The line under the dots while no day is being read. */
  note: string
  names: { hit: string; clear: string }
}) {
  const [at, setAt] = useState<string | null>(null)
  const read = (e: PointerEvent<HTMLElement>) => {
    const key = (e.target as HTMLElement).dataset.d
    if (key) setAt(key)
  }
  const size = days.length <= 45 ? 'few' : days.length <= 130 ? 'some' : 'many'
  return (
    <>
      <div
        className={`dayDots ${size}`} role="img" aria-label={label}
        onPointerDown={read} onPointerMove={read}
        onPointerLeave={(e) => { if (e.pointerType !== 'touch') setAt(null) }}
      >
        {days.map((d) => (
          <i key={d.date} data-d={d.date} className={`${d.hit == null ? 'none' : d.hit ? 'hit' : 'clear'}${at === d.date ? ' on' : ''}`} />
        ))}
      </div>
      <p className="dotSaid" aria-live="polite">{days.find((d) => d.date === at)?.title ?? note}</p>
      <ul className="legend dotKey">
        <li><i className="clear" />{names.clear}</li>
        {days.some((d) => d.hit) && <li><i className="hit" />{names.hit}</li>}
        {days.some((d) => d.hit == null) && <li><i className="none" />Not filled in</li>}
      </ul>
    </>
  )
}
