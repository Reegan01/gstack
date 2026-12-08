import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { CLASS_NAME, SERVICE } from '@/domain/catalog'
import { computeQuote, quoteRef } from '@/domain/pricing'
import { SEED_JOB, SEED_QUOTES, seedData } from '@/domain/seed'
import type { Job, RoadRoute, SavedQuote, StudioData } from '@/domain/types'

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
      replace: (d) => set({ data: d }),
    }),
    {
      name: 'recovery-pricing-studio',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ data: s.data }),
    },
  ),
)

export const useData = () => useStudio((s) => s.data)
export const useUpdate = () => useStudio((s) => s.update)

export const describeClass = (id: keyof typeof CLASS_NAME) => CLASS_NAME[id]

export const uid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`

/** Local date as YYYY-MM-DD (never toISOString, which is UTC). */
export function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
