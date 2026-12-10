/**
 * What the routes need from storage. Two implementations:
 *   pgStore(db)        Postgres: Neon in production, PGlite in tests and local dev (repo.ts)
 *   sqliteStore(file)  SQLite file for local runs under Bun (sqlite.ts)
 * The rules that decide what may be saved live here, so both stores enforce the same ones.
 */
import type { Kind, StoredEntity } from '../../src/domain/entities'
import type { RateReply, RateRequest, RequestStatus } from '../../src/domain/rate-request'
import type { DealPacket, Party } from '../../src/domain/types'

export interface Upsert {
  kind: Kind
  id: string
  /** The version this write is based on; 0 = new */
  version: number
  data: unknown
}
export interface Delete {
  kind: Kind
  id: string
  version: number
}
export interface Applied {
  kind: Kind
  id: string
  version: number
  deleted: boolean
}

export type SaveResult = { ok: true; round: number; unchanged?: boolean } | { ok: false; status: 403 | 409; error: string }

export interface RequestSummary {
  id: string
  card: string
  provider: string
  title: string
  status: RequestStatus
  rows: number
  answers: number
  created: string
  updated: string
  submitted: string | null
}
export type RequestFull = RequestSummary & { request: RateRequest; reply: RateReply | null }
export type StatusResult = { ok: true; summary: RequestSummary } | { ok: false; status: 404 | 409; error: string }
export type ReplyResult = { ok: true; status: RequestStatus; reply: RateReply } | { ok: false; status: 404 | 409; error: string }

export interface Store {
  /** Liveness check for /health */
  ping(): Promise<void>
  /** Every live entity, or (with since) everything changed after that time, deletes included. */
  loadEntities(since?: string): Promise<{ now: string; rows: StoredEntity[] }>
  /**
   * Optimistic concurrency per entity: a write applies only if its version is still the stored one.
   * Everything else comes back as a conflict with the stored row.
   */
  applyChanges(ups: Upsert[], dels: Delete[], by: string): Promise<{ applied: Applied[]; conflicts: StoredEntity[] }>
  /** Loads a whole dataset. null when data exists and replace is false. */
  importEntities(rows: { kind: Kind; id: string; data: unknown }[], replace: boolean, by: string): Promise<StoredEntity[] | null>
  getDeal(id: string): Promise<DealPacket | null>
  dealHistory(id: string): Promise<{ n: number; by: Party; round: number; status: string; at: string }[]>
  saveDeal(by: Party, p: DealPacket): Promise<SaveResult>
  createRequest(req: RateRequest, by: string): Promise<RequestSummary | null>
  listRequests(card?: string): Promise<RequestSummary[]>
  getRequest(id: string): Promise<RequestFull | null>
  setRequestStatus(id: string, status: RequestStatus): Promise<StatusResult>
  saveReply(id: string, reply: RateReply, submit: boolean): Promise<ReplyResult>
}

/* ---------- Shared rules ---------- */

export interface StoredDeal {
  round: number
  turn: Party
  status: string
  version: number
  packet: DealPacket
}

/**
 * Whether a side may store this move. The server, not the browsers, enforces whose turn it is, that
 * a closed negotiation stays closed and that no earlier round is rewritten.
 */
export function checkDealMove(prev: StoredDeal | null, by: Party, p: DealPacket): { do: 'create' | 'update' } | { do: 'nothing'; result: SaveResult } {
  const refuse = (status: 403 | 409, error: string) => ({ do: 'nothing' as const, result: { ok: false as const, status, error } })
  if (!prev) return by === 'company' ? { do: 'create' } : refuse(403, 'Only IATC staff can open a negotiation')
  // Sharing the same link again is harmless.
  if (p.round === prev.round && p.status === prev.status && prev.turn !== by) return { do: 'nothing', result: { ok: true, round: p.round, unchanged: true } }
  const cancel = by === 'company' && p.status === 'cancelled' && prev.status === 'open'
  if (prev.status !== 'open') return refuse(409, 'This negotiation is closed')
  if (prev.turn !== by && !cancel) return refuse(409, `It is the ${prev.turn === 'company' ? 'company' : 'client'}'s turn`)
  if (p.round < prev.round) return refuse(409, 'Older than the stored version')
  const kept = prev.packet.rounds.every((r) => p.rounds.some((x) => x.n === r.n && x.hash === r.hash))
  if (!kept) return refuse(409, 'Round history does not match the stored version')
  return { do: 'update' }
}
export const RACE: SaveResult = { ok: false, status: 409, error: 'Changed by the other side meanwhile; reload' }

/** Staff moves: accept or cancel an open/submitted sheet, send a submitted one back, reopen a cancelled one. */
export const REQUEST_MOVES: Record<RequestStatus, RequestStatus[]> = {
  open: ['accepted', 'cancelled'],
  submitted: ['accepted', 'cancelled', 'open'],
  cancelled: ['open'],
  accepted: [],
}
export function checkStatusMove(cur: RequestSummary | null, status: RequestStatus): StatusResult | null {
  if (!cur) return { ok: false, status: 404, error: 'Unknown rate request' }
  if (cur.status === status) return { ok: true, summary: cur }
  if (!REQUEST_MOVES[cur.status].includes(status)) return { ok: false, status: 409, error: `A ${cur.status} sheet can't become ${status}` }
  return null
}

/** The reply as stored: stamped with the save time, and the send time when submitted. */
export const stampReply = (reply: RateReply, submit: boolean): RateReply => {
  const now = new Date().toISOString()
  return { ...reply, updated: now, submitted: submit ? now : reply.submitted }
}
export function replyRefused(status: RequestStatus | undefined): ReplyResult {
  if (!status) return { ok: false, status: 404, error: 'Unknown rate request' }
  return { ok: false, status: 409, error: status === 'accepted' ? 'IATC has already accepted this sheet' : 'This sheet was withdrawn' }
}
/** Answers on a reply: per-row answers plus whole city / emirate answers. */
export const answerCount = (reply: RateReply | null) => (reply ? reply.answers.length + reply.groups.length : 0)
