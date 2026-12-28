import { useCallback, useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { listChanges, undoAppChange, type AppChange } from '../lib/connectedApps'
import { formatDay, isDayKey, toKey } from '../lib/date'
import { useToast } from '../state/toasts'

const THING = { day: 'a day', note: 'a note', boxes: 'your boxes', settings: 'your settings' } as const

function said(c: AppChange): string {
  const verb = c.deleted ? 'Deleted' : c.added && c.what === 'note' ? 'Wrote' : 'Changed'
  return `${verb} ${c.what === 'day' && isDayKey(c.key) ? formatDay(c.key) : THING[c.what]}`
}

function when(at: string): string {
  const d = new Date(at)
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return toKey(d) === toKey(new Date()) ? `today at ${time}` : `${formatDay(toKey(d), { year: undefined })} at ${time}`
}

/** What AI apps changed in the last 30 days, each of which can be undone here. */
export function AppChanges({ client }: { client: SupabaseClient }) {
  const toast = useToast()
  const [list, setList] = useState<AppChange[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  const read = useCallback(() => listChanges(client).then(setList, () => undefined), [client])
  useEffect(() => { void read() }, [read])

  if (!list.length) return null

  async function undo(c: AppChange) {
    setBusy(true)
    setProblem('')
    try {
      if (await undoAppChange(client, c.id)) {
        toast.show('Put back as it was')
        // An open Anchor looks for changes when it is returned to; this is one.
        window.dispatchEvent(new Event('anchor:look'))
      } else setProblem('That has been changed again since, so it was left alone. Undo the later change first.')
    } catch {
      setProblem('That did not go through. Try again.')
    } finally {
      await read()
      setBusy(false)
    }
  }

  return (
    <details className="keyMaker">
      <summary>What AI apps changed in the last 30 days</summary>
      <div>
        <ul className="changes" aria-label="Changes made by AI apps">
          {list.map((c) => (
            <li key={c.id} className="row between">
              <span className="appName">
                <b>{said(c)}</b>
                <span className="cap">{c.app}, {when(c.at)}</span>
              </span>
              <button type="button" className="ghost" disabled={busy} aria-label={`Undo: ${said(c)}, ${when(c.at)}`} onClick={() => void undo(c)}>Undo</button>
            </li>
          ))}
        </ul>
        {problem && <p className="warn" role="alert">{problem}</p>}
      </div>
    </details>
  )
}
