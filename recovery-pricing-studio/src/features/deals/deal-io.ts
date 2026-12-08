import * as React from 'react'
import { merge, toPacket } from '@/domain/negotiation'
import type { Deal, DealPacket, Party } from '@/domain/types'
import { codeFromText, decodePacket, encodePacket, portalIdLink, portalLink } from '@/lib/packet'

/**
 * Optional backend for negotiations. Without one, every hand-over travels inside the link itself
 * (or a .json file); with one, links carry only the deal id and both sides load and save here.
 */
export interface DealApi {
  /** Store the packet as the latest state; `by` is the side that just moved. */
  save: (packet: DealPacket, by: Party) => Promise<void>
  /** Latest stored packet, or null when the id is unknown. */
  load: (id: string) => Promise<DealPacket | null>
}

/** Adapter for the reference server in server/deal-server.ts (or anything with the same two routes). */
export function httpDealApi(baseUrl: string, headers: Record<string, string> = {}): DealApi {
  const u = (id: string) => `${baseUrl.replace(/\/$/, '')}/deals/${encodeURIComponent(id)}`
  return {
    async save(packet, by) {
      const r = await fetch(u(packet.id), { method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ by, packet }) })
      if (!r.ok) throw new Error((await r.text()) || `Saving failed (${r.status})`)
    },
    async load(id) {
      const r = await fetch(u(id), { headers })
      if (r.status === 404) return null
      if (!r.ok) throw new Error(`Loading failed (${r.status})`)
      return (await r.json()) as DealPacket
    },
  }
}

export interface DealsConfig {
  /** Page that shows the client portal; links are this URL plus #deal=… Default: the current page. */
  portalUrl?: string
  api?: DealApi
}
export const DealsContext = React.createContext<DealsConfig>({})
export const useDealsConfig = () => React.useContext(DealsContext)

const here = () => (typeof location === 'undefined' ? '' : location.href)

/** The link that hands the packet to the other side (saving it first in API mode). */
export async function handOver(packet: DealPacket, by: Party, cfg: DealsConfig): Promise<string> {
  const base = cfg.portalUrl ?? here()
  if (cfg.api) {
    await cfg.api.save(packet, by)
    return portalIdLink(base, packet.id)
  }
  return portalLink(base, await encodePacket(packet))
}

/** Packet from pasted text (a link or code) or from the API when the text holds only an id. */
export async function packetFromText(text: string, cfg: DealsConfig): Promise<DealPacket> {
  const { code, id } = codeFromText(text)
  if (code) return decodePacket(code)
  if (id) {
    if (!cfg.api) throw new Error('This link needs the negotiation server, which is not configured here')
    const p = await cfg.api.load(id)
    if (!p) throw new Error('This negotiation was not found')
    return p
  }
  throw new Error('Paste the whole link you received')
}

export const packetFile = (p: DealPacket) => ({
  filename: `${p.title.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'price-list'}-round-${p.round}.json`,
  data: new Blob([JSON.stringify(p, null, 1)], { type: 'application/json' }),
})

/* ---------- Client copy kept in their own browser ---------- */

const key = (id: string) => `rps-deal:${id}`

export function loadClientCopy(id: string): DealPacket | null {
  try {
    const t = localStorage.getItem(key(id))
    return t ? (JSON.parse(t) as DealPacket) : null
  } catch {
    return null
  }
}
export function saveClientCopy(p: DealPacket) {
  try {
    localStorage.setItem(key(p.id), JSON.stringify(p))
  } catch {
    // storage full or blocked: the link still carries everything
  }
}

/** Company side: fold the client's packet into our deal. */
export async function receive(local: Deal, incoming: DealPacket) {
  const res = await merge(local, incoming, 'company')
  res.deal.updated = new Date().toISOString()
  return res
}

export { toPacket }
