/** Negotiation storage over the pricing API: IATC staff routes for the studio, public routes for the client's link. */
import type { DealPacket } from '@/domain/types'
import type { DealApi } from '@/features/deals/deal-io'
import { ApiError, ok, type ApiClient } from './client'

const orNull = async <T>(p: Promise<T>) => {
  try {
    return await p
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null
    throw e
  }
}

export const staffDealApi = (c: ApiClient): DealApi => ({
  async save(packet) {
    await ok(c.staff.deals[':id'].$put({ param: { id: packet.id }, json: { packet } }))
  },
  load: async (id) => ((await orNull(ok(c.staff.deals[':id'].$get({ param: { id } }))))?.packet as DealPacket | undefined) ?? null,
})

export const publicDealApi = (c: ApiClient): DealApi => ({
  async save(packet) {
    await ok(c.public.deals[':id'].$put({ param: { id: packet.id }, json: { packet } }))
  },
  load: async (id) => ((await orNull(ok(c.public.deals[':id'].$get({ param: { id } }))))?.packet as DealPacket | undefined) ?? null,
})
