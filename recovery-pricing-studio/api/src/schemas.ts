import { z } from 'zod'
import { KINDS } from '../../src/domain/entities'
import type { DealPacket } from '../../src/domain/types'
import type { GroupAnswer, RateAnswer, RateReply, RateRequest, RateRow } from '../../src/domain/rate-request'

/** Link ids are 128 random bits in base64url: the id itself is the permission to open the link. */
export const capId = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, 'Not a link id')
const nodeId = z.string().min(1).max(64)
const money = z.number().min(0).max(1_000_000)
const text = (max: number) => z.string().max(max)

/* ---------- Studio entities ---------- */

export const kind = z.enum(KINDS)
const entityId = z.string().min(1).max(128)
const data = z.unknown().refine((v) => v !== undefined, 'data is required')

export const changesSchema = z.object({
  upserts: z.array(z.object({ kind, id: entityId, version: z.number().int().min(0), data })).max(2000).default([]),
  deletes: z.array(z.object({ kind, id: entityId, version: z.number().int().min(1) })).max(2000).default([]),
})
export const importSchema = z.object({
  rows: z.array(z.object({ kind, id: entityId, data })).max(20_000),
  /** Wipe what's there first. Without it, importing into a non-empty dataset is refused. */
  replace: z.boolean().default(false),
})
export const sinceSchema = z.object({ since: z.iso.datetime({ offset: true }).optional() })

/* ---------- Negotiations ---------- */

export const dealPacketSchema = z.looseObject({
  v: z.literal(1),
  id: capId,
  round: z.number().int().min(0),
  turn: z.enum(['client', 'company']),
  status: z.enum(['open', 'agreed', 'cancelled']),
  rows: z.array(z.unknown()).max(2000),
  rounds: z.array(z.looseObject({ n: z.number().int(), hash: z.string().max(128) })).max(500),
})
/**
 * The packet is checked against the schema but stored exactly as sent (a stripped copy would lose
 * fields the browsers rely on), so the body is typed as the domain DealPacket rather than the schema.
 */
export const dealSaveSchema = z.object({
  packet: z.custom<DealPacket>((v) => dealPacketSchema.safeParse(v).success, 'Not a negotiation packet'),
})

/* ---------- Rate requests ---------- */

const rateRow = z.object({
  from: nodeId,
  to: nodeId,
  km: z.number().min(0).max(2000),
  suggest: money.nullable(),
  current: money.nullable(),
  currentOff: z.boolean().optional(),
})
export const rateRequestSchema = z.object({
  v: z.literal(1),
  id: capId,
  title: text(200),
  company: z.object({ name: text(200), website: text(200), contact: text(200) }),
  provider: z.object({ id: text(64), name: text(200) }),
  card: z.string().min(1).max(64),
  symmetric: z.boolean(),
  pickups: z.array(nodeId).min(1).max(200),
  rows: z.array(rateRow).min(1).max(5000),
  message: text(4000),
  showSuggest: z.boolean(),
  created: text(40),
})
const answer = z.object({ from: nodeId, to: nodeId, price: money.nullable(), off: z.boolean(), src: z.enum(['own', 'band', 'group', 'suggest', 'copy', 'paste']) })
const group = z.object({ from: nodeId, to: nodeId, price: money.nullable(), off: z.boolean() })
export const rateReplySchema = z.object({
  v: z.literal(1),
  answers: z.array(answer).max(10_000),
  groups: z.array(group).max(2000),
  note: text(4000),
  name: text(200),
  updated: text(40),
  submitted: text(40).nullable(),
})
export const replySaveSchema = z.object({ reply: rateReplySchema, submit: z.boolean().default(false) })
export const statusSchema = z.object({ status: z.enum(['open', 'submitted', 'accepted', 'cancelled']) })
export const cardQuery = z.object({ card: z.string().max(64).optional() })

/* The schemas and the domain types must describe the same objects. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const same = <T extends true>(..._: T[]) => {}
same<Same<z.infer<typeof rateRow>, RateRow>>()
same<Same<z.infer<typeof rateRequestSchema>, RateRequest>>()
same<Same<z.infer<typeof answer>, RateAnswer>>()
same<Same<z.infer<typeof group>, GroupAnswer>>()
same<Same<z.infer<typeof rateReplySchema>, RateReply>>()
