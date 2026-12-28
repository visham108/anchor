import { useId } from 'react'
import { withAllowed, type Allowed } from '../lib/connectedApps'
import { Toggle } from './ui'

const PARTS: Array<{ key: keyof Allowed; label: string; about: string }> = [
  { key: 'see_figures', label: 'See your figures', about: 'Your days, boxes, japa, sleep, scores and bloops.' },
  { key: 'can_log', label: 'Add to your record', about: 'Log time and rounds, mark days as entered and write new notes. It can’t delete anything, and it is told to leave past days alone unless you ask.' },
  { key: 'read_journal', label: 'Read your journal', about: 'Every note you have written, and what you wrote about a bloop.' },
]

/** The three things an AI app can be allowed, each its own switch. */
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
