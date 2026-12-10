/** Provider price sheets over the pricing API. */
import type { RateReply, RateRequest, RequestStatus } from '@/domain/rate-request'
import { ApiError, ok, type ApiClient } from './client'

export interface RateSummary {
  id: string
  provider: string
  title: string
  status: RequestStatus
  rows: number
  answers: number
  created: string
  updated: string
  submitted: string | null
}
export interface RateSheet {
  request: RateRequest
  reply: RateReply | null
  status: RequestStatus
}

/** IATC side. */
export const staffRates = (c: ApiClient) => ({
  list: async (card: string): Promise<RateSummary[]> => (await ok(c.staff['rate-requests'].$get({ query: { card } }))).requests,
  get: async (id: string): Promise<RateSheet> => {
    const r = await ok(c.staff['rate-requests'][':id'].$get({ param: { id } }))
    return { request: r.request, reply: r.reply, status: r.status }
  },
  create: async (req: RateRequest) => void (await ok(c.staff['rate-requests'].$post({ json: req }))),
  setStatus: async (id: string, status: RequestStatus) => void (await ok(c.staff['rate-requests'][':id'].$patch({ param: { id }, json: { status } }))),
})

/** Provider side (public link). */
export const publicRates = (c: ApiClient) => ({
  load: async (id: string): Promise<RateSheet | null> => {
    try {
      return await ok(c.public['rate-requests'][':id'].$get({ param: { id } }))
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null
      throw e
    }
  },
  save: async (id: string, reply: RateReply, submit: boolean) => ok(c.public['rate-requests'][':id'].$put({ param: { id }, json: { reply, submit } })),
})
