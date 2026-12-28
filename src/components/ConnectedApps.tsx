import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy } from 'lucide-react'
import {
  FIRST_ALLOWED, changeAllowed, connectorAddress, disconnect, listApps, makeKey, type Allowed, type ConnectedApp,
} from '../lib/connectedApps'
import { formatDay, toKey } from '../lib/date'
import { supabase } from '../lib/supabase'
import { useSession } from '../state/session'
import { useToast } from '../state/toasts'
import { AllowSwitches } from './AllowSwitches'
import { Block, Field } from './settingsParts'
import { AppChanges } from './AppChanges'

/** "Used today", "Last used 3 Dec 2026", or that it never was. */
function usedSaid(a: ConnectedApp): string {
  const used = a.last_used_at ? toKey(new Date(a.last_used_at)) : null
  const when = !used ? 'Not used yet' : used === toKey(new Date()) ? 'Used today' : `Last used ${formatDay(used)}`
  return a.expires_at ? `${when}. Stops working on ${formatDay(toKey(new Date(a.expires_at)))}` : when
}

function CopyLine({ value, label }: { value: string; label: string }) {
  const toast = useToast()
  const field = useRef<HTMLInputElement>(null)
  return (
    <div className="copyLine">
      <input ref={field} type="text" readOnly value={value} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(value).then(
            () => toast.show('Copied'),
            () => field.current?.focus(),
          )
        }}
      >
        <Copy size={15} aria-hidden="true" /> Copy
      </button>
    </div>
  )
}

/** Letting an AI app read and change the record, and seeing which can. */
export function ConnectedApps() {
  const { session, available } = useSession()
  const toast = useToast()
  const userId = session.status === 'in' ? session.userId : null
  /** Undefined while reading, null when this account has no such list. */
  const [apps, setApps] = useState<ConnectedApp[] | null | undefined>(undefined)
  const [problem, setProblem] = useState('')
  const [name, setName] = useState('')
  const [allowed, setAllowed] = useState<Allowed>(FIRST_ALLOWED)
  const [made, setMade] = useState('')
  const [busy, setBusy] = useState(false)

  const read = useCallback(async () => {
    if (!supabase || !userId) return
    try {
      setApps(await listApps(supabase))
      setProblem('')
    } catch {
      setApps((held) => held ?? [])
      setProblem('The list could not be read just now.')
    }
  }, [userId])
  useEffect(() => { void read() }, [read])

  const client = supabase
  if (!available || !client || apps === null) return null
  const note = 'Ask an AI about your days, or tell it what you did and have it logged. It works with any app that takes connectors, among them Claude, ChatGPT, Gemini, Perplexity and Grok.'
  if (!userId) {
    return (
      <Block title="AI apps" note={note}>
        <p className="cap">Sign in above first. An app can only reach a record kept in an account.</p>
      </Block>
    )
  }

  async function attempt(run: () => Promise<void>, said: string) {
    setBusy(true)
    setProblem('')
    try {
      await run()
      toast.show(said)
    } catch {
      setProblem('That did not go through. Try again.')
    } finally {
      setBusy(false)
      await read()
    }
  }

  return (
    <Block title="AI apps" note={note}>
      <Field label="Anchor’s address for AI apps" note="In the app, look for Connectors, or Connected apps in Gemini, and add a custom one with this address. It brings you here to sign in and choose what it may do. Some apps ask for a paid plan, and some only read.">
        <CopyLine value={connectorAddress()} label="Anchor’s address for AI apps" />
      </Field>

      {apps && apps.length > 0 && (
        <ul className="apps" aria-label="Connected apps">
          {apps.map((a) => (
            <li key={a.id}>
              <div className="row between">
                <span className="appName">
                  <b>{a.name}</b>
                  <span className="cap">{a.kind === 'key' ? 'Personal key. ' : ''}{usedSaid(a)}</span>
                </span>
                <button type="button" className="ghost" disabled={busy} aria-label={`Disconnect ${a.name}`} onClick={() => void attempt(() => disconnect(client, a), `${a.name} is disconnected`)}>
                  Disconnect
                </button>
              </div>
              <div role="group" aria-label={`What ${a.name} may do`}>
                <AllowSwitches
                  brief
                  value={a}
                  onChange={(next) => {
                    setApps((held) => held?.map((x) => (x.id === a.id ? { ...x, ...next } : x)))
                    void changeAllowed(client, a.id, next).catch(() => {
                      setProblem('That change was not saved.')
                      void read()
                    })
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {problem && <p className="warn" role="alert">{problem}</p>}
      <AppChanges client={client} />

      <details className="keyMaker">
        <summary>For an app that cannot sign in through a browser</summary>
        <div>
          <p className="cap">
            Make a personal key and give it to the app with the address above, as a bearer token. Apps that run
            open models on your own computer often ask for one. Anyone who has the key can do what it allows, so
            keep it like a password.
          </p>
          {made ? (
            <>
              <Field label="Your new key" note="This is the only time it is shown. If you lose it, disconnect it and make another.">
                <CopyLine value={made} label="Your new key" />
              </Field>
              <div className="row"><button type="button" onClick={() => setMade('')}>I have kept it</button></div>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const called = name.trim()
                if (!called) return
                void attempt(async () => {
                  setMade(await makeKey(client, called, allowed))
                  setName('')
                  setAllowed(FIRST_ALLOWED)
                }, 'Key made')
              }}
            >
              <Field label="What is it for?">
                <input type="text" value={name} maxLength={60} placeholder="The app’s name" aria-label="What the key is for" onChange={(e) => setName(e.target.value)} />
              </Field>
              <AllowSwitches value={allowed} onChange={setAllowed} />
              <div className="row">
                <button type="submit" disabled={busy || !name.trim() || (!allowed.see_figures && !allowed.read_journal)}>Make a key</button>
              </div>
            </form>
          )}
        </div>
      </details>
    </Block>
  )
}
