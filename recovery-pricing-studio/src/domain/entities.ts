/**
 * How the studio's dataset is stored on the server: one row per business object, so two people can
 * edit different clients or rate cards at the same time and only what changed travels.
 *
 *   collections  clients, providers, … → one entity per item (key: id, or ref for quotes)
 *   singletons   settings, fuel, …     → one entity each
 *   order        the item order of each collection (so "newest first" survives a reload)
 *
 * The open quote draft (`job`) and view state (`ui`) stay in the browser: they belong to one person.
 * Imported by the API too, so keep this file free of '@/…' imports and of browser APIs.
 */
import type { StudioData } from './types'

export const COLLECTIONS = {
  clients: 'id',
  providers: 'id',
  refs: 'id',
  lists: 'id',
  sheets: 'id',
  deals: 'id',
  cards: 'id',
  depots: 'id',
  quotes: 'ref',
} as const
export type Collection = keyof typeof COLLECTIONS

export const SINGLETONS = ['settings', 'fuel', 'fleet', 'market', 'svcMarket', 'zoneKm', 'seq'] as const
export type Singleton = (typeof SINGLETONS)[number]

export const KINDS = [...(Object.keys(COLLECTIONS) as Collection[]), ...SINGLETONS, 'order'] as const
export type Kind = (typeof KINDS)[number]

export interface EntityRef {
  kind: Kind
  id: string
}
export interface Entity extends EntityRef {
  data: unknown
}
/** An entity as the server returns it. */
export interface StoredEntity extends Entity {
  version: number
  deleted: boolean
  updatedAt: string
}

export const ekey = (e: { kind: string; id: string }) => `${e.kind}/${e.id}`
const isCollection = (k: string): k is Collection => k in COLLECTIONS
type Item = Record<string, unknown>
const itemId = (k: Collection, x: Item) => String(x[COLLECTIONS[k]])

/** The dataset as entities (everything except the per-person `job` and `ui`). */
export function toEntities(d: StudioData): Entity[] {
  const out: Entity[] = SINGLETONS.map((k) => ({ kind: k, id: k, data: d[k] }))
  for (const k of Object.keys(COLLECTIONS) as Collection[]) {
    const items = d[k] as unknown as Item[]
    out.push({ kind: 'order', id: k, data: items.map((x) => itemId(k, x)) })
    for (const x of items) out.push({ kind: k, id: itemId(k, x), data: x })
  }
  return out
}

/**
 * Builds the dataset from stored entities. `base` supplies `job`, `ui` and any singleton the server
 * doesn't have yet; collections come only from the server (an empty collection stays empty).
 */
export function fromEntities(base: StudioData, rows: Entity[]): StudioData {
  const d = structuredClone(base) as unknown as Record<string, unknown>
  const live = rows.filter((r) => !(r as Partial<StoredEntity>).deleted)
  for (const r of live) if ((SINGLETONS as readonly string[]).includes(r.kind)) d[r.kind] = r.data
  for (const k of Object.keys(COLLECTIONS) as Collection[]) {
    const order = (live.find((r) => r.kind === 'order' && r.id === k)?.data as string[] | undefined) ?? []
    const items = live.filter((r) => r.kind === k).map((r) => r.data as Item)
    d[k] = sortByOrder(k, items, order)
  }
  return d as unknown as StudioData
}

function sortByOrder(k: Collection, items: Item[], order: string[]): Item[] {
  const pos = new Map(order.map((id, i) => [id, i]))
  return items
    .map((x, i) => ({ x, p: pos.get(itemId(k, x)) ?? order.length + i }))
    .sort((a, b) => a.p - b.p)
    .map((o) => o.x)
}

/** Applies one stored entity (from the server) to a dataset in place. */
export function applyEntity(d: StudioData, e: Entity & { deleted?: boolean }): void {
  const rec = d as unknown as Record<string, unknown>
  if (e.kind === 'order') {
    if (isCollection(e.id) && !e.deleted) rec[e.id] = sortByOrder(e.id, rec[e.id] as Item[], e.data as string[])
    return
  }
  if (!isCollection(e.kind)) {
    if (!e.deleted) rec[e.kind] = e.data
    return
  }
  const items = rec[e.kind] as Item[]
  const i = items.findIndex((x) => itemId(e.kind as Collection, x) === e.id)
  if (e.deleted) {
    if (i >= 0) items.splice(i, 1)
  } else if (i >= 0) items[i] = e.data as Item
  else items.unshift(e.data as Item)
}
