import { rowPrice, type RowPrice } from '@/domain/planner'
import { seedSheet } from '@/domain/seed'
import type { Deal, DealRow, RouteRow, RouteSheet, StudioData } from '@/domain/types'

/**
 * The sheet whose costing rules (fleet, bands, target margin, smart pricing) price a deal's routes:
 * the linked route price list, or a default built from the studio settings.
 */
export function costingSheet(d: StudioData, deal: Deal): RouteSheet {
  const linked = d.sheets.find((s) => s.id === deal.sheetId)
  if (linked) return linked
  const s = seedSheet()
  return { ...s, id: `deal-${deal.id}`, name: deal.title, client: deal.clientId, target: d.settings.target, rows: [] }
}

/** The deal route as a planner row; the client's price stands in as their "current" price. */
export function asRouteRow(r: DealRow): RouteRow {
  return {
    id: r.id, ref: r.ref, fromText: r.from.name, toText: r.to.name, from: r.from, to: r.to, fromMatch: 'exact', toMatch: 'exact',
    cls: r.cls, svc: r.svc, kmOv: '', road: null, current: r.client?.price ?? '', jobs: r.jobs, price: '', notes: r.notes,
  }
}

export interface RowCosting {
  p: RowPrice
  /** Margin if we accept the client's price, % */
  atClient: number | null
  /** Margin at our current price, % */
  atOurs: number | null
  /** Price the sheet's rules propose, given the client's offer */
  suggest: number
}

const margin = (price: number | null | undefined, cost: number) => (price ? ((price - cost) / price) * 100 : null)

export function rowCosting(d: StudioData, sheet: RouteSheet, r: DealRow): RowCosting | null {
  const p = rowPrice(d, sheet, asRouteRow(r))
  if (!p) return null
  return { p, atClient: margin(r.client?.price, p.cost), atOurs: margin(r.company?.price, p.cost), suggest: p.proposed }
}
