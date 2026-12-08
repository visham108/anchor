import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { redirectTarget, supabase } from '../lib/supabase'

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
  signOut(): Promise<void>
}

const Ctx = createContext<SessionValue | null>(null)

export function useSession(): SessionValue {
  const s = useContext(Ctx)
  if (!s) throw new Error('useSession must be used inside <SessionProvider>')
  return s
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const available = supabase != null
  const [session, setSession] = useState<Session>(available ? { status: 'loading' } : { status: 'out' })

  useEffect(() => {
    const client = supabase
    if (!client) return
    let live = true

    const read = (user: { id: string; email?: string } | null | undefined) => {
      if (!live) return
      setSession(user ? { status: 'in', userId: user.id, email: user.email ?? 'Signed in' } : { status: 'out' })
    }

    // getSession also finishes the code exchange Google sends us back with.
    client.auth.getSession().then(
      ({ data }) => read(data.session?.user),
      // A broken or expired session is simply not being signed in.
      () => read(null),
    )

    const { data } = client.auth.onAuthStateChange((_event, next) => read(next?.user))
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

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut()
  }, [])

  const value = useMemo<SessionValue>(
    () => ({ session, available, signIn, signOut }),
    [session, available, signIn, signOut],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
