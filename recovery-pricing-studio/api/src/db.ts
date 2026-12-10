import { neon } from '@neondatabase/serverless'

export type Row = Record<string, unknown>
export interface Query {
  text: string
  params: unknown[]
}

/** The little the API needs from Postgres. Neon in production, PGlite in tests and local dev. */
export interface Db {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>
  /** Runs the statements in one transaction (one round trip on Neon) and returns each one's rows. */
  batch(queries: Query[]): Promise<Row[][]>
}

export const q = (text: string, ...params: unknown[]): Query => ({ text, params })

const pool = new Map<string, Db>()

/** Neon's HTTP driver: no connection to keep open, which suits Workers. */
export function neonDb(url: string): Db {
  let db = pool.get(url)
  if (!db) {
    const sql = neon(url)
    db = {
      query: async <T extends Row>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as T[],
      batch: async (queries) => (queries.length ? ((await sql.transaction(queries.map((x) => sql.query(x.text, x.params)))) as Row[][]) : []),
    }
    pool.set(url, db)
  }
  return db
}

/** Splits a migration file into statements (each ends with a semicolon at the end of a line). */
export const statements = (sqlText: string) =>
  sqlText
    .split(/;\s*$/m)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean)
