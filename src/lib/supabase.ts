import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * The Supabase client, or nothing.
 *
 * Both values below are meant to be in the bundle. The publishable key is
 * exactly that — publishable; every row it can reach is decided by row-level
 * security on the server, which is why the policies in
 * `supabase/migrations/*_rls.sql` are the thing to read if you want to know
 * what someone holding this key can see. The answer is: their own rows, and
 * while signed out, nothing.
 *
 * When the values are absent — a fork, a local build, a test — `supabase` is
 * null and Anchor runs on this device only, which is a complete app rather
 * than a degraded one.
 */
const url = import.meta.env.VITE_SUPABASE_URL ?? ''
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''

export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: {
          // The session survives a reload, and the `?code=` Supabase sends
          // back after Google is picked up and exchanged by the client.
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: 'pkce',
        },
      })
    : null

/** Where sign-in should return to: this page, whatever path it is served at. */
export function redirectTarget(): string {
  const { origin, pathname } = window.location
  return `${origin}${pathname}`
}
