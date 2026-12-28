import { useId } from 'react'
import { withAllowed, type Allowed } from '../lib/connectedApps'
import { Toggle } from './ui'

const PARTS: Array<{ key: keyof Allowed; label: string; about: string }> = [
  { key: 'see_figures', label: 'See your figures', about: 'Your days, boxes, japa, sleep, scores and bloops.' },
  { key: 'can_log', label: 'Change your days and notes', about: 'Log time and rounds, correct a day, mark it as entered and write notes. With your journal open to it, also change or delete a note. It is told to leave past days alone unless you ask.' },
  { key: 'can_set', label: 'Change boxes and settings', about: 'Rename, switch or reorder boxes, set their minimums, and change targets, work days, the theme and the reminder.' },
  { key: 'read_journal', label: 'Read your journal', about: 'Every note you have written, and what you wrote about a bloop.' },
]

/** The four things an AI app can be allowed, each its own switch. */
export function AllowSwitches({ value, onChange, brief = false }: {
  value: Allowed
  onChange: (next: Allowed) => void
  /** Without the explanations, where they have been read already. */
  brief?: boolean
}) {
  const id = useId()
  return (
    <ul className={brief ? 'allow brief' : 'allow'}>
      {PARTS.map((p) => (
        <li key={p.key}>
          <Toggle pressed={value[p.key]} onChange={(on) => onChange(withAllowed(value, p.key, on))} describedBy={brief ? undefined : `${id}-${p.key}`}>
            {p.label}
          </Toggle>
          {!brief && <span className="cap" id={`${id}-${p.key}`}>{p.about}</span>}
        </li>
      ))}
    </ul>
  )
}
