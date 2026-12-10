import type { ReactNode } from 'react'

/**
 * The mark: an anchor whose arms are a strand of japa beads, its ring the
 * head bead. Drawn here at the size it is used — seven beads rather than the
 * icon's nine, because at thirty pixels nine beads blur into a line.
 */
export function Mark({ size = 34, title }: { size?: number; title?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className="markSvg"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <g fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
        <circle cx="32" cy="12.5" r="4.4" />
        <path d="M32 17.4V49" />
        <path d="M24 22.6h16" />
      </g>
      <g fill="currentColor">
        <circle cx="49.4" cy="38.3" r="2" />
        <circle cx="45.9" cy="45.3" r="2.8" />
        <circle cx="39.7" cy="50.1" r="3.3" />
        <circle cx="32" cy="51.8" r="3.8" />
        <circle cx="24.3" cy="50.1" r="3.3" />
        <circle cx="18.1" cy="45.3" r="2.8" />
        <circle cx="14.6" cy="38.3" r="2" />
      </g>
    </svg>
  )
}

export interface Choice<T extends string> {
  value: T
  label: string
}

/**
 * A choice of one from a few. `tabs` draws it as a row of words with a rule
 * under the chosen one — for switching what a page shows. `pills` draws it as
 * a tray — for a setting.
 */
export function Seg<T extends string>({
  label, value, options, onChange, look = 'pills',
}: {
  label: string
  value: T
  options: ReadonlyArray<Choice<T>>
  onChange: (v: T) => void
  look?: 'pills' | 'tabs'
}) {
  return (
    <div className={look === 'tabs' ? 'tabs' : 'pills'} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** One switch with one name: pressed or not. */
export function Toggle({
  pressed, onChange, children, title,
}: {
  pressed: boolean
  onChange: (next: boolean) => void
  children: ReactNode
  title?: string
}) {
  return (
    <button
      type="button"
      className="toggle"
      aria-pressed={pressed}
      title={title}
      onClick={() => onChange(!pressed)}
    >
      <span className="sw" aria-hidden="true" />
      {children}
    </button>
  )
}

/**
 * A number field that keeps what you typed while you type it, and reports
 * every valid value as it changes so the page moves with you.
 */
export function NumberField({
  value, onChange, max, step = 5, label, id, onEnter, className, placeholder, snap,
}: {
  value: number | null
  onChange: (n: number | null) => void
  max: number
  step?: number
  label: string
  id?: string
  onEnter?: () => void
  className?: string
  placeholder?: string
  /** Brings a typed number to an allowed value. Whole numbers unless given. */
  snap?: (n: number) => number
}) {
  const fit = snap ?? Math.round
  return (
    <input
      id={id}
      className={className}
      type="number"
      inputMode="numeric"
      min={0}
      max={max}
      step={step}
      aria-label={label}
      placeholder={placeholder}
      value={value == null ? '' : String(value)}
      onChange={(e) => {
        const raw = e.target.value
        if (raw === '') {
          onChange(null)
          return
        }
        const n = Number(raw)
        if (Number.isFinite(n)) onChange(Math.max(0, Math.min(max, fit(n))))
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          onEnter?.()
        }
      }}
      onFocus={(e) => e.currentTarget.select()}
    />
  )
}

/** − and + either side of a number: for a thumb that would rather not type. */
export function Stepper({
  value, onChange, step, max, label, lessLabel, moreLabel, unit, id,
}: {
  value: number | null
  onChange: (n: number | null) => void
  step: number
  max: number
  /** The field's own name. The buttons are named apart from it, so that
      asking for the field by its label finds the field and nothing else. */
  label: string
  lessLabel: string
  moreLabel: string
  unit?: string
  id?: string
}) {
  const n = value ?? 0
  return (
    <div className="stepper">
      <button
        type="button"
        aria-label={lessLabel}
        disabled={n <= 0}
        onClick={() => onChange(Math.max(0, n - step) || null)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9" /></svg>
      </button>
      <span className="val">
        <NumberField id={id} value={value} onChange={onChange} max={max} step={step} label={label} placeholder="0" />
        {unit && <span className="unit">{unit}</span>}
      </span>
      <button
        type="button"
        aria-label={moreLabel}
        disabled={n >= max}
        onClick={() => onChange(Math.min(max, n + step))}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9M8 3.5v9" /></svg>
      </button>
    </div>
  )
}
