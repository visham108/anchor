import { useEffect, useMemo } from 'react'
import { App } from './App'
import { Store } from './state/store'
import { Toasts } from './state/toasts'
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

  const backend = useMemo<Backend>(() => {
    if (session.status === 'in' && supabase) {
      return new SupabaseBackend(supabase, session.userId, session.email)
    }
    return new LocalBackend()
  }, [session])

  // Signing in or out builds a new backend; the old one may be holding a
  // listener, so it is told when it is no longer the one in use.
  useEffect(() => () => backend.dispose?.(), [backend])

  // A held breath, not a splash: the answer comes from storage and is quick.
  // Drawing the app first and swapping the data under it would be worse.
  if (session.status === 'loading') return null

  return (
    <Store key={session.status === 'in' ? session.userId : 'device'} backend={backend}>
      <Toasts>
        <App />
      </Toasts>
    </Store>
  )
}
