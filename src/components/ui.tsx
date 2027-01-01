import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CalendarDays, ChevronDown, Info as InfoIcon } from 'lucide-react'
import { formatDay } from '../lib/date'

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
  label: ReactNode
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
  pressed, onChange, children, title, describedBy,
}: {
  pressed: boolean
  onChange: (next: boolean) => void
  children: ReactNode
  title?: string
  describedBy?: string
}) {
  return (
    <button
      type="button"
      className="toggle"
      aria-pressed={pressed}
      title={title}
      aria-describedby={describedBy}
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
  value, onChange, step, max, label, lessLabel, moreLabel, unit, id, placeholder = '0',
}: {
  value: number | null
  onChange: (n: number | null) => void
  step: number
  max: number
  /** Shown while the field is empty: 0, or a usual value on offer. */
  placeholder?: string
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
        onClick={() => onChange(Math.max(0, n - step))}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9" /></svg>
      </button>
      <span className="val">
        <NumberField id={id} value={value} onChange={onChange} max={max} step={step} label={label} placeholder={placeholder} />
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

/** The part of the day an hour falls in, for the sky behind a page's opening. */
export type Phase = 'dawn' | 'day' | 'dusk' | 'night'

export function phaseOf(hour: number): Phase {
  if (hour >= 4 && hour < 7) return 'dawn'
  if (hour >= 7 && hour < 17) return 'day'
  if (hour >= 17 && hour < 20) return 'dusk'
  return 'night'
}

/**
 * The sky at this hour, behind the opening of a page: pale lamp-light before
 * sunrise, open blue by day, rose at dusk and stars at night. It is the one
 * bold thing on a screen; everything under it stays quiet.
 */
export function SkyBand({
  children, label, className, hour,
}: {
  children: ReactNode
  label: string
  className?: string
  /** For a fixed sky in tests and pictures; the clock's hour otherwise. */
  hour?: number
}) {
  const phase = phaseOf(hour ?? new Date().getHours())
  return (
    <section className={`sky${className ? ` ${className}` : ''}`} data-phase={phase} aria-label={label}>
      <span className="skyGlow" aria-hidden="true" />
      {children}
    </section>
  )
}

/**
 * A small (i) beside a heading that opens what used to be a grey sentence
 * under it. The words are still in the page for a screen reader, which hears
 * the button's name and, once opened, the note itself.
 */
export function Info({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState<{ left: number; top: number; width: number } | null>(null)
  const id = useId()
  const wrap = useRef<HTMLSpanElement>(null)
  const btn = useRef<HTMLButtonElement>(null)

  const place = useCallback(() => {
    const b = btn.current?.getBoundingClientRect()
    if (!b) return
    const width = Math.min(320, window.innerWidth - 24)
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, b.left + b.width / 2 - width / 2))
    setAt({ left, top: b.bottom + 8, width })
  }, [])

  useLayoutEffect(() => {
    if (open) place()
  }, [open, place])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btn.current?.focus()
      }
    }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    window.addEventListener('scroll', place, { passive: true })
    window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('keydown', key)
      window.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
    }
  }, [open, place])

  return (
    <span className={`info${className ? ` ${className}` : ''}`} ref={wrap}>
      <button
        ref={btn}
        type="button"
        className="infoBtn"
        aria-label={`About ${label}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        <InfoIcon size={15} aria-hidden="true" />
      </button>
      <span
        id={id}
        role="note"
        className="infoPop"
        hidden={!open}
        style={at ? { left: at.left, top: at.top, width: at.width } : undefined}
      >
        {children}
      </span>
    </span>
  )
}

/**
 * What is worth having but not worth seeing every time — a table, a second
 * chart, the detail behind a figure — folded under one line that opens it.
 */
export function Reveal({
  summary, children, className, open, onPress,
}: {
  summary: ReactNode
  children: ReactNode
  className?: string
  open?: boolean
  /** Told at the press itself what it asks for; the browser's own toggle event comes later, too late if the page is left at once. */
  onPress?: (open: boolean) => void
}) {
  return (
    <details className={`reveal${className ? ` ${className}` : ''}`} open={open}>
      <summary onClick={onPress && ((e) => onPress(!(e.currentTarget.parentElement as HTMLDetailsElement).open))}>
        <span className="revealSum">{summary}</span>
        <ChevronDown className="revealChev" size={18} aria-hidden="true" />
      </summary>
      <div className="revealBody">{children}</div>
    </details>
  )
}

/**
 * A date as a pill that reads "8 Dec 2026". The browser's own date field lies
 * over it, unseen, so a tap opens the native picker, the keyboard still types
 * into it and a screen reader still finds it by its name.
 */
export function DateField({
  value, onChange, label, min, max, empty = 'Any date', className,
}: {
  value: string
  onChange: (v: string) => void
  label: string
  min?: string
  max?: string
  /** What the pill says while no date is chosen. */
  empty?: string
  className?: string
}) {
  return (
    <span className={`dateField${value ? '' : ' unset'}${className ? ` ${className}` : ''}`}>
      <CalendarDays size={16} aria-hidden="true" />
      <span className="dfText" aria-hidden="true">{value ? formatDay(value) : empty}</span>
      <input
        type="date"
        aria-label={label}
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker()
          } catch {
            /* A browser without showPicker opens its own way. */
          }
        }}
      />
    </span>
  )
}
