/**
 * Route price-list planner: cost every route from distance, diesel price and truck consumption,
 * apply distance-band increases to the client's current prices, and report profit per job.
 */
import { cardPrice, type CoverStatus } from './area-rates'
import { CLASSES, PLACES, SERVICE, SERVICES, emirateOf, type Emirate } from './catalog'
import { nodeOf, pairKey } from './gazetteer'
import { haversine, nearestDepot, parseCoords, pinLoc, roadKm } from './geo'
import { optimise, optimiseOne, retention, type OptInput, type OptResult, type OptWhy } from './optimizer'
import { buildCtx, estimateGates, listBy, marketZone, priceJob, stdList } from './pricing'
import type { Band, ClassId, Depot, Job, Loc, MatchKind, Provider, RouteRow, RouteSheet, ServiceId, StudioData } from './types'

const ceilTo = (v: number, step: number) => (step > 0 ? Math.ceil(v / step - 1e-9) * step : v)
const roundTo = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v)

/* ---------- Bands ---------- */

export function bandFor(sheet: RouteSheet, km: number): Band {
  const sorted = [...sheet.bands].sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity))
  return sorted.find((b) => b.upTo == null || km <= b.upTo) ?? sorted[sorted.length - 1]
}

export function bandRange(sheet: RouteSheet, b: Band): string {
  const sorted = [...sheet.bands].sort((x, y) => (x.upTo ?? Infinity) - (y.upTo ?? Infinity))
  const i = sorted.indexOf(b)
  const lo = i > 0 ? sorted[i - 1].upTo : 0
  return b.upTo == null ? `over ${lo} km` : lo ? `${lo}–${b.upTo} km` : `up to ${b.upTo} km`
}

/* ---------- Cost ---------- */

export interface RowCost {
  depot: Depot
  /** Set when the sheet is subcontracted: the provider's agreed price is the cost */
  partner: { id: string; name: string; price: number; how: CoverStatus | 'list' } | null
  /** The sheet's provider said they don't serve this pair; it is costed on our own fleet instead */
  offBy?: string
  fromEm: Emirate
  toEm: Emirate
  inter: boolean
  km: number
  kmSrc: 'manual' | 'google' | 'estimate'
  dead: number
  ret: number
  /** Chance of a return load near the drop, 0–1 (0 when backhaul is off) */
  backhaul: number
  totalKm: number
  litres: number
  fuel: number
  crew: number
  wear: number
  oh: number
  handling: number
  cost: number
  hours: number
  tolls: number
}

/** Provider truck base as a dispatch point, when the provider has one. */
export const providerDepot = (p: Provider | undefined): Depot | null =>
  p?.base ? { id: p.id, name: p.base.name || `${p.name} base`, lat: p.base.lat, lng: p.base.lng } : null

/** A synthetic tow job for pricing one route row through the quote engine. */
function rowJob(r: RouteRow, from: Loc, to: Loc, km: number, fleet: string, bill = ''): Job {
  return {
    svc: r.svc, cls: r.cls, from, to, depot: 'auto', kmOv: km, gatesOv: '', wait: 0,
    night: false, weekend: false, urgent: false, basement: false, bill, fleet, ref: 'none', plate: '',
  }
}

const BACKHAUL_KM = 15
const WORK_DAYS = 22
const bhCache = new WeakMap<RouteSheet, Map<string, number>>()

/**
 * Chance that a truck dropping at this route's destination picks up another job from the same list
 * nearby, in time to use it: pickups within 15 km of the drop arrive as a Poisson stream of
 * (their jobs per month / 22 working days); only those inside a ~2 h window of an 8 h shift (¼ of
 * the day) are usable, so P = 1 − e^(−rate × ¼). Capped at 50%: dispatch is never perfect.
 */
export function backhaulChance(sheet: RouteSheet, r: RouteRow): number {
  if (!r.to) return 0
  let cache = bhCache.get(sheet)
  if (!cache) bhCache.set(sheet, (cache = new Map()))
  const hit = cache.get(r.id)
  if (hit != null && sheet.rows.includes(r)) return hit
  let perMonth = 0
  for (const o of sheet.rows) if (o.id !== r.id && o.from && haversine(o.from, r.to) <= BACKHAUL_KM) perMonth += o.jobs || 0
  const p = Math.min(0.5, 1 - Math.exp((-perMonth / WORK_DAYS) * 0.25))
  if (sheet.rows.includes(r)) cache.set(r.id, p)
  return p
}

export function rowCost(d: StudioData, sheet: RouteSheet, r: RouteRow): RowCost | null {
  if (!r.from || !r.to) return null
  const s = d.settings
  const f = d.fleet[r.cls]
  const prov = sheet.fleet !== 'own' ? d.providers.find((p) => p.id === sheet.fleet) : undefined
  const depot = providerDepot(prov) ?? nearestDepot(r.from, d.depots)
  const manual = typeof r.kmOv === 'number' && r.kmOv > 0
  const km = manual ? (r.kmOv as number) : (r.road?.km ?? roadKm(r.from, r.to, s.road))
  // Measured legs start at our nearest yard; a provider's trucks start at their own base.
  const road = prov ? null : r.road
  const dead = road?.dead ?? roadKm(depot, r.from, s.road)
  const retKm = sheet.returnLeg ? (road?.ret ?? roadKm(r.to, depot, s.road)) : 0
  const backhaul = sheet.returnLeg && sheet.backhaul ? backhaulChance(sheet, r) : 0
  // Expected empty return: only the share of trips that do not find a return load.
  const ret = retKm * (1 - backhaul)
  const fromEm = emirateOf(r.from)
  const toEm = emirateOf(r.to)
  const geo = { fromEm, toEm, inter: fromEm !== toEm }
  const pcard = prov ? d.cards?.find((c) => c.id === prov.card) : undefined
  const cp = prov && pcard ? cardPrice(pcard, nodeOf(r.from), nodeOf(r.to), s.road, r.cls) : null
  const offBy = cp?.how === 'off' ? prov!.name : undefined
  if (prov && !offBy) {
    const job = rowJob(r, r.from, r.to, km, prov.id)
    const price = cp?.price ?? priceJob(d, listBy(d, prov.list) ?? stdList(d), job, buildCtx(d, job)).net
    return {
      depot, partner: { id: prov.id, name: prov.name, price, how: cp ? cp.how : 'list' }, ...geo, km, kmSrc: manual ? 'manual' : r.road ? 'google' : 'estimate',
      dead, ret, backhaul, totalKm: dead + km + ret, litres: 0, fuel: 0, crew: 0, wear: 0, oh: 0, handling: 0, cost: price,
      hours: 0, tolls: r.road?.tollAed ?? estimateGates(r.from.zone, r.to.zone) * s.toll,
    }
  }
  const totalKm = dead + km + ret
  const litres = (totalKm * f.lpk) / 100
  const fuel = litres * s.diesel
  const hours = totalKm / s.speed + s.handling
  const crew = hours * f.hr
  const wear = totalKm * f.wear
  // Service-specific handling (accident, desert) costs crew time and kit too.
  const handling = SERVICE[r.svc].fixed * (r.cls === 'hvy' ? 2.5 : 1) * 0.5
  const tolls = r.road?.tollAed ?? estimateGates(r.from.zone, r.to.zone) * s.toll
  return {
    depot, partner: null, ...(offBy ? { offBy } : {}), ...geo, km, kmSrc: manual ? 'manual' : r.road ? 'google' : 'estimate',
    dead, ret, backhaul, totalKm, litres, fuel, crew, wear, oh: f.oh, handling,
    cost: fuel + crew + wear + f.oh + handling, hours, tolls,
  }
}

/* ---------- Price ---------- */

export type PriceReason = 'manual' | 'floor' | 'increase' | 'cost-plus' | 'optimised'

export interface RowPrice extends RowCost {
  band: Band
  /** Increase cap / step for this route: band % plus the between-emirates % */
  pctUp: number
  costPlus: number
  floorPrice: number
  proposed: number
  reason: PriceReason
  /** Smart pricing: what limited the chosen price */
  why: OptWhy | null
  current: number | null
  change: number | null
  profitNow: number | null
  profitNew: number
  marginNow: number | null
  marginNew: number
  market: number
  marketHi: number
  /** Expected share of the route's volume kept at the proposed price */
  keep: number
  /** jobs × keep × profit per job */
  expProfit: number
}

interface Base {
  c: RowCost
  band: Band
  pctUp: number
  costPlus: number
  floorPrice: number
  current: number | null
  market: number
  marketHi: number
}

function baseOf(d: StudioData, sheet: RouteSheet, r: RouteRow): Base | null {
  const c = rowCost(d, sheet, r)
  if (!c) return null
  const sv = SERVICE[r.svc]
  const hv = r.cls === 'hvy' ? 2.5 : 1
  const band = bandFor(sheet, c.km)
  const m = marketZone(d, r.cls, c.km)
  return {
    c, band,
    pctUp: band.pct + (c.inter ? sheet.cross || 0 : 0),
    costPlus: ceilTo(c.cost / (1 - Math.min(90, sheet.target ?? d.settings.target) / 100), sheet.round),
    floorPrice: sheet.floor > 0 ? ceilTo(c.cost / (1 - sheet.floor / 100), sheet.round) : 0,
    current: typeof r.current === 'number' && r.current > 0 ? r.current : null,
    market: m.med * sv.mult + sv.fixed * hv,
    marketHi: m.hi * sv.mult + sv.fixed * hv,
  }
}

const optInput = (sheet: RouteSheet, r: RouteRow, b: Base): OptInput => ({
  id: r.id, cost: b.c.cost, jobs: r.jobs || 0, current: b.current, ref: b.current ?? b.market,
  capPct: b.pctUp, floorPrice: b.floorPrice, ceiling: sheet.opt?.ceiling ? b.marketHi : null, round: sheet.round,
})

const optCache = new WeakMap<RouteSheet, { d: StudioData; res: OptResult }>()

/** Solves smart pricing for the whole list once per data change. */
export function optimiseSheet(d: StudioData, sheet: RouteSheet): OptResult {
  const hit = optCache.get(sheet)
  if (hit && hit.d === d) return hit.res
  const inputs: OptInput[] = []
  for (const r of sheet.rows) {
    if (typeof r.price === 'number' && r.price > 0) continue
    const b = baseOf(d, sheet, r)
    if (b) inputs.push(optInput(sheet, r, b))
  }
  const res = optimise(inputs, sheet.opt?.sens ?? 'medium', sheet.opt?.avgCap ?? 0)
  optCache.set(sheet, { d, res })
  return res
}

export function rowPrice(d: StudioData, sheet: RouteSheet, r: RouteRow): RowPrice | null {
  const b = baseOf(d, sheet, r)
  if (!b) return null
  const { c, current } = b
  const sens = sheet.opt?.sens ?? 'medium'
  let proposed: number
  let reason: PriceReason
  let why: OptWhy | null = null
  if (typeof r.price === 'number' && r.price > 0) {
    proposed = r.price
    reason = 'manual'
  } else if (sheet.mode === 'optimise') {
    const res = optimiseSheet(d, sheet)
    const o = (sheet.rows.includes(r) && res.out.get(r.id)) || optimiseOne(optInput(sheet, r, b), sens, res.lambda)
    proposed = o.price
    why = o.why
    reason = o.why === 'floor' ? 'floor' : 'optimised'
  } else if (current != null && sheet.mode !== 'margin') {
    const up = roundTo(current * (1 + b.pctUp / 100), sheet.round)
    proposed = Math.max(up, b.floorPrice)
    reason = up < b.floorPrice ? 'floor' : 'increase'
  } else {
    proposed = Math.max(b.costPlus, b.floorPrice)
    reason = 'cost-plus'
  }
  const change = current ? (proposed - current) / current : null
  const keep = retention(change ?? proposed / b.market - 1, sens)
  return {
    ...c, band: b.band, pctUp: b.pctUp, costPlus: b.costPlus, floorPrice: b.floorPrice, proposed, reason, why, current, change,
    profitNow: current != null ? current - c.cost : null,
    profitNew: proposed - c.cost,
    marginNow: current ? ((current - c.cost) / current) * 100 : null,
    marginNew: ((proposed - c.cost) / proposed) * 100,
    market: b.market, marketHi: b.marketHi, keep,
    expProfit: (r.jobs || 0) * keep * (proposed - c.cost),
  }
}

/** "Within Dubai" or "Abu Dhabi → Dubai". */
export const pairLabel = (p: { fromEm: Emirate; toEm: Emirate }) => (p.fromEm === p.toEm ? `Within ${p.fromEm}` : `${p.fromEm} → ${p.toEm}`)

export function sheetSummary(d: StudioData, sheet: RouteSheet) {
  let revNow = 0, revNew = 0, profNow = 0, profNew = 0, expProfit = 0, losing = 0, floored = 0, priced = 0, unresolved = 0
  const perBand = new Map<string, { n: number; now: number; new: number }>()
  const perPair = new Map<string, { from: Emirate; to: Emirate; n: number; jobs: number; now: number; new: number; cost: number }>()
  for (const r of sheet.rows) {
    const p = rowPrice(d, sheet, r)
    if (!p) {
      unresolved++
      continue
    }
    priced++
    const jobs = r.jobs || 0
    if (p.current != null) {
      revNow += p.current * jobs
      profNow += (p.profitNow ?? 0) * jobs
      if ((p.profitNow ?? 0) < 0) losing++
      const b = perBand.get(p.band.id) ?? { n: 0, now: 0, new: 0 }
      b.n++
      b.now += p.current * Math.max(jobs, 1)
      b.new += p.proposed * Math.max(jobs, 1)
      perBand.set(p.band.id, b)
    }
    const key = `${p.fromEm}>${p.toEm}`
    const e = perPair.get(key) ?? { from: p.fromEm, to: p.toEm, n: 0, jobs: 0, now: 0, new: 0, cost: 0 }
    e.n++
    e.jobs += jobs
    e.new += p.proposed
    e.cost += p.cost
    e.now += p.current ?? p.proposed
    perPair.set(key, e)
    revNew += p.proposed * jobs
    profNew += p.profitNew * jobs
    expProfit += p.expProfit
    if (p.reason === 'floor') floored++
  }
  return { revNow, revNew, profNow, profNew, expProfit, losing, floored, priced, unresolved, perBand, perPair }
}

/* ---------- Agreed routes in quotes ---------- */

/** An accepted sheet's proposed price for this job, when pickup and drop are within 3 km of a listed route. */
export function findAgreedRoute(d: StudioData, j: Job): { label: string; value: number } | null {
  if (!SERVICE[j.svc].tow) return null
  for (const sh of d.sheets ?? []) {
    if (sh.status !== 'accepted' || sh.client !== j.bill) continue
    for (const r of sh.rows) {
      if (!r.from || !r.to || r.cls !== j.cls || r.svc !== j.svc) continue
      if (haversine(r.from, j.from) <= 3 && haversine(r.to, j.to) <= 3) {
        const p = rowPrice(d, sh, r)
        if (p) return { label: `${sh.name}, ${r.ref}`, value: p.proposed }
      }
    }
  }
  return null
}

/* ---------- Import: match client text to places ---------- */

const norm = (t: string) =>
  t.toLowerCase().replace(/[()]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

const AREA_FALLBACK: [RegExp, string][] = [
  [/\babu dhabi\b|\bauh\b/, 'corniche'],
  [/\bal ain\b/, 'alain'],
  [/\bdubai\b|\bdxb\b/, 'downtown'],
  [/\bsharjah\b|\bshj\b/, 'shjcity'],
  [/\bajman\b/, 'ajman'],
  [/\bumm al quwain\b|\buaq\b/, 'uaq'],
  [/\bras al khaimah\b|\brak\b/, 'rakcity'],
  [/\bfujairah\b/, 'fujcity'],
]

const HOME_RE = /^(our|your|client|company|head)?\s*(office|hq|head\s*office|headquarters|premises|depot|garage|branch|yard|address|base)$/i

export function matchPlace(text: string, depots: Depot[], home?: Loc | null): { loc: Loc | null; match: MatchKind } {
  const raw = text.trim()
  if (!raw) return { loc: null, match: 'none' }
  if (home && (HOME_RE.test(raw) || norm(raw) === norm(home.name))) return { loc: { ...home }, match: 'exact' }
  const c = parseCoords(raw)
  if (c) return { loc: pinLoc(c, raw.length > 30 ? undefined : raw), match: 'exact' }
  const t = norm(raw)
  const y = depots.find((x) => norm(x.name) === t || t.includes(norm(x.name)))
  if (y) return { loc: { ...pinLoc(y, y.name), area: 'Company yard', id: y.id }, match: 'exact' }
  let best: Loc | null = null
  let bestScore = 0
  const tt = new Set(t.split(' '))
  for (const p of PLACES) {
    const n = norm(p.name)
    let sc = 0
    if (n === t) sc = 1
    else if (t.includes(n) || n.includes(t)) sc = 0.9
    else {
      const words = n.split(' ').filter((w) => w.length > 2 && !['al', 'the', 'city', 'area'].includes(w))
      const hit = words.filter((w) => tt.has(w)).length
      sc = words.length ? (hit / words.length) * 0.8 : 0
    }
    if (sc > bestScore) {
      bestScore = sc
      best = p
    }
  }
  if (best && bestScore >= 0.6) return { loc: { ...best }, match: bestScore >= 0.9 ? 'exact' : 'approx' }
  for (const [re, id] of AREA_FALLBACK) if (re.test(t)) return { loc: { ...PLACES.find((p) => p.id === id)! }, match: 'approx' }
  return { loc: null, match: 'none' }
}

export function matchClass(text: string): ClassId {
  const t = norm(text)
  const direct = CLASSES.find((c) => norm(c.name) === t || c.id === t || norm(c.short) === t)
  if (direct) return direct.id
  if (/heavy|truck|bus|trailer|lorry|tipper/.test(t)) return 'hvy'
  if (/van|pickup|pick up|lcv|commercial/.test(t)) return 'lcv'
  if (/moto|bike/.test(t)) return 'moto'
  if (/lux|sport|low|supercar|premium/.test(t)) return 'lux'
  if (/suv|4x4|4wd|jeep|land cruiser|patrol/.test(t)) return 'suv'
  return 'car'
}

export function matchService(text: string): ServiceId {
  const t = norm(text)
  return SERVICES.find((s) => norm(s.name) === t || s.id === t)?.id ?? (/accident/.test(t) ? 'acc' : /desert|off road/.test(t) ? 'desert' : /lift/.test(t) ? 'lift' : 'flat')
}

export const parseMoney = (v: unknown): number | '' => {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : ''
  const t = String(v ?? '').replace(/[^0-9.]/g, '')
  const n = Number(t)
  return t && Number.isFinite(n) && n > 0 ? n : ''
}

type Cell = string | number | boolean | Date | null | undefined
const COLS: [key: string, re: RegExp][] = [
  ['ref', /^(ref|reference|#|no\.?|route\s*(id|no)|id)$/i],
  ['fromCoord', /from.*(coord|lat|gps|location pin)/i],
  ['toCoord', /to.*(coord|lat|gps|location pin)/i],
  ['from', /^(from|origin|pick\s*-?\s*up|collection|start)/i],
  ['to', /^(to|destination|drop|delivery|end)/i],
  ['cls', /vehicle|class|type/i],
  ['svc', /service/i],
  ['price', /price|rate|amount|aed|charge|tariff/i],
  ['jobs', /jobs|trips|volume|per month|monthly|qty|quantity/i],
  ['notes', /note|remark|comment/i],
]

export interface ImportResult {
  added: number
  updated: number
  /** Rows that repeated a route already on the list (same places, vehicle, service): merged into it */
  merged: number
  unmatched: number
  skipped: number
}

/** Merge a client's filled template into a sheet. Rows whose Ref already exists are updated in place. */
export function importRows(d: StudioData, sheet: RouteSheet, table: Cell[][], newId: () => string): ImportResult {
  const hi = table.findIndex((row) => {
    const h = row.map((c) => String(c ?? ''))
    return h.some((x) => /^(from|origin|pick)/i.test(x.trim())) && h.some((x) => /^(to|destination|drop)/i.test(x.trim()))
  })
  if (hi < 0) throw new Error('Could not find a header row with From and To columns')
  const header = table[hi].map((c) => String(c ?? '').trim())
  const col: Record<string, number> = {}
  header.forEach((h, i) => {
    for (const [k, re] of COLS) {
      if (col[k] == null && re.test(h)) {
        col[k] = i
        break
      }
    }
  })
  const get = (row: Cell[], k: string) => (col[k] == null ? '' : (row[col[k]] ?? ''))
  const res: ImportResult = { added: 0, updated: 0, merged: 0, unmatched: 0, skipped: 0 }
  for (const row of table.slice(hi + 1)) {
    const fromText = String(get(row, 'from')).trim()
    const toText = String(get(row, 'to')).trim()
    const ref = String(get(row, 'ref')).trim()
    const current = parseMoney(get(row, 'price'))
    const jobs = Number(parseMoney(get(row, 'jobs')) || 0)
    const notes = String(get(row, 'notes')).trim()
    // A Ref we sent is enough: the client may only fill in price and volume.
    const existing = ref ? sheet.rows.find((r) => r.ref === ref) : undefined
    if (existing) {
      existing.current = current
      existing.jobs = jobs
      if (notes) existing.notes = notes
      res.updated++
      continue
    }
    if (!fromText && !toText) {
      res.skipped++
      continue
    }
    // A blank From / To means "at the client's company address" when they have one on file.
    const home = d.clients.find((c) => c.id === sheet.client)?.addr ?? null
    const fm = !fromText && home ? { loc: { ...home }, match: 'exact' as MatchKind } : matchPlace(String(get(row, 'fromCoord')).trim() || fromText, d.depots, home)
    const tm = !toText && home ? { loc: { ...home }, match: 'exact' as MatchKind } : matchPlace(String(get(row, 'toCoord')).trim() || toText, d.depots, home)
    // Keep preset, yard and company-address names; otherwise show the client's own wording.
    const name = (m: { loc: Loc | null; match: MatchKind }, text: string) => {
      if (m.loc && text && !(m.match === 'exact' && m.loc.id) && m.loc.name !== home?.name) m.loc.name = text
    }
    name(fm, fromText)
    name(tm, toText)
    if (!fm.loc || !tm.loc) res.unmatched++
    const cls = matchClass(String(get(row, 'cls')))
    const svc = matchService(String(get(row, 'svc')))
    // Same two places (either direction), vehicle and service: one route, so update it instead.
    const twin = fm.loc && tm.loc ? sheet.rows.find((r) => r.from && r.to && pairKey(r.from, r.to, r.cls, r.svc) === pairKey(fm.loc!, tm.loc!, cls, svc)) : undefined
    if (twin) {
      if (current !== '') twin.current = current
      if (jobs) twin.jobs += jobs
      if (notes) twin.notes = [twin.notes, notes].filter(Boolean).join('; ')
      res.merged++
      continue
    }
    sheet.rows.push({
      id: newId(),
      ref: ref || `R${String(sheet.rows.length + 1).padStart(3, '0')}`,
      fromText: fromText || fm.loc?.name || '', toText: toText || tm.loc?.name || '', from: fm.loc, to: tm.loc, fromMatch: fm.match, toMatch: tm.match,
      cls, svc,
      kmOv: '', road: null, current, jobs, price: '', notes,
    })
    res.added++
  }
  return res
}

/** Minimal RFC 4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const out: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  const t = text.replace(/^﻿/, '')
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (q) {
      if (ch === '"' && t[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === ',' || ch === ';' || ch === '\t') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++
      row.push(cell)
      out.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell || row.length) {
    row.push(cell)
    out.push(row)
  }
  return out
}

export const toCsv = (rows: (string | number | null | undefined)[][]) =>
  '﻿' +
  rows
    .map((r) =>
      r
        .map((v) => {
          const s = v == null ? '' : String(v)
          return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
        })
        .join(','),
    )
    .join('\r\n')

/** Groups of rows on a sheet that are the same route (same places either way, vehicle, service). */
export function duplicateGroups(sheet: RouteSheet): RouteRow[][] {
  const by = new Map<string, RouteRow[]>()
  for (const r of sheet.rows) {
    if (!r.from || !r.to) continue
    const k = pairKey(r.from, r.to, r.cls, r.svc)
    by.set(k, [...(by.get(k) ?? []), r])
  }
  return [...by.values()].filter((g) => g.length > 1)
}
