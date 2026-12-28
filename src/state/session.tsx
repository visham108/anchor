import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { redirectTarget, supabase } from '../lib/supabase'
import { goQuiet } from '../lib/reminders'

/**
 * Who is signed in, if anyone.
 *
 * Anchor does not put a login in front of the app. Opening it writes to this
 * device and works with no account and no network, which is the whole app,
 * not a trial of it. Signing in is an offer in Settings, for carrying the
 * record between devices.
 */

export type Session =
  | { status: 'loading' }
  | { status: 'out' }
  | { status: 'in'; userId: string; email: string }

interface SessionValue {
  session: Session
  /** False when this build carries no Supabase project: then there is nothing to offer. */
  available: boolean
  signIn(): Promise<string | null>
  /** Signs this device out. Returns a message only when that did not happen. */
  signOut(): Promise<string | null>
}

const Ctx = createContext<SessionValue | null>(null)

export function useSession(): SessionValue {
  const s = useContext(Ctx)
  if (!s) throw new Error('useSession must be used inside <SessionProvider>')
  return s
}

/**
 * The account this device was last signed in to. Kept so that opening Anchor
 * with no signal, after the sign-in has lapsed, still opens that account's
 * copy on this device — which can be read and written offline, and syncs
 * once the sign-in is renewed — rather than the device-only record.
 */
const LAST = 'anchor-last-account'

type Known = { userId: string; email: string }

function remembered(): Known | null {
  try {
    const raw = localStorage.getItem(LAST)
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<Known>
    return typeof v.userId === 'string' && typeof v.email === 'string' ? { userId: v.userId, email: v.email } : null
  } catch {
    return null
  }
}

function remember(k: Known | null): void {
  try {
    if (k) localStorage.setItem(LAST, JSON.stringify(k))
    else localStorage.removeItem(LAST)
  } catch {
    // Storage refused (private mode, full): the offline start is a nicety.
  }
}

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false

export function SessionProvider({ children }: { children: ReactNode }) {
  const available = supabase != null
  const [session, setSession] = useState<Session>(() => {
    if (!available) return { status: 'out' }
    // Offline, the sign-in cannot be checked for some time; the account last
    // used here is the honest guess, and it is drawn at once.
    const last = remembered()
    return last && offline() ? { status: 'in', ...last } : { status: 'loading' }
  })
  /** Who the screen shows now, so a token refresh for them changes nothing. */
  const shown = useRef<Session>(session)

  useEffect(() => {
    const client = supabase
    if (!client) return
    let live = true

    const show = (next: Session) => {
      const was = shown.current
      const same =
        was.status === next.status &&
        (next.status !== 'in' || (was.status === 'in' && was.userId === next.userId && was.email === next.email))
      // Every refresh, and every return to the tab, reports the same person
      // again. A new object each time rebuilt the backend and reloaded the
      // whole record, which could overwrite an edit still on its way.
      if (same) return
      shown.current = next
      setSession(next)
    }

    const read = (user: { id: string; email?: string } | null | undefined, signedOut = false) => {
      if (!live) return
      if (user) {
        const k = { userId: user.id, email: user.email ?? 'Signed in' }
        remember(k)
        show({ status: 'in', ...k })
        return
      }
      // No session, and no signal to renew one with: stay on the account's
      // own copy. Signing out on purpose is the one way off it.
      const last = remembered()
      if (!signedOut && last && offline()) {
        show({ status: 'in', ...last })
        return
      }
      if (signedOut) remember(null)
      show({ status: 'out' })
    }

    // getSession also finishes the code exchange Google sends us back with.
    client.auth.getSession().then(
      ({ data }) => read(data.session?.user),
      // A broken or expired session is simply not being signed in.
      () => read(null),
    )

    const { data } = client.auth.onAuthStateChange((event, next) => read(next?.user, event === 'SIGNED_OUT'))
    return () => {
      live = false
      data.subscription.unsubscribe()
    }
  }, [])

  /** Returns a message when sign-in could not even be started. */
  const signIn = useCallback(async (): Promise<string | null> => {
    const client = supabase
    if (!client) return 'This build of Anchor has no account to sign in to.'
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: redirectTarget() },
    })
    return error ? error.message : null
  }, [])

  /**
   * This device only. The session here is cleared before any request goes
   * out, so it works offline; other devices stay signed in.
   */
  const signOut = useCallback(async (): Promise<string | null> => {
    const client = supabase
    if (!client) return null
    remember(null)
    await goQuiet()
    const { error } = await client.auth.signOut({ scope: 'local' })
    // A failed request to revoke the token on the server still leaves this
    // device signed out, which is what was asked; only other failures count.
    if (error && error.name !== 'AuthRetryableFetchError') return error.message
    shown.current = { status: 'out' }
    setSession({ status: 'out' })
    return null
  }, [])

  const value = useMemo<SessionValue>(
    () => ({ session, available, signIn, signOut }),
    [session, available, signIn, signOut],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
