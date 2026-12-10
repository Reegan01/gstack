/**
 * IATC pricing API (Hono). Mount it in the existing IATC Workers API:
 *
 *   import { pricingApi } from './pricing/app'
 *   app.route('/pricing', pricingApi({ authenticate: (c) => myStaffSession(c) }))
 *
 * or deploy it on its own (api/src/worker.ts). The dashboard talks to it with Hono's typed client
 * (`hc<PricingApi>`), so a route or payload change here is a type error there.
 *
 *   /health                      GET    liveness + database check
 *   /staff/studio                GET    the dataset (?since= for changes only)
 *   /staff/studio/changes        POST   versioned upserts and deletes
 *   /staff/studio/import         POST   first load or restore of a whole dataset
 *   /staff/deals/:id             GET    a negotiation · PUT IATC's move
 *   /staff/deals/:id/history     GET    every stored version
 *   /staff/rate-requests         GET    list (?card=) · POST create
 *   /staff/rate-requests/:id     GET    sheet + provider's answers · PATCH status
 *   /public/deals/:id            GET    the client's view · PUT the client's move
 *   /public/rate-requests/:id    GET    the provider's sheet · PUT their answers (submit: true to send)
 *
 * /staff needs a signed-in IATC user (authenticate option, or Bearer STAFF_TOKEN). /public needs only
 * the 128-bit link id, which is what the client or provider received.
 */
import { zValidator } from '@hono/zod-validator'
import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { HTTPException } from 'hono/http-exception'
import { z, type ZodType } from 'zod'
import { neonDb, type Db } from './db'
import type { Store } from './store'
import { pgStore } from './repo'
import { capId, cardQuery, changesSchema, dealSaveSchema, importSchema, rateRequestSchema, replySaveSchema, sinceSchema, statusSchema } from './schemas'

export interface Bindings {
  /** Neon connection string (wrangler secret) */
  DATABASE_URL?: string
  /** Shared staff token for the standalone deployment (wrangler secret) */
  STAFF_TOKEN?: string
  /** Comma-separated origins allowed to call the API, e.g. "https://dashboard.iatc.ae,https://iatc.ae" */
  CORS_ORIGINS?: string
}
export interface Staff {
  id: string
  name?: string
}
export type ApiEnv = { Bindings: Bindings; Variables: { store: Store; staff: Staff } }

export interface PricingApiOptions {
  /** Storage per request, e.g. sqliteStore() for local runs. Wins over db. */
  store?: (c: Context<ApiEnv>) => Store
  /** Postgres per request (PGlite, another driver). Default: Neon over HTTP with env.DATABASE_URL. */
  db?: (c: Context<ApiEnv>) => Db
  /** Who is calling /staff routes; null rejects. Default: Bearer env.STAFF_TOKEN. */
  authenticate?: (c: Context<ApiEnv>) => Staff | null | Promise<Staff | null>
  /** Add CORS headers (default true). Turn off when the host app already does. */
  cors?: boolean
}

/** Validation errors as { error, issues } so the dashboard can show them. */
const valid = <T extends ZodType, K extends 'json' | 'query' | 'param'>(target: K, schema: T) =>
  zValidator(target, schema, (r, c) => {
    if (!r.success) return c.json({ error: 'Invalid request', issues: r.error.issues.slice(0, 10).map((i) => `${i.path.join('.')}: ${i.message}`) }, 400)
  })
const idParam = valid('param', z.object({ id: capId }))

async function sameSecret(a: string, b: string) {
  const enc = new TextEncoder()
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))])
  const u = new Uint8Array(x)
  const v = new Uint8Array(y)
  let diff = 0
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i]
  return diff === 0
}

/** Default staff check for the standalone deployment: Authorization: Bearer <STAFF_TOKEN>. */
export async function staffToken(c: Context<ApiEnv>): Promise<Staff | null> {
  const want = c.env?.STAFF_TOKEN
  const got = c.req.header('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  return want && got && (await sameSecret(got, want)) ? { id: 'staff' } : null
}

export function pricingApi(opts: PricingApiOptions = {}) {
  const authenticate = opts.authenticate ?? staffToken
  const requireStaff: MiddlewareHandler<ApiEnv> = async (c, next) => {
    const staff = await authenticate(c)
    if (!staff) throw new HTTPException(401, { message: c.env?.STAFF_TOKEN || opts.authenticate ? 'Sign in as IATC staff' : 'Staff sign-in is not configured (set STAFF_TOKEN)' })
    c.set('staff', staff)
    await next()
  }

  const staff = new Hono<ApiEnv>()
    .use(requireStaff)
    .use(bodyLimit({ maxSize: 8 * 1024 * 1024 }))
    .get('/studio', valid('query', sinceSchema), async (c) => c.json(await c.var.store.loadEntities(c.req.valid('query').since)))
    .post('/studio/changes', valid('json', changesSchema), async (c) => {
      const { upserts, deletes } = c.req.valid('json')
      return c.json(await c.var.store.applyChanges(upserts, deletes, c.var.staff.name ?? c.var.staff.id))
    })
    .post('/studio/import', valid('json', importSchema), async (c) => {
      const { rows, replace } = c.req.valid('json')
      const out = await c.var.store.importEntities(rows, replace, c.var.staff.name ?? c.var.staff.id)
      return out ? c.json({ rows: out }, 200) : c.json({ error: 'The dataset is not empty; pass replace to overwrite it' }, 409)
    })
    .get('/deals/:id', idParam, async (c) => {
      const p = await c.var.store.getDeal(c.req.valid('param').id)
      return p ? c.json({ packet: p }, 200) : c.json({ error: 'Unknown negotiation' }, 404)
    })
    .put('/deals/:id', idParam, valid('json', dealSaveSchema), async (c) => {
      const { packet } = c.req.valid('json')
      if (packet.id !== c.req.valid('param').id) return c.json({ error: 'Packet id does not match the link' }, 400)
      const r = await c.var.store.saveDeal('company', packet)
      return r.ok ? c.json(r, 200) : c.json({ error: r.error }, r.status)
    })
    .get('/deals/:id/history', idParam, async (c) => c.json({ history: await c.var.store.dealHistory(c.req.valid('param').id) }))
    .get('/rate-requests', valid('query', cardQuery), async (c) => c.json({ requests: await c.var.store.listRequests(c.req.valid('query').card) }))
    .post('/rate-requests', valid('json', rateRequestSchema), async (c) => {
      const s = await c.var.store.createRequest(c.req.valid('json'), c.var.staff.name ?? c.var.staff.id)
      return s ? c.json({ request: s }, 201) : c.json({ error: 'A sheet with this id already exists' }, 409)
    })
    .get('/rate-requests/:id', idParam, async (c) => {
      const r = await c.var.store.getRequest(c.req.valid('param').id)
      return r ? c.json(r, 200) : c.json({ error: 'Unknown rate request' }, 404)
    })
    .patch('/rate-requests/:id', idParam, valid('json', statusSchema), async (c) => {
      const r = await c.var.store.setRequestStatus(c.req.valid('param').id, c.req.valid('json').status)
      return r.ok ? c.json({ request: r.summary }, 200) : c.json({ error: r.error }, r.status)
    })

  const pub = new Hono<ApiEnv>()
    .use(bodyLimit({ maxSize: 2 * 1024 * 1024 }))
    .get('/deals/:id', idParam, async (c) => {
      const p = await c.var.store.getDeal(c.req.valid('param').id)
      return p ? c.json({ packet: p }, 200) : c.json({ error: 'This negotiation was not found' }, 404)
    })
    .put('/deals/:id', idParam, valid('json', dealSaveSchema), async (c) => {
      const { packet } = c.req.valid('json')
      if (packet.id !== c.req.valid('param').id) return c.json({ error: 'Packet id does not match the link' }, 400)
      const r = await c.var.store.saveDeal('client', packet)
      return r.ok ? c.json(r, 200) : c.json({ error: r.error }, r.status)
    })
    .get('/rate-requests/:id', idParam, async (c) => {
      const r = await c.var.store.getRequest(c.req.valid('param').id)
      if (!r || r.status === 'cancelled') return c.json({ error: 'This price sheet was not found or was withdrawn' }, 404)
      return c.json({ request: r.request, reply: r.reply, status: r.status }, 200)
    })
    .put('/rate-requests/:id', idParam, valid('json', replySaveSchema), async (c) => {
      const { reply, submit } = c.req.valid('json')
      const r = await c.var.store.saveReply(c.req.valid('param').id, reply, submit)
      return r.ok ? c.json({ status: r.status, reply: r.reply }, 200) : c.json({ error: r.error }, r.status)
    })

  const app = new Hono<ApiEnv>()
  if (opts.cors !== false)
    app.use(
      cors({
        origin: (origin, c: Context<ApiEnv>) => {
          const allowed = (c.env?.CORS_ORIGINS ?? '*').split(',').map((s) => s.trim())
          return allowed.includes('*') ? origin || '*' : allowed.includes(origin) ? origin : null
        },
        allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS'],
        allowHeaders: ['content-type', 'authorization'],
        maxAge: 600,
      }),
    )
  app.use(async (c, next) => {
    if (opts.store) c.set('store', opts.store(c))
    else if (opts.db) c.set('store', pgStore(opts.db(c)))
    else if (c.env?.DATABASE_URL) c.set('store', pgStore(neonDb(c.env.DATABASE_URL)))
    else throw new HTTPException(500, { message: 'DATABASE_URL is not set' })
    await next()
  })
  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
    console.error('pricing api', err)
    return c.json({ error: 'Server error' }, 500)
  })
  return app
    .get('/health', async (c) => {
      await c.var.store.ping()
      return c.json({ ok: true })
    })
    .route('/staff', staff)
    .route('/public', pub)
}

export type PricingApi = ReturnType<typeof pricingApi>
