/**
 * Local API without Cloudflare or Neon.
 *
 *   npm run api:dev                       SQLite file ./.api-data/iatc.sqlite (default)
 *   API_DB=pglite npm run api:dev         Postgres in-process (PGlite) in ./.api-data/pglite, same SQL as Neon
 *   DATABASE_URL='postgres://…' npm run api:dev    a real Neon database
 *
 * http://localhost:8787 (PORT), staff token "dev-token" (STAFF_TOKEN), data folder API_DATA.
 */
import { join } from 'node:path'
import { pricingApi } from './app'
import { neonDb } from './db'
import { pgliteDb } from './pglite'
import { pgStore } from './repo'
import { sqliteStore } from './sqlite'
import type { Store } from './store'

const port = Number(process.env.PORT ?? 8787)
const env = { STAFF_TOKEN: process.env.STAFF_TOKEN ?? 'dev-token', CORS_ORIGINS: process.env.CORS_ORIGINS ?? '*' }
const dataDir = process.env.API_DATA ?? './.api-data'
const kind = process.env.DATABASE_URL ? 'neon' : (process.env.API_DB ?? 'sqlite')

let store: Store
let where: string
if (kind === 'neon') {
  store = pgStore(neonDb(process.env.DATABASE_URL!))
  where = 'Neon (DATABASE_URL)'
} else if (kind === 'pglite') {
  const dir = join(dataDir, 'pglite')
  store = pgStore(await pgliteDb(dir))
  where = `PGlite in ${dir}`
} else if (kind === 'sqlite') {
  const file = join(dataDir, 'iatc.sqlite')
  store = sqliteStore(file)
  where = `SQLite ${file}`
} else throw new Error(`API_DB must be sqlite or pglite, not "${kind}"`)

const app = pricingApi({ store: () => store })
Bun.serve({ port, fetch: (req) => app.fetch(req, env) })
console.log(`IATC pricing API on http://localhost:${port} · ${where} · staff token: ${env.STAFF_TOKEN === 'dev-token' ? 'dev-token' : '(from STAFF_TOKEN)'}`)
