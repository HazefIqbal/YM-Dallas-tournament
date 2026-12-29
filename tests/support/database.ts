import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const root = new URL('../../supabase/', import.meta.url)

const dir = new URL('migrations/', root)
export const migrationFiles = () => readdirSync(dir).sort()
export const migrate = (db: PGlite, file: string) => db.exec(readFileSync(new URL(file, dir), 'utf8'))

/** Real Postgres (WASM) with the parts of Supabase that our migrations rely on. */
export async function createDatabase({ seed = false, migrations = Infinity } = {}): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    grant usage on schema public to anon, authenticated;
    -- Match Supabase's permissive defaults so tests prove that our migration locks things down.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, password text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create publication supabase_realtime;
  `)
  for (const file of migrationFiles().slice(0, migrations)) await migrate(db, file)
  if (seed) await db.exec(readFileSync(new URL('seed.sql', root), 'utf8'))
  return db
}

export async function addUser(db: PGlite, email: string, role: string | null, password = 'password'): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'insert into auth.users (email, password) values ($1, $2) returning id', [email, password])
  const id = rows[0]!.id
  if (role) await db.query('insert into public.profiles (id, email, role) values ($1, $2, $3)', [id, email, role])
  return id
}

export type Caller = { role: 'anon' | 'authenticated'; userId?: string }

/** Run SQL exactly as the API would for this caller. */
export async function asCaller<T>(db: PGlite, who: Caller, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who.userId ?? ''])
    await tx.exec(`set local role ${who.role}`)
    return (await tx.query<T>(sql, params)).rows
  })
}

/** Call a function with named arguments, as PostgREST does. */
export async function callRpc(db: PGlite, who: Caller, name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const { rows } = await db.query<{ arg: string; type: string }>(
    `select unnest(proargnames) arg, format_type(unnest(proargtypes::oid[]), null) type
       from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace`, [name])
  const types = new Map(rows.map((r) => [r.arg, r.type]))
  const names = Object.keys(args)
  for (const n of names) if (!types.has(n)) throw new Error(`${name} has no argument ${n}`)
  const list = names.map((n, i) => `${n} => $${i + 1}::${types.get(n)}`).join(', ')
  const values = names.map((n) => {
    const v = args[n]
    return types.get(n) === 'jsonb' && v != null ? JSON.stringify(v) : v
  })
  const out = await asCaller<{ r: unknown }>(db, who, `select public.${name}(${list}) r`, values)
  return out[0]?.r ?? null
}
