/**
 * Negotiation packets as text that fits in a link: JSON → deflate-raw → base64url.
 * Prefix "z." marks compressed text, "j." plain base64url JSON (browsers without CompressionStream).
 */
import type { DealPacket } from '@/domain/types'

const b64url = (bytes: Uint8Array) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const unb64url = (t: string) => {
  const s = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(out).arrayBuffer())
}

/** Any JSON value as link-safe text (compressed when the browser can). */
export async function encodeJson(value: unknown): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(value))
  if (typeof CompressionStream === 'function') return `z.${b64url(await pipe(raw, new CompressionStream('deflate-raw')))}`
  return `j.${b64url(raw)}`
}

export async function decodeJson<T>(code: string): Promise<T> {
  const t = code.trim()
  let json: string
  try {
    if (t.startsWith('z.')) json = new TextDecoder().decode(await pipe(unb64url(t.slice(2)), new DecompressionStream('deflate-raw')))
    else if (t.startsWith('j.')) json = new TextDecoder().decode(unb64url(t.slice(2)))
    else if (t.startsWith('{')) json = t
    else throw new Error('format')
    return JSON.parse(json) as T
  } catch {
    throw new Error('This link or file is damaged or incomplete')
  }
}

export const encodePacket = (p: DealPacket) => encodeJson(p)

export async function decodePacket(code: string): Promise<DealPacket> {
  const p = await decodeJson<DealPacket>(code)
  if (p?.v !== 1 || !p.id || !Array.isArray(p.rows)) throw new Error('This is not a price-list negotiation')
  return p
}

/** Pulls a packet code out of whatever was pasted: a full link, a hash, or the bare code. */
export function codeFromText(text: string): { code?: string; id?: string } {
  const t = text.trim()
  const m = t.match(/[#&?]deal=([A-Za-z0-9._-]+)/)
  if (m) return { code: m[1] }
  const i = t.match(/[#&?]deal-id=([A-Za-z0-9_-]+)/)
  if (i) return { id: i[1] }
  if (/^[zj]\.[A-Za-z0-9_-]+$/.test(t) || t.startsWith('{')) return { code: t }
  return {}
}

export const portalLink = (base: string, code: string) => `${base.split('#')[0]}#deal=${code}`
export const portalIdLink = (base: string, id: string) => `${base.split('#')[0]}#deal-id=${id}`

/** 128-bit random id: in API mode the id is the capability to open the deal, so it must be unguessable. */
export function dealId(): string {
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  return b64url(b)
}

/* ---------- Provider price sheets ---------- */

/** #rates=<code> carries the whole sheet; #rates-id=<id> only its id (API mode). */
export const ratesLink = (base: string, code: string) => `${base.split('#')[0]}#rates=${code}`
export const ratesIdLink = (base: string, id: string) => `${base.split('#')[0]}#rates-id=${id}`
/** The provider's answers coming back without a server: #rates-reply=<code> */
export const ratesReplyLink = (base: string, code: string) => `${base.split('#')[0]}#rates-reply=${code}`

export function ratesFromText(text: string): { code?: string; id?: string; reply?: string } {
  const t = text.trim()
  const r = t.match(/[#&?]rates-reply=([A-Za-z0-9._-]+)/)
  if (r) return { reply: r[1] }
  const m = t.match(/[#&?]rates=([A-Za-z0-9._-]+)/)
  if (m) return { code: m[1] }
  const i = t.match(/[#&?]rates-id=([A-Za-z0-9_-]+)/)
  return i ? { id: i[1] } : {}
}
