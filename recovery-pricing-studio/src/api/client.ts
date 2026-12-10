/**
 * The studio's side of the IATC pricing API: Hono's typed client over the API's own route types, so
 * a renamed route or changed payload in api/src/app.ts fails the dashboard build instead of production.
 */
import { hc } from 'hono/client'
import type { PricingApi } from '../../api/src/app'

export interface ApiConfig {
  /** Where pricingApi() is mounted, e.g. https://api.iatc.ae/pricing */
  url: string
  /** Auth headers for /staff routes, e.g. () => ({ authorization: `Bearer ${session.token}` }) */
  headers?: () => Record<string, string> | Promise<Record<string, string>>
  /** Custom fetch, e.g. one that sends the dashboard's session cookie */
  fetch?: typeof fetch
  /**
   * 'token': the studio asks for the staff token itself and keeps it in this browser (standalone page).
   * Leave unset inside the dashboard, which passes its own headers.
   */
  signIn?: 'token'
}

export const TOKEN_KEY = 'iatc-pricing-staff-token'
export const storedToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

export function createApiClient(cfg: ApiConfig) {
  const headers = async () => {
    const own = (await cfg.headers?.()) ?? {}
    const t = cfg.signIn === 'token' ? storedToken() : ''
    return t && !own.authorization ? { ...own, authorization: `Bearer ${t}` } : own
  }
  return hc<PricingApi>(cfg.url.replace(/\/$/, ''), { headers, ...(cfg.fetch ? { fetch: cfg.fetch } : {}) })
}
export type ApiClient = ReturnType<typeof createApiClient>

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** The JSON of a successful response; otherwise throws ApiError with the server's message. */
export async function ok<R extends { ok: boolean; status: number; json(): Promise<unknown> }>(p: Promise<R>) {
  let r: R
  try {
    r = await p
  } catch {
    throw new ApiError(0, 'Cannot reach the IATC server. Check the connection and try again.')
  }
  const j: unknown = await r.json().catch(() => ({}))
  if (!r.ok) throw new ApiError(r.status, j && typeof j === 'object' && 'error' in j ? String(j.error) : `Request failed (${r.status})`)
  return j as Exclude<Awaited<ReturnType<R['json']>>, { error: string }>
}
