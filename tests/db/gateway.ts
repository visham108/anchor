import type { Db, Who } from './pg'

/**
 * Supabase's web side, in front of the test database: enough of its RPC
 * endpoint to carry a call to the real functions as whoever is asking.
 */
export const URL_ = 'https://project.example'

/** A sign-in token as the test gateway reads it. The real one checks a signature. */
export function tokenFor(who: NonNullable<Who>): string {
  return `h.${Buffer.from(JSON.stringify(who)).toString('base64url')}.s`
}

const STATUS: Record<string, number> = { '42501': 403, '23514': 400, '22P02': 400, '22008': 400 }

export function gateway(db: Db, calls: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const fn = url.split('/rest/v1/rpc/')[1]
    if (!fn) return new Response('{}', { status: 404 })
    calls.push(fn)
    const bearer = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '')
    const who: Who = bearer ? JSON.parse(Buffer.from(bearer.split('.')[1]!, 'base64url').toString()) : null
    const args = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    const names = Object.keys(args)
    try {
      const rows = await db.as<{ out: unknown }>(who, `select to_jsonb(${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')})) as out`, Object.values(args))
      return new Response(JSON.stringify(rows[0]?.out ?? null), { status: 200 })
    } catch (e) {
      const { code = '', message } = e as { code?: string; message: string }
      return new Response(JSON.stringify({ code, message }), { status: Number(/^PT(\d+)$/.exec(code)?.[1]) || STATUS[code] || 500 })
    }
  }) as typeof fetch
}
