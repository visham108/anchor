import type { ReactNode } from 'react'

/** The mark: a gold-framed anchor on warm stone, vermilion at the fluke. */
export function Mark({ size = 34 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" focusable="false">
      <rect x="1.5" y="1.5" width="45" height="45" rx="13" fill="var(--sky3)" stroke="var(--brass)" strokeWidth="1.5" />
      <g fill="none" stroke="var(--ink)" strokeWidth="2.6" strokeLinecap="round">
        <path d="M24 15v21" />
        <path d="M16 19h16" />
        <path d="M12 29a12 12 0 0 0 24 0" stroke="var(--s)" />
      </g>
      <circle cx="24" cy="11.5" r="3.4" fill="none" stroke="var(--brass)" strokeWidth="2.6" />
    </svg>
  )
}

export interface Choice<T extends string> {
  value: T
  label: string
}

/** A segmented control. One row, one choice, always labelled. */
export function Seg<T extends string>({
  label, value, options, onChange, className = 'pane',
}: {
  label: string
  value: T
  options: ReadonlyArray<Choice<T>>
  onChange: (v: T) => void
  className?: string
}) {
  return (
    <div className={`seg ${className}`} role="group" aria-label={label}>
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

export function Band({ children, sky = false, as: Tag = 'section' }: {
  children: ReactNode
  sky?: boolean
  as?: 'section' | 'header'
}) {
  return (
    <Tag className={sky ? 'band sky' : 'band'}>
      <div className="wrap">{children}</div>
    </Tag>
  )
}

/**
 * A number field that keeps what you typed while you type it, and reports
 * every valid value as it changes so the ring moves with you.
 */
export function NumberField({
  value, onChange, max, step = 5, label, id, onEnter,
}: {
  value: number
  onChange: (n: number) => void
  max: number
  step?: number
  label: string
  id?: string
  onEnter?: () => void
}) {
  return (
    <input
      id={id}
      type="number"
      inputMode="numeric"
      min={0}
      max={max}
      step={step}
      aria-label={label}
      value={String(value)}
      onChange={(e) => {
        const raw = e.target.value
        if (raw === '') {
          onChange(0)
          return
        }
        const n = Number(raw)
        if (Number.isFinite(n)) onChange(Math.max(0, Math.min(max, Math.round(n))))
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
