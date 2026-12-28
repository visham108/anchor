// The daily reminder. Deployed with verify_jwt off: the database calls it with
// a one-time ticket, and without a live ticket it does nothing.
import { createRemind } from './remind.ts'

declare const Deno: { serve(handler: (req: Request) => Promise<Response>): void }

// Both are public: see .env.production.
Deno.serve(createRemind({
  url: 'https://zowttsbqgvbgfhzydwjd.supabase.co',
  apikey: 'sb_publishable_7-oy341rBJuxgj3IxPFymA_DvOmj2pW',
}))
