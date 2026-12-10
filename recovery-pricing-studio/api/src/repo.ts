/**
 * The Postgres store. Plain SQL over the Db interface, so it runs the same on Neon (production) and
 * PGlite (tests, local dev). sqlite.ts is the same contract on a SQLite file.
 */
import type { Kind, StoredEntity } from '../../src/domain/entities'
import type { RateReply, RateRequest, RequestStatus } from '../../src/domain/rate-request'
import type { DealPacket, Party } from '../../src/domain/types'
import { q, type Db, type Row } from './db'
import {
  RACE, checkDealMove, checkStatusMove, replyRefused, stampReply,
  type Delete, type ReplyResult, type RequestSummary, type SaveResult, type StatusResult, type Store, type StoredDeal, type Upsert,
} from './store'

/** The store for a Postgres database. */
export const pgStore = (db: Db): Store => ({
  ping: async () => void (await db.query('select 1')),
  loadEntities: (since) => loadEntities(db, since),
  applyChanges: (ups, dels, by) => applyChanges(db, ups, dels, by),
  importEntities: (rows, replace, by) => importEntities(db, rows, replace, by),
  getDeal: (id) => getDeal(db, id),
  dealHistory: (id) => dealHistory(db, id),
  saveDeal: (by, p) => saveDeal(db, by, p),
  createRequest: (req, by) => createRequest(db, req, by),
  listRequests: (card) => listRequests(db, card),
  getRequest: (id) => getRequest(db, id),
  setRequestStatus: (id, status) => setRequestStatus(db, id, status),
  saveReply: (id, reply, submit) => saveReply(db, id, reply, submit),
})

const iso = (v: unknown) => (v == null ? null : new Date(v as string | Date).toISOString())

/* ---------- Studio entities ---------- */

const toEntity = (r: Row): StoredEntity => ({
  kind: r.kind as Kind,
  id: r.id as string,
  data: r.data,
  version: Number(r.version),
  deleted: !!r.deleted,
  updatedAt: iso(r.updated_at)!,
})
const COLS = 'kind, id, data, version, deleted, updated_at'

/** Every live entity, or (with since) everything changed after that time, deletes included. */
export async function loadEntities(db: Db, since?: string) {
  const [[now], rows] = await db.batch([
    q('select now() as now'),
    since
      ? q(`select ${COLS} from studio_entities where updated_at > $1::timestamptz order by updated_at`, since)
      : q(`select ${COLS} from studio_entities where not deleted`),
  ])
  return { now: iso(now.now)!, rows: rows.map(toEntity) }
}

/** Versioned writes in one transaction; the ones that don't apply come back as conflicts (see Store). */
export async function applyChanges(db: Db, ups: Upsert[], dels: Delete[], by: string) {
  const res = await db.batch([
    ...ups.map((u) =>
      q(
        `insert into studio_entities (kind, id, data, version, updated_by) values ($1, $2, $3::jsonb, 1, $5)
         on conflict (kind, id) do update set data = excluded.data, version = studio_entities.version + 1,
           deleted = false, updated_at = now(), updated_by = excluded.updated_by
         where studio_entities.version = $4::int
         returning kind, id, version`,
        u.kind, u.id, JSON.stringify(u.data), u.version, by,
      ),
    ),
    ...dels.map((d) =>
      q(
        `update studio_entities set deleted = true, version = version + 1, updated_at = now(), updated_by = $4
         where kind = $1 and id = $2 and version = $3::int and not deleted returning kind, id, version`,
        d.kind, d.id, d.version, by,
      ),
    ),
  ])
  const applied: { kind: Kind; id: string; version: number; deleted: boolean }[] = []
  const missed: { kind: Kind; id: string; deleted: boolean }[] = []
  ;[...ups, ...dels].forEach((x, i) => {
    const row = res[i][0]
    const deleted = i >= ups.length
    if (row) applied.push({ kind: x.kind, id: x.id, version: Number(row.version), deleted })
    else missed.push({ kind: x.kind, id: x.id, deleted })
  })
  const conflicts: StoredEntity[] = []
  if (missed.length) {
    const cur = await db.query(
      `select ${COLS} from studio_entities e join jsonb_to_recordset($1::jsonb) as k(kind text, id text) using (kind, id)`,
      [JSON.stringify(missed.map(({ kind, id }) => ({ kind, id })))],
    )
    const byKey = new Map(cur.map((r) => [`${r.kind}/${r.id}`, toEntity(r)]))
    for (const m of missed) {
      const c = byKey.get(`${m.kind}/${m.id}`)
      // Deleting something that was never stored, or is already deleted: nothing to undo.
      if (m.deleted && (!c || c.deleted)) applied.push({ kind: m.kind, id: m.id, version: c?.version ?? 0, deleted: true })
      else if (c) conflicts.push(c)
    }
  }
  return { applied, conflicts }
}

/** Loads a whole dataset (first start, or a backup). Refused when data exists unless replace. */
export async function importEntities(db: Db, rows: { kind: Kind; id: string; data: unknown }[], replace: boolean, by: string) {
  if (!replace) {
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from studio_entities where not deleted')
    if (n > 0) return null
  }
  const [, inserted] = await db.batch([
    q(replace ? 'delete from studio_entities' : 'delete from studio_entities where deleted'),
    q(
      `insert into studio_entities (kind, id, data, updated_by)
       select x->>'kind', x->>'id', x->'data', $2 from jsonb_array_elements($1::jsonb) as x
       returning ${COLS}`,
      JSON.stringify(rows),
      by,
    ),
  ])
  return inserted.map(toEntity)
}

/* ---------- Negotiations ---------- */

export async function getDeal(db: Db, id: string): Promise<DealPacket | null> {
  const [r] = await db.query('select packet from shared_deals where id = $1', [id])
  return r ? (r.packet as DealPacket) : null
}

export async function dealHistory(db: Db, id: string) {
  const rows = await db.query('select n, by_party, round, status, created_at from shared_deal_history where deal_id = $1 order by n', [id])
  return rows.map((r) => ({ n: Number(r.n), by: r.by_party as Party, round: Number(r.round), status: r.status as string, at: iso(r.created_at)! }))
}

/** Stores a side's move, after checkDealMove; every version is kept in shared_deal_history. */
export async function saveDeal(db: Db, by: Party, p: DealPacket): Promise<SaveResult> {
  const [row] = await db.query('select round, turn, status, version, packet from shared_deals where id = $1', [p.id])
  const prev: StoredDeal | null = row
    ? { round: Number(row.round), turn: row.turn as Party, status: row.status as string, version: Number(row.version), packet: row.packet as DealPacket }
    : null
  const check = checkDealMove(prev, by, p)
  if (check.do === 'nothing') return check.result
  const json = JSON.stringify(p)
  if (check.do === 'create') {
    const [r] = await db.query(
      `with i as (insert into shared_deals (id, packet, round, turn, status) values ($1, $2::jsonb, $3, $4, $5) on conflict (id) do nothing returning id)
       insert into shared_deal_history (deal_id, by_party, round, status, packet) select id, $6, $3, $5, $2::jsonb from i returning deal_id`,
      [p.id, json, p.round, p.turn, p.status, by],
    )
    return r ? { ok: true, round: p.round } : { ok: false, status: 409, error: 'Saved by someone else at the same moment; reload' }
  }
  const [r] = await db.query(
    `with u as (update shared_deals set packet = $2::jsonb, round = $3, turn = $4, status = $5, version = version + 1, updated_at = now()
                where id = $1 and version = $7 returning id)
     insert into shared_deal_history (deal_id, by_party, round, status, packet) select id, $6, $3, $5, $2::jsonb from u returning deal_id`,
    [p.id, json, p.round, p.turn, p.status, by, prev!.version],
  )
  return r ? { ok: true, round: p.round } : RACE
}

/* ---------- Rate requests ---------- */

const toSummary = (r: Row): RequestSummary => ({
  id: r.id as string,
  card: r.card_id as string,
  provider: r.provider_name as string,
  title: r.title as string,
  status: r.status as RequestStatus,
  rows: Number(r.rows),
  answers: Number(r.answers ?? 0),
  created: iso(r.created_at)!,
  updated: iso(r.updated_at)!,
  submitted: iso(r.submitted_at),
})
const SUMMARY = `id, card_id, provider_name, title, status, created_at, updated_at, submitted_at,
  jsonb_array_length(request->'rows') as rows,
  coalesce(jsonb_array_length(reply->'answers'), 0) + coalesce(jsonb_array_length(reply->'groups'), 0) as answers`

export async function createRequest(db: Db, req: RateRequest, by: string) {
  const [r] = await db.query(
    `insert into rate_requests (id, card_id, provider_name, title, status, request, created_by)
     values ($1, $2, $3, $4, 'open', $5::jsonb, $6) on conflict (id) do nothing returning ${SUMMARY}`,
    [req.id, req.card, req.provider.name, req.title, JSON.stringify(req), by],
  )
  return r ? toSummary(r) : null
}

export async function listRequests(db: Db, card?: string) {
  const rows = card
    ? await db.query(`select ${SUMMARY} from rate_requests where card_id = $1 order by created_at desc limit 200`, [card])
    : await db.query(`select ${SUMMARY} from rate_requests order by created_at desc limit 200`)
  return rows.map(toSummary)
}

export async function getRequest(db: Db, id: string) {
  const [r] = await db.query(`select ${SUMMARY}, request, reply from rate_requests where id = $1`, [id])
  return r ? { ...toSummary(r), request: r.request as RateRequest, reply: (r.reply as RateReply | null) ?? null } : null
}

export async function setRequestStatus(db: Db, id: string, status: RequestStatus): Promise<StatusResult> {
  const cur = await getRequest(db, id)
  const check = checkStatusMove(cur, status)
  if (check) return check
  const [r] = await db.query(`update rate_requests set status = $2, updated_at = now() where id = $1 and status = $3 returning ${SUMMARY}`, [id, status, cur!.status])
  return r ? { ok: true, summary: toSummary(r) } : { ok: false, status: 409, error: 'Changed meanwhile; reload' }
}

/** The provider's save: allowed until IATC accepts or cancels the sheet. */
export async function saveReply(db: Db, id: string, reply: RateReply, submit: boolean): Promise<ReplyResult> {
  const stored = stampReply(reply, submit)
  const [r] = await db.query(
    `update rate_requests set reply = $2::jsonb, updated_at = now(),
       status = case when $3 then 'submitted' else status end,
       submitted_at = case when $3 then now() else submitted_at end
     where id = $1 and status in ('open', 'submitted') returning status`,
    [id, JSON.stringify(stored), submit],
  )
  if (r) return { ok: true, status: r.status as RequestStatus, reply: stored }
  const [exists] = await db.query('select status from rate_requests where id = $1', [id])
  return replyRefused(exists?.status as RequestStatus | undefined)
}
