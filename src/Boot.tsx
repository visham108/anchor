import { useEffect, useMemo, useState } from 'react'
import { App } from './App'
import { Mark } from './components/ui'
import { Store } from './state/store'
import { Toasts } from './state/toasts'
import { Connect } from './pages/Connect'
import { connectRequest } from './lib/connect'
import { useSession } from './state/session'
import { supabase } from './lib/supabase'
import type { Backend } from './lib/backends/types'
import { LocalBackend } from './lib/backends/localBackend'
import { SupabaseBackend } from './lib/backends/supabaseBackend'

/**
 * Chooses where the record lives, and gets out of the way.
 *
 * Signed out, that is this device — the complete app, no account, no network.
 * Signed in, it is the account, with this device as its mirror. The store is
 * keyed on which, so switching between them starts clean rather than leaving
 * one person's day on another person's screen.
 */
export function Boot() {
  const { session } = useSession()
  /** An AI app waiting to be let in, or refused, before anything else. */
  const [asked, setAsked] = useState(() => (supabase ? connectRequest() : null))
  const userId = session.status === 'in' ? session.userId : null
  const email = session.status === 'in' ? session.email : ''

  // Keyed on who, not on the session object: a refreshed sign-in for the
  // same person must keep the same backend, and with it the edits in flight.
  const backend = useMemo<Backend>(() => {
    if (userId && supabase) return new SupabaseBackend(supabase, userId, email)
    return new LocalBackend()
  }, [userId, email])

  // Signing in or out builds a new backend; the old one may be holding a
  // listener, so it is told when it is no longer the one in use.
  useEffect(() => () => backend.dispose?.(), [backend])

  // Usually a moment. When it is not — a slow network renewing the sign-in —
  // the page says so instead of staying blank.
  if (session.status === 'loading') {
    return (
      <div className="app">
        <main className="main">
          <div className="waiting">
            <Mark size={44} />
            <p role="status">Opening…</p>
          </div>
        </main>
      </div>
    )
  }

  if (asked) return <Connect id={asked} onClose={() => setAsked(null)} />

  return (
    <Store key={userId ?? 'device'} backend={backend}>
      <Toasts>
        <App />
      </Toasts>
    </Store>
  )
}
