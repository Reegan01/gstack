/**
 * Applies api/migrations/*.sql to the Neon database in DATABASE_URL, once each, in order.
 *
 *   DATABASE_URL='postgres://…' npm run api:migrate
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { neonDb, statements } from './db'

const url = process.env.DATABASE_URL
if (!url) throw new Error('Set DATABASE_URL to the Neon connection string')
const db = neonDb(url)
await db.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())')
const done = new Set((await db.query<{ name: string }>('select name from schema_migrations')).map((r) => r.name))
const dir = join(import.meta.dirname, '..', 'migrations')
for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
  if (done.has(f)) continue
  const qs = statements(readFileSync(join(dir, f), 'utf8')).map((text) => ({ text, params: [] }))
  await db.batch([...qs, { text: 'insert into schema_migrations (name) values ($1)', params: [f] }])
  console.log('applied', f)
}
console.log('database is up to date')
