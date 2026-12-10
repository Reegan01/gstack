import { cardPrice } from './area-rates'
import { nodeOf } from './gazetteer'
import { CLASSES, CLASS_NAME, SERVICE, ZONE, ZONES, termsLabel } from './catalog'
import { nearestDepot, roadKm } from './geo'
import { findAgreedRoute } from './planner'
import type { ClassId, Client, Depot, Job, Loc, PriceList, Provider, Rate, Referral, RoadRoute, StudioData, ZoneId } from './types'

export type Line = [label: string, amount: number]

export const round = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : Math.round(v * 100) / 100)
const HEAVY = (cls: ClassId) => (cls === 'hvy' ? 2.5 : 1)

export const stdList = (d: StudioData) => d.lists.find((l) => l.kind === 'std') ?? d.lists[0]
export const listBy = (d: StudioData, id: string | null | undefined) => d.lists.find((l) => l.id === id)

/* ---------- Zones ---------- */

export const zoneKey = (a: ZoneId, b: ZoneId) => `${a}>${b}`

/** Road km between two zones: Google-measured if available, else estimate. */
export function zoneKm(d: StudioData, a: ZoneId, b: ZoneId): number {
  if (a === b) return ZONE[a].intra
  return d.zoneKm[zoneKey(a, b)] ?? roadKm(ZONE[a], ZONE[b], d.settings.road)
}

function rateFor(d: StudioData, L: PriceList, cls: ClassId): { r: Rate; fallback: boolean } {
  const r = L.rates[cls]
  if (r?.on) return { r, fallback: false }
  return { r: stdList(d).rates[cls], fallback: true }
}

/** Zone-to-zone list price before surcharges (adjustment included). */
export function cellPrice(d: StudioData, L: PriceList, cls: ClassId, a: ZoneId, b: ZoneId) {
  const ov = L.ov[cls]?.[zoneKey(a, b)]
  const km = zoneKm(d, a, b)
  const { r } = rateFor(d, L, cls)
  const computed = round((r.base + Math.max(0, km - r.incl) * r.km) * (1 + L.adj / 100), L.round || 5)
  return { value: ov ?? computed, computed, overridden: ov != null, km }
}

export function fuelAdj(d: StudioData, L: PriceList) {
  if (!L.bd || !L.clause) return { on: false, ch: 0 }
  const ch = (d.settings.diesel - L.bd) / L.bd
  return { on: Math.abs(ch) * 100 >= L.clause, ch }
}

/* ---------- Job context ---------- */

export interface Ctx {
  from: Loc
  to: Loc
  depot: Depot
  tow: boolean
  km: number
  kmEst: number
  dead: number
  ret: number
  mins: number | null
  zf: ZoneId
  zt: ZoneId
  gates: number
  gatesEst: number
  tolls: number
  tollSource: 'google' | 'estimate' | 'manual'
  distSource: 'manual' | 'google' | 'estimate'
}

export function estimateGates(zf: ZoneId, zt: ZoneId): number {
  const z = [zf, zt]
  const north: ZoneId[] = ['SHJ', 'AJU', 'RAK']
  const south: ZoneId[] = ['AUH', 'MUS', 'DHF', 'DXS', 'AAN']
  const crossesDubai =
    z.some((x) => x === 'DXC' || x === 'DXS') ||
    (north.includes(zf) && south.includes(zt)) ||
    (north.includes(zt) && south.includes(zf))
  let g = crossesDubai ? (zf === zt ? 1 : 2) : 0
  if (z.includes('AUH') || z.includes('MUS')) g += 1
  return g
}

export function buildCtx(d: StudioData, j: Job, road?: RoadRoute | null): Ctx {
  const s = d.settings
  const sv = SERVICE[j.svc]
  const from = j.from
  const to = sv.tow ? j.to : j.from
  // A provider's trucks start at their own base; ours at the chosen or nearest yard.
  const prov = d.providers.find((x) => x.id === j.fleet)
  const depot =
    (prov?.base && { id: prov.id, name: prov.base.name || `${prov.name} base`, lat: prov.base.lat, lng: prov.base.lng }) ||
    (j.depot !== 'auto' && d.depots.find((x) => x.id === j.depot)) ||
    nearestDepot(from, d.depots)
  const kmEst = sv.tow ? roadKm(from, to, s.road) : 0
  const useRoad = !!road && sv.tow
  let km = useRoad ? road!.km : kmEst
  let distSource: Ctx['distSource'] = useRoad ? 'google' : 'estimate'
  if (sv.tow && typeof j.kmOv === 'number' && j.kmOv > 0) {
    km = j.kmOv
    distSource = 'manual'
  }
  const dead = road ? road.dead : roadKm(depot, from, s.road)
  const ret = sv.tow ? (road ? road.ret : roadKm(to, depot, s.road)) : dead
  const gatesEst = sv.tow ? estimateGates(from.zone, to.zone) : 0
  const gates = typeof j.gatesOv === 'number' ? j.gatesOv : gatesEst
  let tolls = gates * s.toll
  let tollSource: Ctx['tollSource'] = typeof j.gatesOv === 'number' ? 'manual' : 'estimate'
  if (tollSource === 'estimate' && useRoad && road!.tollAed != null) {
    tolls = road!.tollAed
    tollSource = 'google'
  }
  return {
    from, to, depot, tow: sv.tow, km, kmEst, dead, ret,
    mins: road ? road.mins : null,
    zf: from.zone, zt: to.zone, gates, gatesEst, tolls, tollSource, distSource,
  }
}

/* ---------- Price ---------- */

export interface Price {
  lines: Line[]
  net: number
  tolls: number
  vat: number
  total: number
  note: string
  basis: string
  rate: Rate
}

export function priceJob(d: StudioData, L: PriceList, j: Job, c: Ctx, disc = 0, agreed?: { label: string; value: number } | null): Price {
  const s = d.settings
  const sv = SERVICE[j.svc]
  const hv = HEAVY(j.cls)
  const lines: Line[] = []
  const { r, fallback } = rateFor(d, L, j.cls)
  let sub = 0
  let adjDone = false
  let basis = ''
  const add = (t: string, v: number) => {
    if (Math.abs(v) >= 0.005) {
      lines.push([t, v])
      sub += v
    }
  }

  if (sv.tow && agreed) {
    add(`Agreed route price (${agreed.label})`, agreed.value)
    adjDone = true
    basis = 'Agreed route list'
  } else if (sv.tow) {
    if (L.basis === 'zone' && !fallback) {
      const cp = cellPrice(d, L, j.cls, c.zf, c.zt)
      add(`Route price ${c.zf} → ${c.zt}${cp.overridden ? ' (agreed)' : ''}`, cp.value)
      adjDone = true
      basis = `${L.name} · zone matrix`
    } else {
      add('Call-out & hook-up', r.base)
      const ex = Math.max(0, c.km - r.incl)
      add(`Distance ${ex.toFixed(0)} km × ${r.km.toFixed(2)} (first ${r.incl} km incl.)`, ex * r.km)
      basis = `${L.name} · per km`
    }
    const t = sub
    if (sv.mult !== 1) add(`${sv.name} factor ×${sv.mult}`, t * (sv.mult - 1))
    if (sv.fixed) add(`${sv.name} handling`, sv.fixed * hv)
  } else {
    add(sv.name, sv.fixed * hv)
    const ex = Math.max(0, c.dead - s.free)
    if (ex > 0) add(`Travel ${ex.toFixed(0)} km beyond ${s.free} km free radius`, ex * r.km * 0.5)
    basis = `${L.name} · roadside`
  }
  if (j.basement) add('Basement / car park extraction', 100 * hv)
  if (!adjDone && L.adj) add(`Agreement ${L.adj > 0 ? '+' : ''}${L.adj}%`, (sub * L.adj) / 100)
  if (disc) add(`Client discount −${disc}%`, (-sub * disc) / 100)

  const transport = sub
  const tags = [j.night && 'night', j.weekend && 'weekend/holiday', j.urgent && 'priority'].filter(Boolean)
  const pct = (j.night ? s.night : 0) + (j.weekend ? s.weekend : 0) + (j.urgent ? s.urgent : 0)
  if (pct) add(`Surcharge +${pct}% (${tags.join(', ')})`, (transport * pct) / 100)
  if (j.wait > 0) add(`Waiting ${j.wait} h × ${r.wait}`, j.wait * r.wait)
  const fa = agreed ? { on: false, ch: 0 } : fuelAdj(d, L)
  if (fa.on) add(`Fuel index ${fa.ch > 0 ? '+' : ''}${(fa.ch * 100).toFixed(1)}% × ${L.share}% fuel share`, ((transport * L.share) / 100) * fa.ch)

  const net = round(sub, L.round || 1)
  if (Math.abs(net - sub) >= 0.5) lines.push(['Rounding', net - sub])
  const vat = (net * s.vat) / 100
  return {
    lines, net, tolls: c.tolls, vat, total: net + c.tolls + vat,
    note: fallback ? `${CLASS_NAME[j.cls]} is not on ${L.name}; standard rates used` : '',
    basis, rate: r,
  }
}

/* ---------- Cost & market ---------- */

export interface Cost {
  lines: Line[]
  total: number
  km: number
  hours: number
  provider?: Provider
}

export function ownCost(d: StudioData, j: Job, c: Ctx): Cost {
  const s = d.settings
  const f = d.fleet[j.cls]
  const km = c.tow ? c.dead + c.km + c.ret : c.dead * 2
  const drive = c.mins != null && c.tow ? c.mins / 60 : km / s.speed
  const hours = drive + s.handling + (j.wait || 0)
  const fuel = (km * f.lpk * s.diesel) / 100
  const lines: Line[] = [
    [`Diesel ${km.toFixed(0)} km × ${f.lpk} L/100 km × ${s.diesel.toFixed(2)}`, fuel],
    [`Crew ${hours.toFixed(1)} h × ${f.hr}`, hours * f.hr],
    [`Wear & tyres ${km.toFixed(0)} km × ${f.wear}`, km * f.wear],
    ['Dispatch, insurance & overhead', f.oh],
  ]
  return { lines, total: lines.reduce((a, l) => a + l[1], 0), km, hours }
}

export function marketFor(d: StudioData, j: Job, c: Ctx) {
  const s = d.settings
  const sv = SERVICE[j.svc]
  const hv = HEAVY(j.cls)
  const mk = d.market[j.cls]
  const std = stdList(d).rates[j.cls]
  let lo: number
  let hi: number
  if (sv.tow) {
    const f = (b: number, k: number) => (b + Math.max(0, c.km - 10) * k) * sv.mult + sv.fixed * hv
    lo = f(mk.b[0], mk.k[0])
    hi = f(mk.b[1], mk.k[1])
  } else {
    const range = d.svcMarket[j.svc] ?? [sv.fixed * 0.8, sv.fixed * 1.5]
    const trav = Math.max(0, c.dead - s.free) * std.km * 0.5
    lo = range[0] * hv + trav
    hi = range[1] * hv + trav
  }
  const pct = 1 + ((j.night ? s.night : 0) + (j.weekend ? s.weekend : 0) + (j.urgent ? s.urgent : 0)) / 100
  const extra = (j.wait || 0) * std.wait + (j.basement ? 100 * hv : 0)
  lo = lo * pct + extra
  hi = hi * pct + extra
  return { lo, hi, med: (lo + hi) / 2 }
}

export function marketZone(d: StudioData, cls: ClassId, km: number) {
  const mk = d.market[cls]
  const lo = mk.b[0] + Math.max(0, km - 10) * mk.k[0]
  const hi = mk.b[1] + Math.max(0, km - 10) * mk.k[1]
  return { lo, hi, med: (lo + hi) / 2 }
}

/** Own-fleet cost for a zone pair: ~8 km empty run in, loaded leg, empty return. */
export function ownCostZone(d: StudioData, cls: ClassId, km: number) {
  const s = d.settings
  const f = d.fleet[cls]
  const tot = 8 + km * 2
  const hrs = tot / s.speed + s.handling
  return (tot * f.lpk * s.diesel) / 100 + hrs * f.hr + tot * f.wear + f.oh
}

/* ---------- Full quote ---------- */

export interface QuoteResult {
  c: Ctx
  client?: Client
  list: PriceList
  price: Price
  cost: Cost
  ref?: Referral
  comm: number
  margin: number
  mpct: number
  market: { lo: number; hi: number; med: number }
  credit: { limit: number; out: number; after: number; over: boolean } | null
}

export function computeQuote(d: StudioData, j: Job, road?: RoadRoute | null): QuoteResult {
  const c = buildCtx(d, j, road)
  const client = d.clients.find((x) => x.id === j.bill)
  const list = (client && listBy(d, client.list)) || stdList(d)
  const disc = client && list.kind === 'std' ? client.disc || 0 : 0
  const agreed = client ? findAgreedRoute(d, j) : null
  const price = priceJob(d, list, j, c, agreed ? 0 : disc, agreed)

  const prov = d.providers.find((x) => x.id === j.fleet)
  let cost: Cost
  if (prov) {
    const card = d.cards?.find((x) => x.id === prov.card)
    const cp = card && SERVICE[j.svc].tow ? cardPrice(card, nodeOf(j.from), nodeOf(j.to), d.settings.road, j.cls) : null
    const off = cp?.how === 'off'
    const net = cp && !off ? cp.price : priceJob(d, listBy(d, prov.list) ?? stdList(d), j, c).net
    // A provider chosen by hand for a pair they said they don't serve: kept (manual override), but said plainly.
    const label = off
      ? `${prov.name} zone-list price (they don't serve this area pair)`
      : cp ? `${prov.name} area rate${cp.how === 'estimate' ? ' (estimated)' : cp.how === 'broader' ? ' (broader rule)' : ''}` : `${prov.name} agreed price`
    cost = { lines: [[label, net]], total: net, km: c.km, hours: 0, provider: prov }
  } else cost = ownCost(d, j, c)

  const ref = d.refs.find((x) => x.id === j.ref)
  const comm = ref ? (ref.model === 'pct' ? (price.net * ref.rate) / 100 : ref.rate) : 0
  const margin = price.net - cost.total - comm
  const credit = client
    ? { limit: client.limit, out: client.out, after: client.out + price.total, over: client.out + price.total > client.limit }
    : null
  return {
    c, client, list, price, cost, ref, comm, margin,
    mpct: price.net ? (margin / price.net) * 100 : 0,
    market: marketFor(d, j, c), credit,
  }
}

export const quoteRef = (d: StudioData, date = new Date()) =>
  `QT-${String(date.getFullYear()).slice(2)}${String(date.getMonth() + 1).padStart(2, '0')}-${String(d.seq).padStart(4, '0')}`

/* ---------- Text exports ---------- */

const aed = (n: number, dp = 2) => `AED ${n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`

export function quoteText(d: StudioData, j: Job, q: QuoteResult, ref: string): string {
  const sv = SERVICE[j.svc]
  const out = [
    `*${d.settings.company} · Quote ${ref}*${d.settings.website ? ` · ${d.settings.website}` : ''}`,
    `Service: ${sv.name} · ${CLASS_NAME[j.cls]}${j.plate ? ` · ${j.plate}` : ''}`,
    sv.tow ? `From: ${j.from.name}` : `Location: ${j.from.name}`,
    sv.tow ? `To: ${j.to.name} (about ${q.c.km.toFixed(0)} km)` : '',
    `Price: ${aed(q.price.net)} + VAT ${aed(q.price.vat)}${q.price.tolls ? ` + tolls ${aed(q.price.tolls)}` : ''}`,
    `*Total: ${aed(q.price.total)}*`,
    q.client ? `Billing: ${q.client.name}, ${termsLabel(q.list.terms || q.client.terms)}` : 'Payment: cash or card on completion',
    `Valid for ${d.settings.validity} hours.`,
  ]
  return out.filter(Boolean).join('\n')
}

export function rateCardText(d: StudioData, L: PriceList, cls: ClassId): string {
  const s = d.settings
  const party =
    L.kind === 'client' ? d.clients.find((c) => c.id === L.party)?.name : L.kind === 'provider' ? d.providers.find((p) => p.id === L.party)?.name : 'All walk-in customers'
  const pad = (v: string, n: number) => v.padEnd(n)
  const lines = [
    `${s.company} · ${L.kind === 'provider' ? 'Buy rates' : 'Rate card'}: ${L.name}`,
    `${L.kind === 'provider' ? 'Provider' : 'Client'}: ${party ?? '—'}`,
    `Valid ${L.from} to ${L.to} · ${termsLabel(L.terms)}`,
    `Prices in AED excluding ${s.vat}% VAT. Salik / Darb tolls charged at cost.`,
    '',
    `${pad('Vehicle class', 26)}${pad('Call-out', 10)}${pad('Incl km', 9)}${pad('Per km', 8)}Wait/h`,
    ...CLASSES.filter((c) => L.rates[c.id]?.on).map((c) => {
      const r = L.rates[c.id]
      const k = 1 + L.adj / 100
      return `${pad(c.name, 26)}${pad((r.base * k).toFixed(0), 10)}${pad(String(r.incl), 9)}${pad((r.km * k).toFixed(2), 8)}${(r.wait * k).toFixed(0)}`
    }),
  ]
  if (L.basis === 'zone') {
    lines.push('', `Zone to zone, ${CLASS_NAME[cls]}:`, pad('From \\ To', 10) + ZONES.map((z) => pad(z.id, 7)).join(''))
    for (const a of ZONES) lines.push(pad(a.id, 10) + ZONES.map((b) => pad(cellPrice(d, L, cls, a.id, b.id).value.toFixed(0), 7)).join(''))
    lines.push('', ZONES.map((z) => `${z.id} = ${z.name}`).join(' · '))
  }
  lines.push(
    '',
    `Surcharges: night 22:00–06:00 +${s.night}%, weekend / public holiday +${s.weekend}%, priority response +${s.urgent}%.`,
    L.bd ? `Fuel clause: based on diesel AED ${L.bd.toFixed(2)}/L; adjusted when diesel moves more than ${L.clause}% (fuel share ${L.share}%).` : '',
    L.notes,
  )
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n')
}

export function rateCardCsv(d: StudioData, L: PriceList): string {
  const rows = [['Price list', 'Vehicle class', 'From zone', 'To zone', 'Road km', 'Price AED (ex VAT)', 'Agreed override']]
  for (const c of CLASSES) {
    if (!L.rates[c.id]?.on) continue
    for (const a of ZONES)
      for (const b of ZONES) {
        const cp = cellPrice(d, L, c.id, a.id, b.id)
        rows.push([L.name, c.name, a.name, b.name, cp.km.toFixed(0), cp.value.toFixed(2), cp.overridden ? 'yes' : ''])
      }
  }
  return rows.map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\n')
}
