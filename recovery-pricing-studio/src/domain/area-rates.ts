/**
 * Area rate cards: prices between places of the offline place tree.
 *
 *  • LOOKUP — the most specific rule wins. A rule's places may be an area ("Al Barsha"), a region
 *    ("Sharjah city") or an emirate, so "Dubai city → Sharjah city 220" covers every area pair across
 *    the two cities, and "Al Barsha → Sharjah Industrial 200" overrides it for that pair. Specificity =
 *    depth(from) + depth(to); ties go to the rule added last (a revised list overrides the old one).
 *  • ONE PRICE PER PAIR — a rule's key is its place pair (unordered when the card is symmetric), so the
 *    same route can't be entered twice; re-importing replaces the price and reports the change.
 *  • COVERAGE — for any set of pickups × drop-offs, which pairs have their own price, which fall under a
 *    broader rule, which can only be estimated, and which are open. The open ones export as the list to
 *    send back to the provider.
 *  • ESTIMATE — least squares on the card's own prices: price ≈ a + b·loaded km (+ c·empty km from the
 *    provider's base when the card has one). Fit quality is reported; estimates are always labelled.
 */
import { DEPTH, NODE, lineage, nodeLabel, resolvePlace, within, type Resolution } from './gazetteer'
import type { AreaCard, AreaRule, LatLng } from './types'

const R = 6371
function km(a: LatLng, b: LatLng) {
  const rad = Math.PI / 180
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}
/** Road km between two places' centres; a job inside one area still drives a few km. */
export function placeKm(a: string, b: string, road = 1.3): number {
  if (a === b) return 4
  return Math.max(4, km(NODE[a], NODE[b]) * road)
}

export const ruleKey = (from: string, to: string, symmetric: boolean) => (symmetric && from > to ? `${to}|${from}` : `${from}|${to}`)

export type LookupKind = 'exact' | 'broader'
export interface Lookup {
  rule: AreaRule
  kind: LookupKind
  /** Matched with from and to swapped (symmetric card) */
  reversed: boolean
}

/** The rule that prices a job between two places, or null. */
export function lookup(card: AreaCard, from: string, to: string): Lookup | null {
  const fl = lineage(from)
  const tl = lineage(to)
  let best: Lookup | null = null
  let bestScore = -1
  card.rules.forEach((r, i) => {
    for (const reversed of card.symmetric ? [false, true] : [false]) {
      const [a, b] = reversed ? [tl, fl] : [fl, tl]
      if (!a.includes(r.from) || !b.includes(r.to)) continue
      // Depth first; later rules win ties; a direct match beats a reversed one.
      const score = (DEPTH[NODE[r.from].level] + DEPTH[NODE[r.to].level]) * 10_000 + i * 2 + (reversed ? 0 : 1)
      if (score > bestScore) {
        bestScore = score
        const exact = r.from === (reversed ? to : from) && r.to === (reversed ? from : to)
        best = { rule: r, kind: exact ? 'exact' : 'broader', reversed }
      }
    }
  })
  return best
}

/** Adds or replaces the price for a place pair. `replaced` is the old price when it changed; `existed` when the pair was already priced. */
export function upsertRule(card: AreaCard, rule: AreaRule): { replaced: number | null; existed: boolean } {
  const k = ruleKey(rule.from, rule.to, card.symmetric)
  const i = card.rules.findIndex((r) => ruleKey(r.from, r.to, card.symmetric) === k)
  if (i < 0) {
    card.rules.push(rule)
    return { replaced: null, existed: false }
  }
  const { price: old, id } = card.rules[i]
  // Move it to the end: the newest price wins ties against broader rules too.
  card.rules.splice(i, 1)
  card.rules.push({ ...rule, id })
  return { replaced: old === rule.price ? null : old, existed: true }
}

/* ---------- Estimate ---------- */

export interface Model {
  a: number
  b: number
  c: number
  n: number
  r2: number
  /** Median absolute error, % of price */
  mape: number
  usesBase: boolean
}

/** Solves the normal equations for up to 3 coefficients (Gauss–Jordan). */
function ols(X: number[][], y: number[]): number[] | null {
  const k = X[0].length
  const A = Array.from({ length: k }, (_, i) => [...Array.from({ length: k }, (_, j) => X.reduce((s, r) => s + r[i] * r[j], 0)), X.reduce((s, r, n) => s + r[i] * y[n], 0)])
  for (let c = 0; c < k; c++) {
    let p = c
    for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
    if (Math.abs(A[p][c]) < 1e-9) return null
    ;[A[c], A[p]] = [A[p], A[c]]
    for (let r = 0; r < k; r++) {
      if (r === c) continue
      const f = A[r][c] / A[c][c]
      for (let j = c; j <= k; j++) A[r][j] -= f * A[c][j]
    }
  }
  return A.map((row, i) => row[k] / row[i])
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0
}

/** Fits price ≈ a + b·km (+ c·empty km from base) to the card's own prices. Null with fewer than 3 usable prices. */
export function fitModel(card: AreaCard, road = 1.3): Model | null {
  const pts = card.rules.filter((r) => !r.off && NODE[r.from] && NODE[r.to] && NODE[r.from].level !== 'emirate' && NODE[r.to].level !== 'emirate')
  if (pts.length < 3) return null
  const y = pts.map((r) => r.price)
  const loaded = pts.map((r) => placeKm(r.from, r.to, road))
  const dead = card.base ? pts.map((r) => placeKm(card.base!, r.from, road)) : null
  const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs)
  let coef: number[] | null = null
  let usesBase = false
  if (dead && pts.length >= 6 && spread(dead) > 5) {
    coef = ols(pts.map((_, i) => [1, loaded[i], dead[i]]), y)
    usesBase = !!coef && coef[1] >= 0 && coef[2] >= 0
    if (!usesBase) coef = null
  }
  coef ??= ols(pts.map((_, i) => [1, loaded[i]]), y)
  if (!coef) return null
  let [a, b, c = 0] = coef
  if (b < 0) {
    b = 0
    a = y.reduce((s, v) => s + v, 0) / y.length
    c = 0
    usesBase = false
  }
  const pred = pts.map((_, i) => a + b * loaded[i] + (usesBase ? c * dead![i] : 0))
  const mean = y.reduce((s, v) => s + v, 0) / y.length
  const ssr = y.reduce((s, v, i) => s + (v - pred[i]) ** 2, 0)
  const sst = y.reduce((s, v) => s + (v - mean) ** 2, 0)
  return { a, b, c: usesBase ? c : 0, n: pts.length, r2: sst ? 1 - ssr / sst : 1, mape: median(y.map((v, i) => (Math.abs(v - pred[i]) / v) * 100)), usesBase }
}

export function estimate(card: AreaCard, m: Model, from: string, to: string, road = 1.3, round = 5): number {
  const one = (f: string) => m.a + m.b * placeKm(from, to, road) + (m.usesBase && card.base ? m.c * placeKm(card.base, f, road) : 0)
  // Two-way cards: the same price either way, so average the empty run from both ends.
  const p = card.symmetric ? (one(from) + one(to)) / 2 : one(from)
  return Math.max(round, Math.round(p / round) * round)
}

/* ---------- Coverage ---------- */

/** 'off': the provider said they don't serve the pair (or the city / emirate around it). */
export type CoverStatus = 'exact' | 'broader' | 'estimate' | 'open' | 'off'
export interface CoverRow {
  from: string
  to: string
  status: CoverStatus
  price: number | null
  rule: AreaRule | null
  km: number
}

/** Every pickup × drop-off pair, priced by the card where it can be and estimated where it can't. */
export function coverage(card: AreaCard, froms: string[], tos: string[], road = 1.3): CoverRow[] {
  const m = fitModel(card, road)
  const seen = new Set<string>()
  const out: CoverRow[] = []
  for (const f of froms)
    for (const t of tos) {
      const k = ruleKey(f, t, card.symmetric)
      if (seen.has(k)) continue
      seen.add(k)
      const l = lookup(card, f, t)
      const kmv = placeKm(f, t, road)
      if (l) out.push({ from: f, to: t, status: l.rule.off ? 'off' : l.kind, price: l.rule.off ? null : l.rule.price, rule: l.rule, km: kmv })
      else out.push({ from: f, to: t, status: m ? 'estimate' : 'open', price: m ? estimate(card, m, f, t, road) : null, rule: null, km: kmv })
    }
  return out
}

/**
 * The price a card gives a job, saying how it was found. Null when the card doesn't cover the class.
 * how 'off' (price 0) means the provider doesn't serve the pair: callers must not use the price.
 */
export function cardPrice(card: AreaCard, from: string, to: string, road = 1.3, cls?: string): { price: number; how: CoverStatus; rule: AreaRule | null } | null {
  if (cls && card.classes?.length && !card.classes.includes(cls as never)) return null
  const l = lookup(card, from, to)
  if (l) return l.rule.off ? { price: 0, how: 'off', rule: l.rule } : { price: l.rule.price, how: l.kind, rule: l.rule }
  const m = fitModel(card, road)
  return m ? { price: estimate(card, m, from, to, road), how: 'estimate', rule: null } : null
}

/* ---------- Reading price lists ---------- */

export interface ParsedLine {
  line: number
  raw: string
  fromText: string
  toText: string
  price: number
  from: Resolution
  to: Resolution
}
export interface ParseResult {
  base: Resolution | null
  rows: ParsedLine[]
  /** Lines with a price that no place could be read from */
  unread: string[]
}

const PRICE_END = /^(.*?)[\s:–-]+(?:aed\s*)?(\d{2,5}(?:\.\d{1,2})?)\s*(?:aed|dhs?|\/-)?\s*$/i

/** Best split of "Al Barsha Al Quoz" into two places, using the place tree to find the boundary. */
function splitPair(body: string): { a: string; b: string; ra: Resolution; rb: Resolution; score: number } | null {
  const tok = body.split(/\s+/).filter(Boolean)
  let best: ReturnType<typeof splitPair> = null
  for (let i = 1; i < tok.length; i++) {
    const a = tok.slice(0, i).join(' ')
    const b = tok.slice(i).join(' ')
    const ra = resolvePlace(a)
    const rb = resolvePlace(b)
    if (!ra.node || !rb.node) continue
    const score = ra.score + rb.score
    if (!best || score > best.score) best = { a, b, ra, rb, score }
  }
  return best
}

/**
 * Reads a price list pasted from a PDF, email or WhatsApp, one route per line:
 *   "Al Barsha   Al Quoz   100"        pickup, drop-off, price
 *   "Ras Al Khor 150"                  drop-off only: same pickup as the line above
 *   "Starting Location: Al Quoz"       sets the base for lines that name only a drop-off
 * Also takes tab- or comma-separated text with the same columns.
 */
export function parseRateText(text: string): ParseResult {
  const res: ParseResult = { base: null, rows: [], unread: [] }
  const bm = text.match(/start(?:ing)?\s*(?:location|point|from)\s*[:-]\s*([^|\n,]+)/i)
  if (bm) {
    const r = resolvePlace(bm[1])
    if (r.node) res.base = r
  }
  let current: { text: string; r: Resolution } | null = null
  text.split(/\r?\n/).forEach((rawLine, idx) => {
    const raw = rawLine.trim()
    if (!raw) return
    const cells = raw.includes('\t') ? raw.split('\t') : raw.split(/\s*,\s*/).length === 3 ? raw.split(/\s*,\s*/) : null
    let fromText = ''
    let toText = ''
    let price = 0
    if (cells && cells.length >= 3 && Number(cells[cells.length - 1].replace(/[^\d.]/g, ''))) {
      price = Number(cells[cells.length - 1].replace(/[^\d.]/g, ''))
      fromText = cells[0].trim()
      toText = cells.slice(1, -1).join(' ').trim()
      if (!fromText && current) fromText = current.text
    } else {
      const m = raw.match(PRICE_END)
      if (!m) return
      price = Number(m[2])
      const body = m[1].replace(/[•|]+/g, ' ').trim()
      if (price < 20 || !body) return
      const whole = resolvePlace(body)
      const pair = whole.how === 'exact' ? null : splitPair(body)
      if (pair && pair.ra.how === 'exact' && pair.score >= 4) {
        fromText = pair.a
        toText = pair.b
      } else if (whole.node && (current || res.base)) {
        fromText = current ? current.text : bm![1].trim()
        toText = body
      } else if (pair) {
        fromText = pair.a
        toText = pair.b
      } else {
        if (/[a-z]{3}/i.test(body) && !/page|whatsapp|tel|phone|mobile/i.test(body)) res.unread.push(raw)
        return
      }
    }
    const from = resolvePlace(fromText)
    const to = resolvePlace(toText)
    if (!from.node && !to.node) {
      res.unread.push(raw)
      return
    }
    if (from.node) current = { text: fromText, r: from }
    res.rows.push({ line: idx + 1, raw, fromText, toText, price, from, to })
  })
  return res
}

export const describeRule = (r: { from: string; to: string }, symmetric: boolean) =>
  `${nodeLabel(r.from, true)} ${symmetric ? '↔' : '→'} ${nodeLabel(r.to, true)}`

/** Where a job sits relative to a card's rules: used to warn about routes the card prices only broadly. */
export const isInside = (node: string, parent: string) => within(node, parent)

type TableCell = string | number | boolean | Date | null | undefined

/**
 * Reads a spreadsheet: a header row with pickup / drop-off / price columns (the missing-prices file
 * we send out comes back this way; its "Your price" column wins over our estimate). A blank pickup
 * repeats the one above; with no pickup column every row starts at the base.
 */
export function parseRateTable(table: TableCell[][], base: string | null = null): ParseResult {
  const res: ParseResult = { base: null, rows: [], unread: [] }
  const str = (c: TableCell) => String(c ?? '').trim()
  const hi = table.findIndex((r) => r.some((c) => /^(to|destination|drop)/i.test(str(c))))
  if (hi < 0) return parseRateText(table.map((r) => r.map(str).filter(Boolean).join('\t')).join('\n'))
  const head = table[hi].map(str)
  const fi = head.findIndex((h) => /^(from|pick\s*-?up|origin|start)/i.test(h))
  const ti = head.findIndex((h) => /^(to|destination|drop)/i.test(h))
  const pi = [head.findIndex((h) => /your\s*price/i.test(h)), head.findIndex((h) => /price|rate|aed|amount/i.test(h) && !/estimate/i.test(h))].find((i) => i >= 0) ?? -1
  if (ti < 0 || pi < 0) return res
  let prev = base ? NODE[base]?.name ?? '' : ''
  table.slice(hi + 1).forEach((row, k) => {
    const toText = str(row[ti])
    const price = Number(str(row[pi]).replace(/[^\d.]/g, ''))
    const fromText = (fi >= 0 ? str(row[fi]) : '') || prev
    if (!toText || !(price > 0)) return
    prev = fromText
    const from = resolvePlace(fromText)
    const to = resolvePlace(toText)
    if (!from.node && !to.node) {
      res.unread.push(row.map(str).join(' · '))
      return
    }
    res.rows.push({ line: hi + k + 2, raw: row.map(str).filter(Boolean).join(' · '), fromText, toText, price, from, to })
  })
  return res
}
