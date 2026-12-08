/**
 * Smart pricing for a route price list.
 *
 * For each route we choose the price that maximises EXPECTED monthly profit:
 *
 *     E[profit_i](p) = jobs_i × retention(x) × (p − cost_i),   x = p / reference_i − 1
 *
 * where retention(x) is the probability the client keeps sending us that route after an increase
 * of x (a logistic acceptance curve set by the client's price sensitivity). Each route's search is
 * bounded by its distance-band cap, the market ceiling and the minimum-margin floor.
 *
 * Routes are coupled by one list-wide rule: the job-weighted average increase must not exceed
 * `avgCap`. That is solved exactly with a Lagrange multiplier λ (price of one dirham of added
 * revenue): each route maximises E[profit] − λ × added revenue independently, and λ is found by
 * bisection so the average lands on the cap. Increases therefore go first where they add the most
 * expected profit per dirham the client pays: loss-making routes rise, rich routes hold.
 */

export type Sensitivity = 'low' | 'medium' | 'high'

/** Increase at which half the volume is at risk, by sensitivity. */
const MID: Record<Sensitivity, number> = { low: 0.45, medium: 0.3, high: 0.18 }
const STEEP = 10

/** Share of a route's volume kept after an increase x (0.10 = +10%); 1 at no increase. */
export function retention(x: number, s: Sensitivity): number {
  if (x <= 0) return 1
  const m = MID[s]
  return (1 + Math.exp(-STEEP * m)) / (1 + Math.exp(STEEP * (x - m)))
}

export interface OptInput {
  id: string
  cost: number
  jobs: number
  /** Client's current price, or null for a new route */
  current: number | null
  /** What the increase is measured against: current price, or market median for new routes */
  ref: number
  /** Largest increase allowed on this route, % */
  capPct: number
  floorPrice: number
  ceiling: number | null
  round: number
}

export type OptWhy = 'best' | 'cap' | 'ceiling' | 'average' | 'floor'

export interface OptOutput {
  price: number
  x: number
  retention: number
  expProfit: number
  why: OptWhy
}

const roundTo = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : Math.round(v))
const floorTo = (v: number, step: number) => (step > 0 ? Math.floor(v / step + 1e-9) * step : Math.floor(v))

function candidates(o: OptInput): number[] {
  const out = new Set<number>()
  const lo = o.current != null ? 0 : -0.15
  const hi = Math.max(0, o.capPct / 100)
  for (let x = lo; x <= hi + 1e-9; x += 0.005) {
    let p = roundTo(o.ref * (1 + x), o.round)
    if (o.ceiling != null && p > o.ceiling) p = floorTo(o.ceiling, o.round)
    out.add(Math.max(p, o.floorPrice))
  }
  if (!out.size) out.add(Math.max(o.ref, o.floorPrice))
  return [...out]
}

function pick(o: OptInput, s: Sensitivity, lambda: number) {
  let best = { price: o.floorPrice, x: 0, r: 1, val: -Infinity, ep: 0 }
  for (const p of candidates(o)) {
    const x = p / o.ref - 1
    const r = retention(x, s)
    const ep = Math.max(o.jobs, 1) * r * (p - o.cost)
    // Only current-price routes count against the list-wide average increase.
    const pen = o.current != null ? lambda * Math.max(o.jobs, 1) * (p - o.current) : 0
    const val = ep - pen
    if (val > best.val + 1e-9 || (Math.abs(val - best.val) <= 1e-9 && p < best.price)) best = { price: p, x, r, val, ep }
  }
  return best
}

export interface OptResult {
  out: Map<string, OptOutput>
  lambda: number
}

export function optimise(inputs: OptInput[], s: Sensitivity, avgCap: number): OptResult {
  const weightOf = (o: OptInput) => (o.current != null ? Math.max(o.jobs, 1) * o.current : 0)
  const W = inputs.reduce((a, o) => a + weightOf(o), 0)
  const avgAt = (lambda: number) => inputs.reduce((a, o) => a + (weightOf(o) ? weightOf(o) * (pick(o, s, lambda).price / o.current! - 1) : 0), 0) / (W || 1)

  let lambda = 0
  if (avgCap > 0 && W > 0 && avgAt(0) > avgCap / 100) {
    let lo = 0
    let hi = 1
    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) / 2
      if (avgAt(mid) > avgCap / 100) lo = mid
      else hi = mid
    }
    lambda = hi
  }

  const out = new Map<string, OptOutput>()
  for (const o of inputs) {
    const b = pick(o, s, lambda)
    const free = lambda > 0 ? pick(o, s, 0) : b
    const atCap = o.capPct > 0 && b.x >= o.capPct / 100 - 0.003
    const atCeil = o.ceiling != null && b.price >= floorTo(o.ceiling, o.round)
    const why: OptWhy =
      b.price <= o.floorPrice + 1e-9 && o.floorPrice > roundTo(o.ref, o.round) ? 'floor' : free.price > b.price ? 'average' : atCap ? 'cap' : atCeil ? 'ceiling' : 'best'
    out.set(o.id, { price: b.price, x: o.current != null ? b.price / o.current - 1 : b.x, retention: b.r, expProfit: Math.max(o.jobs, 0) * b.r * (b.price - o.cost), why })
  }
  return { out, lambda }
}

/** Optimise one extra route (a preview) against a list's solved multiplier. */
export function optimiseOne(o: OptInput, s: Sensitivity, lambda: number): OptOutput {
  const b = pick(o, s, lambda)
  return { price: b.price, x: o.current != null ? b.price / o.current - 1 : b.x, retention: b.r, expProfit: Math.max(o.jobs, 0) * b.r * (b.price - o.cost), why: 'best' }
}

export const WHY_LABEL: Record<OptWhy, string> = {
  best: 'best expected profit',
  cap: 'band cap',
  ceiling: 'market ceiling',
  average: 'list average cap',
  floor: 'min margin',
}
