/**
 * Rate requests: a price sheet a provider fills in from a link, built for people who won't type 150
 * prices one by one.
 *
 *  • The sheet is pre-filled: every pickup × destination row starts with the provider's current price
 *    (if the card has one) or a suggestion from their other prices, shown greyed.
 *  • Bulk answers: one price (or "not served") for a whole city or emirate, distance bands, accept the
 *    suggestions ±%, set / adjust / clear a selection, paste a column, copy another pickup's prices.
 *  • Every answer says where it came from (own, band, group, suggest, copy, paste).
 *  • On acceptance, group answers become one broader rule on the card instead of 70 area rules; area
 *    answers that only repeat their group's price are dropped.
 *
 * Pure functions: the same code runs in the provider's browser and in the IATC studio.
 */
import { coverage, ruleKey, upsertRule } from './area-rates'
import { NODE, lineage } from './gazetteer'
import type { AreaCard, AreaRule } from './types'

export interface RateRow {
  from: string
  to: string
  km: number
  /** Suggested price (from the provider's other prices); null when there's nothing to go on */
  suggest: number | null
  /** The provider's price on the card today for exactly this pair */
  current: number | null
  /** The card says they don't serve this pair today */
  currentOff?: boolean
}

export interface RateRequest {
  v: 1
  /** 128-bit random id: with the API, the link carries only this */
  id: string
  title: string
  company: { name: string; website: string; contact: string }
  provider: { id: string; name: string }
  /** Rate card the answers go into */
  card: string
  symmetric: boolean
  pickups: string[]
  rows: RateRow[]
  message: string
  /** Show the greyed suggestions to the provider */
  showSuggest: boolean
  created: string
}

export type AnswerSrc = 'own' | 'band' | 'group' | 'suggest' | 'copy' | 'paste'
export interface RateAnswer {
  from: string
  to: string
  price: number | null
  off: boolean
  src: AnswerSrc
}
/** One answer for every destination in a city/region or emirate, from one pickup */
export interface GroupAnswer {
  from: string
  to: string
  price: number | null
  off: boolean
}
export interface RateReply {
  v: 1
  answers: RateAnswer[]
  groups: GroupAnswer[]
  note: string
  /** Who filled it in */
  name: string
  updated: string
  submitted: string | null
}

export type RequestStatus = 'open' | 'submitted' | 'accepted' | 'cancelled'

export const emptyReply = (): RateReply => ({ v: 1, answers: [], groups: [], note: '', name: '', updated: '', submitted: null })
export const rowKey = (r: { from: string; to: string }) => `${r.from}|${r.to}`

/* ---------- Building a request ---------- */

export interface RequestOptions {
  pickups: string[]
  tos: string[]
  /** Leave out pairs that already have the provider's own price (or an explicit "not served") */
  onlyGaps: boolean
  showSuggest: boolean
  message: string
  title: string
  company: RateRequest['company']
  provider: RateRequest['provider']
  id: string
  road: number
  created: string
}

export function buildRequest(card: AreaCard, o: RequestOptions): RateRequest {
  const rows: RateRow[] = coverage(card, o.pickups, o.tos, o.road)
    .filter((c) => !(o.onlyGaps && (c.status === 'exact' || (c.status === 'off' && c.rule && c.rule.from === c.from && c.rule.to === c.to))))
    .map((c) => ({
      from: c.from,
      to: c.to,
      km: Math.round(c.km),
      current: c.status === 'exact' ? c.price : null,
      ...(c.status === 'off' ? { currentOff: true } : {}),
      suggest: c.status === 'estimate' || c.status === 'broader' ? c.price : null,
    }))
  return {
    v: 1, id: o.id, title: o.title, company: o.company, provider: o.provider, card: card.id, symmetric: card.symmetric,
    pickups: o.pickups, rows, message: o.message, showSuggest: o.showSuggest, created: o.created,
  }
}

/* ---------- Reading a row ---------- */

export type RowHow = 'own' | 'group' | 'current' | 'suggest' | 'none'
export interface Effective {
  price: number | null
  off: boolean
  how: RowHow
  /** Answered: own, group or current (a suggestion still waits for the provider) */
  answered: boolean
  src?: AnswerSrc
  group?: GroupAnswer
}

/** Lookup tables for a reply; build once per render. */
export function indexReply(reply: RateReply) {
  const own = new Map(reply.answers.map((a) => [rowKey(a), a]))
  const groups = new Map(reply.groups.map((g) => [rowKey(g), g]))
  return { own, groups }
}
export type ReplyIndex = ReturnType<typeof indexReply>

/** The group answer covering a row: its city/region first, then its emirate. */
export function groupFor(ix: ReplyIndex, row: { from: string; to: string }): GroupAnswer | undefined {
  for (const up of lineage(row.to).slice(1)) {
    const g = ix.groups.get(`${row.from}|${up}`)
    if (g && (g.off || g.price != null)) return g
  }
  return undefined
}

export function effective(ix: ReplyIndex, row: RateRow, showSuggest = true): Effective {
  const a = ix.own.get(rowKey(row))
  if (a && (a.off || a.price != null)) return { price: a.off ? null : a.price, off: a.off, how: 'own', answered: true, src: a.src }
  const g = groupFor(ix, row)
  if (g) return { price: g.off ? null : g.price, off: g.off, how: 'group', answered: true, group: g }
  if (row.currentOff) return { price: null, off: true, how: 'current', answered: true }
  if (row.current != null) return { price: row.current, off: false, how: 'current', answered: true }
  if (showSuggest && row.suggest != null) return { price: row.suggest, off: false, how: 'suggest', answered: false }
  return { price: null, off: false, how: 'none', answered: false }
}

export function progress(req: RateRequest, reply: RateReply) {
  const ix = indexReply(reply)
  let priced = 0
  let off = 0
  for (const r of req.rows) {
    const e = effective(ix, r)
    if (e.answered && e.off) off++
    else if (e.answered) priced++
  }
  return { total: req.rows.length, priced, off, left: req.rows.length - priced - off }
}

/* ---------- Bulk edits (each returns a new reply) ---------- */

const round5 = (n: number) => Math.max(0, Math.round(n / 5) * 5)
const stamp = (reply: RateReply, answers: RateAnswer[], groups = reply.groups): RateReply => ({ ...reply, answers, groups, updated: new Date().toISOString() })

function withAnswers(reply: RateReply, next: RateAnswer[]): RateReply {
  const m = new Map(reply.answers.map((a) => [rowKey(a), a]))
  for (const a of next) m.set(rowKey(a), a)
  return stamp(reply, [...m.values()])
}

export function setPrices(reply: RateReply, rows: RateRow[], price: number, src: AnswerSrc = 'own'): RateReply {
  return withAnswers(reply, rows.map((r) => ({ from: r.from, to: r.to, price: round5(price) || price, off: false, src })))
}
export function setPrice(reply: RateReply, row: RateRow, price: number | null, src: AnswerSrc = 'own'): RateReply {
  if (price == null) return clearRows(reply, [row])
  return withAnswers(reply, [{ from: row.from, to: row.to, price, off: false, src }])
}
export function markOff(reply: RateReply, rows: RateRow[], off = true): RateReply {
  return withAnswers(reply, rows.map((r) => ({ from: r.from, to: r.to, price: null, off, src: 'own' as const })))
}
export function clearRows(reply: RateReply, rows: RateRow[]): RateReply {
  const drop = new Set(rows.map(rowKey))
  return stamp(reply, reply.answers.filter((a) => !drop.has(rowKey(a))))
}

/** + / − an amount or a percentage on what each row shows now (its own, group, current or suggested price). */
export function adjust(reply: RateReply, rows: RateRow[], by: { aed?: number; pct?: number }): RateReply {
  const ix = indexReply(reply)
  const next: RateAnswer[] = []
  for (const r of rows) {
    const e = effective(ix, r)
    if (e.off || e.price == null) continue
    const p = round5(e.price * (1 + (by.pct ?? 0) / 100) + (by.aed ?? 0))
    next.push({ from: r.from, to: r.to, price: p, off: false, src: e.how === 'own' ? (e.src ?? 'own') : e.how === 'suggest' ? 'suggest' : 'own' })
  }
  return withAnswers(reply, next)
}

/** Takes the suggested price (± %) for every listed row that has no answer yet. */
export function acceptSuggestions(reply: RateReply, rows: RateRow[], pct = 0): RateReply {
  const ix = indexReply(reply)
  const next = rows
    .filter((r) => r.suggest != null && !effective(ix, r).answered)
    .map((r) => ({ from: r.from, to: r.to, price: round5(r.suggest! * (1 + pct / 100)), off: false, src: 'suggest' as const }))
  return withAnswers(reply, next)
}

export interface Band {
  upTo: number
  price: number
}
/** Price for a distance from bands (ascending upTo); beyond the last band, + perKm for each extra km. */
export function bandPrice(bands: Band[], perKm: number | null, km: number): number | null {
  const bs = [...bands].filter((b) => b.upTo > 0 && b.price > 0).sort((a, b) => a.upTo - b.upTo)
  if (!bs.length) return null
  const hit = bs.find((b) => km <= b.upTo)
  if (hit) return hit.price
  const last = bs[bs.length - 1]
  return perKm ? round5(last.price + (km - last.upTo) * perKm) : last.price
}
export function applyBands(reply: RateReply, rows: RateRow[], bands: Band[], perKm: number | null, onlyEmpty: boolean): RateReply {
  const ix = indexReply(reply)
  const next: RateAnswer[] = []
  for (const r of rows) {
    if (onlyEmpty && effective(ix, r).answered) continue
    const p = bandPrice(bands, perKm, r.km)
    if (p != null) next.push({ from: r.from, to: r.to, price: p, off: false, src: 'band' })
  }
  return withAnswers(reply, next)
}

/** One price or "not served" for a whole city/region or emirate from one pickup. null clears it. */
export function setGroup(reply: RateReply, from: string, to: string, v: { price: number | null; off: boolean } | null): RateReply {
  const groups = reply.groups.filter((g) => !(g.from === from && g.to === to))
  if (v && (v.off || v.price != null)) groups.push({ from, to, price: v.off ? null : v.price, off: v.off })
  return stamp(reply, reply.answers, groups)
}

/** Fills one pickup's rows from another pickup's prices to the same destinations, + an amount. */
export function copyPickup(req: RateRequest, reply: RateReply, src: string, dst: string, plus = 0, onlyEmpty = true): RateReply {
  const ix = indexReply(reply)
  const by = new Map(req.rows.filter((r) => r.from === src).map((r) => [r.to, effective(ix, r)]))
  const next: RateAnswer[] = []
  for (const r of req.rows) {
    if (r.from !== dst) continue
    if (onlyEmpty && effective(ix, r).answered) continue
    const e = by.get(r.to)
    if (!e?.answered) continue
    next.push(e.off ? { from: r.from, to: r.to, price: null, off: true, src: 'copy' } : { from: r.from, to: r.to, price: round5(e.price! + plus), off: false, src: 'copy' })
  }
  return withAnswers(reply, next)
}

/**
 * Pasted text (a column from Excel, lines from WhatsApp) into rows in the order shown. A number sets
 * the price; "x", "-", "no" or "n/a" marks not served; an empty line skips a row.
 */
export function pasteColumn(reply: RateReply, rows: RateRow[], text: string): { reply: RateReply; used: number } {
  const cells = text.replace(/\r/g, '').replace(/\n$/, '').split(/\n|\t/)
  const next: RateAnswer[] = []
  cells.slice(0, rows.length).forEach((c, i) => {
    const t = c.trim().toLowerCase()
    if (!t) return
    const r = rows[i]
    if (/^(x|-|–|no|n\/a|na|not served)$/.test(t)) next.push({ from: r.from, to: r.to, price: null, off: true, src: 'paste' })
    else {
      const n = Number(t.replace(/aed|dhs?|,|\s/g, ''))
      if (Number.isFinite(n) && n > 0) next.push({ from: r.from, to: r.to, price: n, off: false, src: 'paste' })
    }
  })
  return { reply: withAnswers(reply, next), used: Math.min(cells.length, rows.length) }
}

/* ---------- Typo checks ---------- */

/**
 * Soft warnings, never blocking: a price far from the usual one (catches 1200 for 120) and a farther
 * destination that is clearly cheaper than a nearer one from the same pickup.
 */
export function typoFlags(req: RateRequest, reply: RateReply): Map<string, string> {
  const ix = indexReply(reply)
  const out = new Map<string, string>()
  const priced = req.rows
    .map((r) => ({ r, e: effective(ix, r) }))
    .filter((x) => x.e.answered && !x.e.off && x.e.price != null && (x.e.how === 'own' || x.e.how === 'group'))
  for (const { r, e } of priced) {
    if (r.suggest && Math.abs(e.price! - r.suggest) / r.suggest > 0.6) out.set(rowKey(r), `Far from the usual price for this distance (about ${r.suggest})`)
  }
  const byPickup = new Map<string, typeof priced>()
  for (const x of priced) byPickup.set(x.r.from, [...(byPickup.get(x.r.from) ?? []), x])
  for (const xs of byPickup.values()) {
    for (const x of xs) {
      if (out.has(rowKey(x.r))) continue
      const nearer = xs.find((y) => y.r.km <= x.r.km * 0.6 && y.r.km + 10 < x.r.km && y.e.price! >= x.e.price! * 1.3)
      if (nearer) out.set(rowKey(x.r), `Cheaper than nearer ${NODE[nearer.r.to]?.name ?? nearer.r.to} (${nearer.e.price})`)
    }
  }
  return out
}

/* ---------- Back into the rate card ---------- */

export type ReviewKind = 'new' | 'changed' | 'same' | 'off'
export interface ReviewRow {
  from: string
  to: string
  price: number | null
  off: boolean
  src: AnswerSrc
  /** Whole city / emirate answer */
  group: boolean
  old: { price: number; off: boolean } | null
  kind: ReviewKind
}

/** What the reply would change on the card: group answers as broader rules, then area answers. */
export function reviewReply(card: AreaCard, req: RateRequest, reply: RateReply): ReviewRow[] {
  const ix = indexReply(reply)
  const existing = new Map(card.rules.map((r) => [ruleKey(r.from, r.to, card.symmetric), r]))
  const rows: ReviewRow[] = []
  const add = (x: Omit<ReviewRow, 'old' | 'kind'>) => {
    const ex = existing.get(ruleKey(x.from, x.to, card.symmetric))
    const old = ex ? { price: ex.price, off: !!ex.off } : null
    const kind: ReviewKind = x.off ? (old?.off ? 'same' : 'off') : !old ? 'new' : old.off || old.price !== x.price ? 'changed' : 'same'
    rows.push({ ...x, old, kind })
  }
  for (const g of reply.groups) if (g.off || g.price != null) add({ from: g.from, to: g.to, price: g.off ? null : g.price, off: g.off, src: 'group', group: true })
  const inReq = new Set(req.rows.map(rowKey))
  for (const a of reply.answers) {
    if (!inReq.has(rowKey(a)) || (!a.off && a.price == null)) continue
    const g = groupFor(ix, a)
    // Same as the group answer above it: the group rule already gives this price.
    if (g && g.off === a.off && (a.off || g.price === a.price)) continue
    add({ from: a.from, to: a.to, price: a.off ? null : a.price, off: a.off, src: a.src, group: false })
  }
  return rows
}

/** Writes the chosen review rows into the card (one price per pair; changes replace). */
export function applyReview(card: AreaCard, rows: ReviewRow[], label: string, newId: () => string): { added: number; changed: number } {
  let added = 0
  let changed = 0
  // Broader rules first, so area rules land after them and win ties.
  for (const r of [...rows].sort((a, b) => Number(b.group) - Number(a.group))) {
    if (r.kind === 'same') continue
    const rule: AreaRule = { id: newId(), from: r.from, to: r.to, price: r.price ?? 0, text: label, note: r.src === 'own' ? '' : `from ${r.src}`, src: r.src, ...(r.off ? { off: true } : {}) }
    const res = upsertRule(card, rule)
    if (res.existed) changed++
    else added++
  }
  return { added, changed }
}

