// The address AI apps connect to. All of it is in src/connector, bundled into
// anchor.js by scripts/build-connector.ts; this only starts it.
//
// Deployed with verify_jwt off: a caller with no sign-in has to be told where
// to get one, and personal keys are not JWTs. Every request is checked in the
// database instead (supabase/migrations/20261228060000_connected_apps.sql).
import { createHandler } from './anchor.js'

declare const Deno: { serve(handler: (req: Request) => Promise<Response>): void }

Deno.serve(createHandler())
