import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { CLASS_NAME, SERVICE } from '@/domain/catalog'
import { computeQuote, quoteRef } from '@/domain/pricing'
import { SEED_JOB, SEED_QUOTES, seedData, seedSheet } from '@/domain/seed'
import type { Job, RoadRoute, SavedQuote, StudioData } from '@/domain/types'
import { BRAND } from '@/lib/brand'

export function makeSaved(d: StudioData, job: Job, date: string, road?: RoadRoute | null): SavedQuote {
  const q = computeQuote(d, job, road)
  const sv = SERVICE[job.svc]
  return {
    ref: quoteRef(d, new Date(date + 'T12:00:00')),
    date,
    billName: q.client?.name ?? 'Walk-in',
    route: sv.tow ? `${job.from.name} → ${job.to.name}` : `${sv.name} at ${job.from.name}`,
    cls: job.cls,
    svc: job.svc,
    net: q.price.net,
    total: q.price.total,
    cost: q.cost.total,
    comm: q.comm,
    margin: q.margin,
    status: 'Quoted',
    job: structuredClone(job),
  }
}

function freshData(): StudioData {
  const d = seedData()
  for (const s of SEED_QUOTES) {
    const job = { ...SEED_JOB, ...s.job } as Job
    d.quotes.unshift({ ...makeSaved(d, job, s.date), status: s.status })
    d.seq++
  }
  return d
}

/** Fills fields added after a dataset was saved, so older exports and stored data keep working. */
export function normalise(d: StudioData): StudioData {
  const seed = seedData()
  for (const c of d.clients) if (c.addr === undefined) c.addr = seed.clients.find((x) => x.id === c.id && x.name === c.name)?.addr ?? null
  for (const p of d.providers) if (p.base === undefined) p.base = seed.providers.find((x) => x.id === p.id && x.name === p.name)?.base ?? null
  d.settings.website ??= ''
  // Datasets saved before the studio was branded keep working under the company's own name.
  if (d.settings.company === 'Your Recovery Co. LLC') Object.assign(d.settings, { company: BRAND.name, website: d.settings.website || BRAND.site })
  d.deals ??= []
  d.cards ??= []
  for (const sh of d.sheets ?? []) {
    sh.cross ??= 0
    sh.fleet ??= 'own'
    sh.mode ??= 'increase'
    sh.target ??= d.settings.target
    sh.opt ??= { sens: 'medium', avgCap: 15, ceiling: true }
    sh.backhaul ??= false
  }
  return d
}

interface Store {
  data: StudioData
  /** Apply a mutation to a copy of the data and commit it. */
  update: (fn: (d: StudioData) => void) => void
  reset: () => void
  replace: (d: StudioData) => void
}

export const useStudio = create<Store>()(
  persist(
    (set, get) => ({
      data: freshData(),
      update: (fn) => {
        const d = structuredClone(get().data)
        fn(d)
        set({ data: d })
      },
      reset: () => set({ data: freshData() }),
      replace: (d) => {
        const x = structuredClone(d)
        x.sheets ??= []
        x.ui = { ...x.ui, sheet: x.ui?.sheet ?? x.sheets[0]?.id ?? '' }
        set({ data: normalise(x) })
      },
    }),
    {
      name: 'recovery-pricing-studio',
      version: 5,
      migrate: (persisted, version) => {
        const s = persisted as { data: StudioData }
        if (s?.data) {
          // v1 → v2: route price-list sheets
          if (version < 2) {
            s.data.sheets ??= [seedSheet()]
            s.data.ui = { ...s.data.ui, sheet: s.data.sheets[0]?.id ?? '' }
          }
          // v2 → v3: company addresses, emirate crossing %, subcontracted sheets
          if (version < 5) normalise(s.data)
        }
        return s as unknown as Store
      },
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ data: s.data }),
    },
  ),
)

export const useData = () => useStudio((s) => s.data)
export const useUpdate = () => useStudio((s) => s.update)

export const describeClass = (id: keyof typeof CLASS_NAME) => CLASS_NAME[id]

let seq = 0
/** Unique enough for local ids, also when many are made in one millisecond (bulk imports). */
export const uid = (p: string) => `${p}${Date.now().toString(36)}${(seq++ % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 6)}`

/** Local date as YYYY-MM-DD (never toISOString, which is UTC). */
export function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
