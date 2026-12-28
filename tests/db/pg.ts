import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

/**
 * A real Postgres, in memory, with every migration applied in order: the
 * rules that keep one person's record from another are tested as the database
 * runs them, not as a mock imagines them.
 *
 * What Supabase provides around the migrations (roles, sign-in claims, file
 * storage, the scheduler) is stood in for by the few lines below.
 */
const AROUND = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;

  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  grant execute on all functions in schema auth to anon, authenticated;

  create schema storage;
  grant usage on schema storage to authenticated;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant all on storage.objects to authenticated;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;

  create schema net;
  create table net.sent (url text, body jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql as
    $$ insert into net.sent values (url, body); select 1::bigint $$;
  create schema cron;
  create table cron.job (name text, schedule text, command text);
  create function cron.schedule(name text, schedule text, command text) returns bigint language sql as
    $$ insert into cron.job values (name, schedule, command); select 1::bigint $$;
`

export const ANN = '11111111-1111-4111-8111-111111111111'
export const BOB = '22222222-2222-4222-8222-222222222222'

/** Who a statement runs as: signed out, a person, or an app a person connected. */
export type Who = null | { sub: string; client_id?: string }

export interface Db {
  pg: PGlite
  as<T = Record<string, unknown>>(who: Who, sql: string, params?: unknown[]): Promise<T[]>
  root<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>
}

export async function openDb(): Promise<Db> {
  const pg = new PGlite()
  await pg.exec(AROUND)
  const dir = join(import.meta.dirname, '../../supabase/migrations')
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, f), 'utf8').replace(/^create extension if not exists pg_(net|cron);$/gm, '')
    try {
      await pg.exec(sql)
    } catch (e) {
      throw new Error(`${f}: ${(e as Error).message}`)
    }
  }
  await pg.query('insert into auth.users (id) values ($1), ($2)', [ANN, BOB])
  return {
    pg,
    root: async (sql, params) => (await pg.query(sql, params)).rows as never,
    as: async (who, sql, params) =>
      pg.transaction(async (tx) => {
        await tx.query("select set_config('request.jwt.claims', $1, true)", [who ? JSON.stringify({ role: 'authenticated', ...who }) : ''])
        await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`)
        return (await tx.query(sql, params)).rows as never
      }) as never,
  }
}
