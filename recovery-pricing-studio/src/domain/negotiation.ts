/**
 * Price-list negotiation between the recovery company and a client.
 *
 * Model: a deal holds routes; on every route each side has a POSITION (their price, plus a note).
 * A route is AGREED when both positions carry the same price. Otherwise the side that moved
 * earlier owes an answer: agree (take the other price), counter (a new price) or remove the route.
 *
 * Sides take turns. A ROUND is one side's batch of answers, submitted together; the turn then
 * passes. When every remaining route is agreed, each side records a CONSENT over a SHA-256
 * fingerprint of the agreed schedule. Two consents over the same fingerprint make the deal agreed;
 * any later change voids them.
 *
 * Nothing here trusts the other side's copy: `merge` takes only the other party's moves from an
 * incoming packet and reports any attempt to alter ours.
 */
import { pairKey, pairLabelOf } from './gazetteer'
import type { ClassId, Consent, Deal, DealPacket, DealRound, DealRow, Loc, Party, Position, ServiceId } from './types'

export const other = (p: Party): Party => (p === 'client' ? 'company' : 'client')
const now = () => new Date().toISOString()

export type RowState = 'agreed' | 'removed' | Party

/** Who owes the next move on a route, or whether it is settled. */
export function rowState(r: DealRow): RowState {
  if (r.removed) return 'removed'
  const c = r.client
  const k = r.company
  if (c?.price != null && k?.price != null && c.price === k.price) return 'agreed'
  if (!k) return 'company'
  if (!c) return 'client'
  return c.round <= k.round ? 'client' : 'company'
}

export const activeRows = (d: DealPacket) => d.rows.filter((r) => !r.removed)
export const pendingFor = (d: DealPacket, p: Party) => d.rows.filter((r) => rowState(r) === p)
export const allAgreed = (d: DealPacket) => activeRows(d).length > 0 && activeRows(d).every((r) => rowState(r) === 'agreed')
export const agreedPrice = (r: DealRow) => (rowState(r) === 'agreed' ? r.company!.price! : null)

/** The round being prepared by the side whose turn it is. */
export const draftRound = (d: DealPacket) => d.round + 1

function assertTurn(d: DealPacket, p: Party) {
  if (d.status !== 'open') throw new Error('This negotiation is closed')
  if (d.turn !== p) throw new Error(`It is the ${d.turn}'s turn`)
}

/** Any change to the schedule voids consents given so far. */
const touched = (d: DealPacket) => void (d.consents = [])

const pos = (d: DealPacket, price: number | null, note = ''): Position => ({ price, note, round: draftRound(d), at: now() })

export function setPrice(d: DealPacket, rowId: string, p: Party, price: number | null, note?: string) {
  assertTurn(d, p)
  const r = d.rows.find((x) => x.id === rowId)
  if (!r || r.removed) return
  if (p === 'company' && (price == null || !(price > 0))) throw new Error('Enter a price')
  r[p] = pos(d, price, note ?? r[p]?.note ?? '')
  touched(d)
}

/** Take the other side's price. */
export function agree(d: DealPacket, rowId: string, p: Party) {
  const r = d.rows.find((x) => x.id === rowId)
  const theirs = r?.[other(p)]?.price
  if (!r || theirs == null) return
  setPrice(d, rowId, p, theirs, '')
}

export function removeRow(d: DealPacket, rowId: string, p: Party, reason: string) {
  assertTurn(d, p)
  const r = d.rows.find((x) => x.id === rowId)
  if (!r || r.removed) return
  r.removed = { by: p, reason, round: draftRound(d) }
  touched(d)
}

/** Undo a removal made in the round still being prepared. */
export function restoreRow(d: DealPacket, rowId: string, p: Party) {
  assertTurn(d, p)
  const r = d.rows.find((x) => x.id === rowId)
  if (!r?.removed || r.removed.by !== p || r.removed.round !== draftRound(d)) return
  r.removed = null
  touched(d)
}

export interface NewRoute {
  from: Loc
  to: Loc
  cls: ClassId
  svc: ServiceId
  jobs: number
  price: number | null
  notes: string
}

/** Next free reference; never reuses one, even after a draft route was deleted. */
const nextRef = (d: DealPacket) =>
  `R${String(d.rows.reduce((m, r) => Math.max(m, Number(r.ref.slice(1)) || 0), 0) + 1).padStart(3, '0')}`

/** An active route with the same two places (either direction), vehicle and service. */
export function duplicateOf(d: DealPacket, x: Pick<NewRoute, 'from' | 'to' | 'cls' | 'svc'>): DealRow | null {
  const k = pairKey(x.from, x.to, x.cls, x.svc)
  return d.rows.find((r) => !r.removed && pairKey(r.from, r.to, r.cls, r.svc) === k) ?? null
}

export function addRow(d: DealPacket, p: Party, x: NewRoute, id: string): DealRow {
  assertTurn(d, p)
  if (p === 'client' && !d.allowNew) throw new Error('New routes are not open on this list')
  const dup = duplicateOf(d, x)
  if (dup) throw new Error(`Already on this list as ${dup.ref} (${pairLabelOf(x.from, x.to)}). One price covers both directions.`)
  const row: DealRow = {
    id, ref: nextRef(d), from: x.from, to: x.to, cls: x.cls, svc: x.svc, jobs: x.jobs,
    notes: x.notes, addedBy: p, client: null, company: null, removed: null,
  }
  row[p] = pos(d, x.price)
  d.rows.push(row)
  touched(d)
  return row
}

/** A route added in the round still being prepared can be deleted outright. */
export function deleteDraftRow(d: DealPacket, rowId: string, p: Party) {
  assertTurn(d, p)
  const r = d.rows.find((x) => x.id === rowId)
  if (!r || r.addedBy !== p || r[p]?.round !== draftRound(d) || r[other(p)]) return
  d.rows = d.rows.filter((x) => x.id !== rowId)
  touched(d)
}

/** Client-side edits to their own volume estimate and notes; not part of the price agreement. */
export function setRouteInfo(d: DealPacket, rowId: string, p: Party, patch: { jobs?: number; notes?: string }) {
  assertTurn(d, p)
  const r = d.rows.find((x) => x.id === rowId)
  if (!r) return
  if (patch.jobs != null) r.jobs = Math.max(0, Math.round(patch.jobs))
  if (patch.notes != null && p === 'client') r.notes = patch.notes
}

/* ---------- Fingerprints ---------- */

const c5 = (l: Loc) => `${l.lat.toFixed(5)},${l.lng.toFixed(5)}`

/** Canonical text of what is being agreed: parties, validity, terms and every remaining route at its agreed price. */
export function agreementText(d: DealPacket): string {
  const rows = activeRows(d)
    .map((r) => [r.ref, r.from.name, c5(r.from), r.to.name, c5(r.to), r.cls, r.svc, agreedPrice(r) ?? 'open'].join('|'))
    .sort()
  return JSON.stringify({
    id: d.id, company: [d.company.name, d.company.trn], client: [d.client.name, d.client.trn], from: d.from, to: d.to,
    terms: [d.terms.vat, d.terms.payDays, d.terms.tollsAtCost], rows,
  })
}

function stateText(d: DealPacket): string {
  return JSON.stringify({ a: agreementText(d), rows: d.rows.map((r) => [r.id, r.jobs, r.client, r.company, r.removed]), round: d.round })
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const agreementHash = (d: DealPacket) => sha256(agreementText(d))
export const shortHash = (h: string) => (h ? h.slice(0, 16).replace(/(.{4})/g, '$1 ').trim().toUpperCase() : '')

/* ---------- Rounds and consent ---------- */

/** Pass the turn: closes the round being prepared. */
export async function submit(d: DealPacket, p: Party): Promise<DealRound> {
  if (d.status === 'cancelled') throw new Error('This negotiation is cancelled')
  if (d.turn !== p) throw new Error(`It is the ${d.turn}'s turn`)
  const left = pendingFor(d, p).length
  if (d.status === 'open' && left) throw new Error(`${left} route(s) still need your answer`)
  // The company may open a deal with an empty list when the client is to build it.
  if (d.status === 'open' && !activeRows(d).length && !(p === 'company' && d.allowNew && d.round === 0)) throw new Error('Add at least one route')
  const n = draftRound(d)
  const mine = (r: DealRow) => r[p]?.round === n
  const round: Omit<DealRound, 'hash'> = {
    n, by: p, at: now(),
    added: d.rows.filter((r) => r.addedBy === p && mine(r) && !r[other(p)]).length,
    agreed: d.rows.filter((r) => mine(r) && rowState(r) === 'agreed').length,
    countered: d.rows.filter((r) => mine(r) && r[other(p)] && rowState(r) !== 'agreed' && !r.removed).length,
    removed: d.rows.filter((r) => r.removed?.round === n && r.removed.by === p).length,
  }
  d.round = n
  d.turn = other(p)
  const full: DealRound = { ...round, hash: await sha256(stateText(d)) }
  d.rounds.push(full)
  return full
}

/** Record one side's approval of the fully agreed schedule; two matching approvals close the deal. */
export async function approve(d: DealPacket, p: Party, who: { name: string; role: string; contact: string }): Promise<Consent> {
  assertTurn(d, p)
  if (!allAgreed(d)) throw new Error('Every route must be agreed first')
  if (!who.name.trim() || !who.role.trim()) throw new Error('Name and position are required')
  const hash = await agreementHash(d)
  const c: Consent = { party: p, name: who.name.trim(), role: who.role.trim(), contact: who.contact.trim(), at: now(), hash }
  d.consents = [...d.consents.filter((x) => x.party !== p && x.hash === hash), c]
  if (d.consents.some((x) => x.party === other(p))) d.status = 'agreed'
  return c
}

export const consentOf = (d: DealPacket, p: Party) => d.consents.find((c) => c.party === p) ?? null

/* ---------- Packets ---------- */

export function toPacket(d: Deal | DealPacket): DealPacket {
  const { v, id, title, company, client, from, to, terms, allowNew, turn, round, status, rows, rounds, consents } = d
  return structuredClone({ v, id, title, company, client, from, to, terms, allowNew, turn, round, status, rows, rounds, consents })
}

const samePos = (a: Position | null, b: Position | null) => (a?.price ?? null) === (b?.price ?? null) && (a?.round ?? -1) === (b?.round ?? -1)
const sameRoute = (a: DealRow, b: DealRow) => c5(a.from) === c5(b.from) && c5(a.to) === c5(b.to) && a.cls === b.cls && a.svc === b.svc

export interface MergeResult<T extends DealPacket> {
  deal: T
  /** 'new': the other side moved; 'same': nothing new; 'stale': older than what we hold */
  kind: 'new' | 'same' | 'stale'
  /** Changes the other side's copy made to things only we may change. They were ignored. */
  issues: string[]
}

/**
 * Take the other side's moves from an incoming packet. Our own positions, our removals, the
 * routes' details and (for the company) the deal's terms always come from our own copy.
 */
export async function merge<T extends DealPacket>(local: T, incoming: DealPacket, me: Party): Promise<MergeResult<T>> {
  if (incoming.id !== local.id) throw new Error('This file or link belongs to a different negotiation')
  if (incoming.round < local.round) return { deal: local, kind: 'stale', issues: [] }
  if (incoming.round === local.round && incoming.status === local.status && incoming.turn === local.turn) return { deal: local, kind: 'same', issues: [] }
  const them = other(me)
  const issues: string[] = []
  const next = structuredClone(local)

  // History must extend ours exactly.
  for (const r of local.rounds) {
    const ir = incoming.rounds.find((x) => x.n === r.n)
    if (!ir || ir.hash !== r.hash) issues.push(`Round ${r.n} history differs from ours`)
  }
  const rows: DealRow[] = []
  for (const lr of local.rows) {
    const ir = incoming.rows.find((x) => x.id === lr.id)
    if (!ir) {
      issues.push(`${lr.ref} was missing from their copy`)
      rows.push(lr)
      continue
    }
    if (!samePos(lr[me], ir[me])) issues.push(`${lr.ref}: our price ${lr[me]?.price ?? 'none'} was shown as ${ir[me]?.price ?? 'none'}`)
    if (!sameRoute(lr, ir)) issues.push(`${lr.ref}: route details were changed`)
    const removed = lr.removed?.by === me ? lr.removed : ir.removed && ir.removed.by === them ? ir.removed : lr.removed
    if (ir.removed?.by === me && !lr.removed) issues.push(`${lr.ref}: shown as removed by us`)
    // Volume and notes are the client's to change.
    rows.push({ ...lr, [them]: ir[them], jobs: me === 'company' ? ir.jobs : lr.jobs, notes: me === 'company' ? ir.notes : lr.notes, removed })
  }
  for (const ir of incoming.rows) {
    if (local.rows.some((x) => x.id === ir.id)) continue
    if (ir.addedBy === me) {
      issues.push(`${ir.ref}: a route we never added`)
      continue
    }
    rows.push({ ...ir, [me]: null })
  }
  next.rows = rows
  next.round = incoming.round
  next.turn = incoming.turn
  next.rounds = [...local.rounds, ...incoming.rounds.filter((r) => r.n > local.round)]
  if (me === 'client') {
    // The company owns the deal's wording and terms.
    Object.assign(next, { title: incoming.title, company: incoming.company, client: incoming.client, from: incoming.from, to: incoming.to, terms: incoming.terms, allowNew: incoming.allowNew })
  }
  if (incoming.status === 'cancelled') next.status = 'cancelled'

  // Consents count only over the schedule as we now compute it.
  const hash = await agreementHash(next)
  const mineC = local.consents.filter((c) => c.party === me && c.hash === hash)
  const theirC = incoming.consents.filter((c) => c.party === them)
  for (const c of theirC) if (c.hash !== hash) issues.push(`${c.name}'s approval does not match the agreed schedule`)
  next.consents = [...mineC, ...theirC.filter((c) => c.hash === hash)]
  next.status = next.status === 'cancelled' ? 'cancelled' : allAgreed(next) && next.consents.length === 2 ? 'agreed' : 'open'
  return { deal: next, kind: 'new', issues }
}
