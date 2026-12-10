/**
 * The store on a SQLite file, for running the API locally under Bun (`npm run api:dev`).
 * Same contract and rules as the Postgres store (store.ts); the API tests run against both.
 *
 * Not for Workers: bun:sqlite exists only in Bun. Production stays on Neon (repo.ts).
 * JSON is stored as text and times as ISO-8601 UTC strings, which sort and compare as text.
 * bun:sqlite is synchronous and every write runs in one transaction, so a version check and the
 * write that follows it can't interleave with another request.
 */
import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Kind, StoredEntity } from '../../src/domain/entities'
import type { RateReply, RateRequest, RequestStatus } from '../../src/domain/rate-request'
import type { DealPacket, Party } from '../../src/domain/types'
import {
  RACE, answerCount, checkDealMove, checkStatusMove, replyRefused, stampReply,
  type Applied, type RequestFull, type RequestSummary, type Store, type StoredDeal,
} from './store'

const SCHEMA = `
pragma journal_mode = wal;
pragma foreign_keys = on;
create table if not exists studio_entities (
  kind text not null,
  id text not null,
  data text not null,
  version integer not null default 1,
  deleted integer not null default 0,
  updated_at text not null,
  updated_by text,
  primary key (kind, id)
);
create index if not exists studio_entities_updated_at on studio_entities (updated_at);
create table if not exists shared_deals (
  id text primary key,
  packet text not null,
  round integer not null,
  turn text not null,
  status text not null,
  version integer not null default 1,
  created_at text not null,
  updated_at text not null
);
create table if not exists shared_deal_history (
  n integer primary key autoincrement,
  deal_id text not null references shared_deals (id) on delete cascade,
  by_party text not null,
  round integer not null,
  status text not null,
  packet text not null,
  created_at text not null
);
create index if not exists shared_deal_history_deal on shared_deal_history (deal_id, n);
create table if not exists rate_requests (
  id text primary key,
  card_id text not null,
  provider_name text not null,
  title text not null,
  status text not null check (status in ('open', 'submitted', 'accepted', 'cancelled')),
  request text not null,
  reply text,
  created_by text,
  created_at text not null,
  updated_at text not null,
  submitted_at text
);
create index if not exists rate_requests_card on rate_requests (card_id, created_at desc);
`

type Bind = string | number | null
interface EntityRow { kind: string; id: string; data: string; version: number; deleted: number; updated_at: string }
interface DealRow { round: number; turn: string; status: string; version: number; packet: string }
interface RequestRow {
  id: string; card_id: string; provider_name: string; title: string; status: string
  request: string; reply: string | null; created_at: string; updated_at: string; submitted_at: string | null
}

const toEntity = (r: EntityRow): StoredEntity => ({
  kind: r.kind as Kind, id: r.id, data: JSON.parse(r.data), version: r.version, deleted: !!r.deleted, updatedAt: r.updated_at,
})
const toFull = (r: RequestRow): RequestFull => {
  const request = JSON.parse(r.request) as RateRequest
  const reply = r.reply ? (JSON.parse(r.reply) as RateReply) : null
  return {
    id: r.id, card: r.card_id, provider: r.provider_name, title: r.title, status: r.status as RequestStatus,
    rows: request.rows.length, answers: answerCount(reply),
    created: r.created_at, updated: r.updated_at, submitted: r.submitted_at, request, reply,
  }
}
const summary = ({ request: _r, reply: _p, ...s }: RequestFull): RequestSummary => s

/** Opens (or creates) the database file; ':memory:' for tests. */
export function sqliteStore(file = ':memory:'): Store & { close: () => void } {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new Database(file, { create: true, strict: true })
  db.exec(SCHEMA)
  // Strictly increasing timestamps, so ?since= never misses a write made in the same millisecond.
  let last = ''
  const now = () => {
    let t = new Date().toISOString()
    if (t <= last) t = new Date(Date.parse(last) + 1).toISOString()
    return (last = t)
  }
  const all = <T>(sql: string, ...p: Bind[]) => db.query<T, Bind[]>(sql).all(...p)
  const one = <T>(sql: string, ...p: Bind[]) => db.query<T, Bind[]>(sql).get(...p) ?? null
  const run = (sql: string, ...p: Bind[]) => db.query<unknown, Bind[]>(sql).run(...p)
  const tx = <T>(fn: () => T) => db.transaction(fn)()
  const ENT = 'select kind, id, data, version, deleted, updated_at from studio_entities'
  const getFull = (id: string) => {
    const r = one<RequestRow>('select * from rate_requests where id = ?', id)
    return r ? toFull(r) : null
  }

  return {
    async ping() {
      one('select 1')
    },

    async loadEntities(since) {
      const t = now()
      const rows = since
        ? all<EntityRow>(`${ENT} where updated_at > ? order by updated_at`, new Date(since).toISOString())
        : all<EntityRow>(`${ENT} where not deleted`)
      return { now: t, rows: rows.map(toEntity) }
    },

    async applyChanges(ups, dels, by) {
      return tx(() => {
        const applied: Applied[] = []
        const conflicts: StoredEntity[] = []
        const current = (kind: string, id: string) => one<EntityRow>(`${ENT} where kind = ? and id = ?`, kind, id)
        for (const u of ups) {
          const cur = current(u.kind, u.id)
          // Like Postgres' insert … on conflict … where: a row that doesn't exist yet is always created.
          if (cur && cur.version !== u.version) {
            conflicts.push(toEntity(cur))
            continue
          }
          const v = (cur?.version ?? 0) + 1
          run(
            `insert into studio_entities (kind, id, data, version, deleted, updated_at, updated_by) values (?, ?, ?, ?, 0, ?, ?)
             on conflict (kind, id) do update set data = excluded.data, version = excluded.version, deleted = 0,
               updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
            u.kind, u.id, JSON.stringify(u.data), v, now(), by,
          )
          applied.push({ kind: u.kind, id: u.id, version: v, deleted: false })
        }
        for (const d of dels) {
          const cur = current(d.kind, d.id)
          // Deleting something that was never stored, or is already deleted: nothing to undo.
          if (!cur || cur.deleted) applied.push({ kind: d.kind, id: d.id, version: cur?.version ?? 0, deleted: true })
          else if (cur.version !== d.version) conflicts.push(toEntity(cur))
          else {
            run('update studio_entities set deleted = 1, version = ?, updated_at = ?, updated_by = ? where kind = ? and id = ?', cur.version + 1, now(), by, d.kind, d.id)
            applied.push({ kind: d.kind, id: d.id, version: cur.version + 1, deleted: true })
          }
        }
        return { applied, conflicts }
      })
    },

    async importEntities(rows, replace, by) {
      return tx(() => {
        if (!replace && one<{ n: number }>('select count(*) as n from studio_entities where not deleted')!.n > 0) return null
        run(replace ? 'delete from studio_entities' : 'delete from studio_entities where deleted')
        const t = now()
        for (const r of rows)
          run('insert into studio_entities (kind, id, data, updated_at, updated_by) values (?, ?, ?, ?, ?)', r.kind, r.id, JSON.stringify(r.data), t, by)
        return all<EntityRow>(`${ENT} where not deleted`).map(toEntity)
      })
    },

    async getDeal(id) {
      const r = one<{ packet: string }>('select packet from shared_deals where id = ?', id)
      return r ? (JSON.parse(r.packet) as DealPacket) : null
    },

    async dealHistory(id) {
      return all<{ n: number; by_party: string; round: number; status: string; created_at: string }>(
        'select n, by_party, round, status, created_at from shared_deal_history where deal_id = ? order by n', id,
      ).map((r) => ({ n: r.n, by: r.by_party as Party, round: r.round, status: r.status, at: r.created_at }))
    },

    async saveDeal(by, p) {
      return tx(() => {
        const row = one<DealRow>('select round, turn, status, version, packet from shared_deals where id = ?', p.id)
        const prev: StoredDeal | null = row ? { ...row, turn: row.turn as Party, packet: JSON.parse(row.packet) as DealPacket } : null
        const check = checkDealMove(prev, by, p)
        if (check.do === 'nothing') return check.result
        const json = JSON.stringify(p)
        const t = now()
        if (check.do === 'create')
          run('insert into shared_deals (id, packet, round, turn, status, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)', p.id, json, p.round, p.turn, p.status, t, t)
        else if (run('update shared_deals set packet = ?, round = ?, turn = ?, status = ?, version = version + 1, updated_at = ? where id = ? and version = ?', json, p.round, p.turn, p.status, t, p.id, prev!.version).changes !== 1)
          return RACE
        run('insert into shared_deal_history (deal_id, by_party, round, status, packet, created_at) values (?, ?, ?, ?, ?, ?)', p.id, by, p.round, p.status, json, t)
        return { ok: true as const, round: p.round }
      })
    },

    async createRequest(req, by) {
      const t = now()
      const r = run(
        `insert into rate_requests (id, card_id, provider_name, title, status, request, created_by, created_at, updated_at)
         values (?, ?, ?, ?, 'open', ?, ?, ?, ?) on conflict (id) do nothing`,
        req.id, req.card, req.provider.name, req.title, JSON.stringify(req), by, t, t,
      )
      return r.changes ? summary(getFull(req.id)!) : null
    },

    async listRequests(card) {
      const rows = card
        ? all<RequestRow>('select * from rate_requests where card_id = ? order by created_at desc limit 200', card)
        : all<RequestRow>('select * from rate_requests order by created_at desc limit 200')
      return rows.map((r) => summary(toFull(r)))
    },

    async getRequest(id) {
      return getFull(id)
    },

    async setRequestStatus(id, status) {
      return tx(() => {
        const cur = getFull(id)
        const check = checkStatusMove(cur, status)
        if (check) return check
        run('update rate_requests set status = ?, updated_at = ? where id = ?', status, now(), id)
        return { ok: true as const, summary: summary(getFull(id)!) }
      })
    },

    async saveReply(id, reply, submit) {
      return tx(() => {
        const cur = one<{ status: RequestStatus }>('select status from rate_requests where id = ?', id)
        if (!cur || (cur.status !== 'open' && cur.status !== 'submitted')) return replyRefused(cur?.status)
        const stored = stampReply(reply, submit)
        const t = now()
        const status: RequestStatus = submit ? 'submitted' : cur.status
        run(
          'update rate_requests set reply = ?, status = ?, updated_at = ?, submitted_at = case when ? then ? else submitted_at end where id = ?',
          JSON.stringify(stored), status, t, submit ? 1 : 0, t, id,
        )
        return { ok: true as const, status, reply: stored }
      })
    },

    close: () => db.close(),
  }
}
