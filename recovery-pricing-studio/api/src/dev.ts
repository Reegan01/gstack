/**
 * Local API without Cloudflare or Neon: Postgres runs in-process (PGlite) and keeps its data in
 * ./.api-data. With DATABASE_URL set it uses that Neon database instead.
 *
 *   npm run api:dev        → http://localhost:8787, staff token "dev-token"
 */
import { pricingApi } from './app'
import { neonDb } from './db'
import { pgliteDb } from './pglite'

const port = Number(process.env.PORT ?? 8787)
const env = { STAFF_TOKEN: process.env.STAFF_TOKEN ?? 'dev-token', CORS_ORIGINS: process.env.CORS_ORIGINS ?? '*' }
const dataDir = process.env.API_DATA ?? './.api-data'
const db = process.env.DATABASE_URL ? neonDb(process.env.DATABASE_URL) : await pgliteDb(dataDir)
const app = pricingApi({ db: () => db })

Bun.serve({ port, fetch: (req) => app.fetch(req, env) })
console.log(`IATC pricing API on http://localhost:${port} · ${process.env.DATABASE_URL ? 'Neon' : `local PGlite in ${dataDir}`} · staff token: ${env.STAFF_TOKEN === 'dev-token' ? 'dev-token' : '(from STAFF_TOKEN)'}`)
