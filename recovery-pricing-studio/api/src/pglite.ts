/** Postgres in-process (WASM) for tests and `npm run api:dev` without a Neon database. */
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { statements, type Db, type Row } from './db'

const MIGRATIONS = join(import.meta.dirname, '..', 'migrations')

export async function pgliteDb(dataDir?: string): Promise<Db & { close: () => Promise<void> }> {
  const pg = new PGlite(dataDir)
  for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith('.sql')).sort())
    for (const s of statements(readFileSync(join(MIGRATIONS, f), 'utf8'))) await pg.exec(s)
  return {
    query: async <T extends Row>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows,
    batch: (queries) =>
      pg.transaction(async (tx) => {
        const out: Row[][] = []
        for (const x of queries) out.push((await tx.query<Row>(x.text, x.params)).rows)
        return out
      }),
    close: () => pg.close(),
  }
}
