import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { addDays, formatDayLong } from '../lib/date'
import { parseDate } from '../lib/parseDate'
import { useStore } from '../state/store'
import type { ThemeChoice } from '../lib/types'

interface Command {
  id: string
  label: string
  hint: string
  run: () => void
}


/** The names Settings uses, so one setting is not called two things. */
const THEME_NAMES: Record<ThemeChoice, string> = { system: 'Match the device', light: 'Light', dark: 'Dark' }

export function Palette() {
  const navigate = useNavigate()
  const { config, setConfig, today } = useStore()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const box = useRef<HTMLInputElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)

  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
    setCursor(0)
    returnTo.current?.focus()
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        returnTo.current = document.activeElement as HTMLElement | null
        setOpen((v) => !v)
        setQuery('')
        setCursor(0)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (open) box.current?.focus()
  }, [open])

  const commands = useMemo<Command[]>(() => {
    const go = (to: string) => () => {
      navigate(to)
      close()
    }
    const theme = (choice: ThemeChoice): Command => ({
      id: `theme-${choice}`,
      label: `Theme: ${THEME_NAMES[choice]}`,
      hint: config.theme === choice ? 'in use' : 'Settings',
      run: () => {
        setConfig((c) => ({ ...c, theme: choice }))
        close()
      },
    })

    const list: Command[] = [
      { id: 'home', label: 'Home', hint: 'Today at a glance', run: go('/') },
      { id: 'today', label: 'Today', hint: formatDayLong(today), run: go('/today') },
      { id: 'journal', label: 'Journal', hint: 'Everything written', run: go('/journal') },
      { id: 'insights', label: 'Insights', hint: 'Boxes, sādhana, journal', run: go('/insights') },
      { id: 'settings', label: 'Settings', hint: 'Boxes, calendar, data', run: go('/settings') },
      {
        id: 'new-note',
        label: 'New note',
        hint: 'Journal',
        run: () => {
          navigate('/journal')
          close()
          setTimeout(() => document.getElementById('journal-new')?.focus(), 60)
        },
      },
      { id: 'yesterday', label: 'Yesterday', hint: formatDayLong(addDays(today, -1)), run: go(`/day/${addDays(today, -1)}`) },
      theme('light'),
      theme('dark'),
      theme('system'),
    ]

    const date = parseDate(query, today)
    if (date && date !== today) {
      list.unshift({
        id: `date-${date}`,
        label: `Go to ${formatDayLong(date)}`,
        hint: date,
        run: go(`/day/${date}`),
      })
    }
    return list
  }, [navigate, close, today, query, config.theme, setConfig])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return commands
    return commands.filter((c) => c.id.startsWith('date-') || c.label.toLowerCase().includes(q))
  }, [commands, query])

  useEffect(() => {
    setCursor((c) => Math.min(c, Math.max(0, shown.length - 1)))
  }, [shown.length])

  // Keep the chosen option in sight as the arrows move through a long list.
  const active = open && shown[cursor] ? `cmd-${shown[cursor].id}` : null
  useEffect(() => {
    if (active) document.getElementById(active)?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  if (!open) return null

  return (
    <div
      className="palette"
      role="dialog"
      aria-modal="true"
      aria-label="Commands"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
      onKeyDown={(e) => {
        // Escape closes from anywhere in the dialog, not only the search field.
        if (e.key === 'Escape') {
          e.stopPropagation()
          close()
        }
      }}
    >
      <div className="box">
        <input
          ref={box}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={shown[cursor] ? `cmd-${shown[cursor].id}` : undefined}
          aria-label="Type a command, or a date"
          placeholder="Go somewhere, or type a date — 4 dec, yesterday, -7"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setCursor(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setCursor((c) => (shown.length ? (c + 1) % shown.length : 0))
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setCursor((c) => (shown.length ? (c - 1 + shown.length) % shown.length : 0))
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              shown[cursor]?.run()
            }
          }}
        />
        <ul id="palette-list" role="listbox" aria-label="Commands">
          {/* Options are chosen with the arrows and Enter from the field, or by pointer. */}
          {shown.map((c, i) => (
            <li
              key={c.id}
              role="option"
              id={`cmd-${c.id}`}
              aria-selected={i === cursor}
              onPointerEnter={() => setCursor(i)}
              onClick={c.run}
            >
              {c.label}
              <span>{c.hint}</span>
            </li>
          ))}
        </ul>
        {shown.length === 0 && <p className="empty" role="status" style={{ padding: '14px 20px' }}>Nothing matches that.</p>}
      </div>
    </div>
  )
}
