import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { testClient } from 'hono/testing'
import { pricingApi } from '../api/src/app'
import { pgliteDb } from '../api/src/pglite'
import { pgStore } from '../api/src/repo'
import { sqliteStore } from '../api/src/sqlite'
import type { Store } from '../api/src/store'
import { toEntities } from '../src/domain/entities'
import type { RateRequest } from '../src/domain/rate-request'
import type { DealPacket } from '../src/domain/types'
import { seedData } from '../src/domain/seed'

const env = { STAFF_TOKEN: 'secret-token', CORS_ORIGINS: 'https://dashboard.iatc.ae' }
const auth = { headers: { authorization: 'Bearer secret-token' } }

/** JSON of a successful response, with the error shapes taken out of its type. */
async function ok<R extends { json(): Promise<unknown> }>(p: Promise<R>) {
  const j: unknown = await (await p).json()
  if (j && typeof j === 'object' && 'error' in j) throw new Error(String(j.error))
  return j as Exclude<Awaited<ReturnType<R['json']>>, { error: string }>
}

const id = (n: number) => `deal${String(n).padStart(18, '0')}`

/** Every test runs on both stores, so local SQLite and production Postgres keep the same behaviour. */
const BACKENDS: { name: string; open: () => Promise<{ store: Store; close: () => unknown }> }[] = [
  { name: 'Postgres (PGlite)', open: async () => { const db = await pgliteDb(); return { store: pgStore(db), close: () => db.close() } } },
  { name: 'SQLite', open: async () => { const s = sqliteStore(); return { store: s, close: () => s.close() } } },
]

for (const backend of BACKENDS) describe(backend.name, () => {
  let store: Store
  let close: () => unknown
  const app = pricingApi({ store: () => store })
  const api = testClient(app, env)
  beforeAll(async () => void ({ store, close } = await backend.open()))
  afterAll(() => close())

  describe('staff auth and CORS', () => {
    test('staff routes need the token; public and health do not', async () => {
      expect((await api.staff.studio.$get({ query: {} })).status).toBe(401)
      expect((await api.staff.studio.$get({ query: {} }, { headers: { authorization: 'Bearer wrong' } })).status).toBe(401)
      expect((await api.staff.studio.$get({ query: {} }, auth)).status).toBe(200)
      expect((await api.health.$get()).status).toBe(200)
    })
    test('only listed origins get CORS headers', async () => {
      const allowed = await app.request('/health', { headers: { origin: 'https://dashboard.iatc.ae' } }, env)
      expect(allowed.headers.get('access-control-allow-origin')).toBe('https://dashboard.iatc.ae')
      const no = await app.request('/health', { headers: { origin: 'https://evil.example' } }, env)
      expect(no.headers.get('access-control-allow-origin')).toBeNull()
    })
    test('a custom authenticate hook replaces the token', async () => {
      const own = testClient(pricingApi({ store: () => store, authenticate: (c) => (c.req.header('x-session') === 'ok' ? { id: 'u1', name: 'Reem' } : null) }), {})
      expect((await own.staff.studio.$get({ query: {} }, { headers: { 'x-session': 'ok' } })).status).toBe(200)
      expect((await own.staff.studio.$get({ query: {} })).status).toBe(401)
    })
  })

  describe('studio entities', () => {
    test('import once, then versioned changes with conflicts', async () => {
      const rows = toEntities(seedData())
      const imp = await api.staff.studio.import.$post({ json: { rows, replace: false } }, auth)
      expect(imp.status).toBe(200)
      expect((await api.staff.studio.import.$post({ json: { rows, replace: false } }, auth)).status).toBe(409)

      const all = await ok(api.staff.studio.$get({ query: {} }, auth))
      const client = all.rows.find((r) => r.kind === 'clients')!
      expect(client.version).toBe(1)

      // Two browsers edit the same client from version 1: the first wins, the second gets the stored row.
      const a = await ok(api.staff.studio.changes.$post({ json: { upserts: [{ kind: 'clients', id: client.id, version: 1, data: { ...(client.data as object), name: 'A' } }], deletes: [] } }, auth))
      expect(a.applied[0].version).toBe(2)
      const b = await ok(api.staff.studio.changes.$post({ json: { upserts: [{ kind: 'clients', id: client.id, version: 1, data: { ...(client.data as object), name: 'B' } }], deletes: [] } }, auth))
      expect(b.applied).toHaveLength(0)
      expect((b.conflicts[0].data as { name: string }).name).toBe('A')

      // New entity (version 0), delete, and the change feed.
      const since = all.now
      await api.staff.studio.changes.$post({ json: { upserts: [{ kind: 'cards', id: 'A9', version: 0, data: { id: 'A9' } }], deletes: [{ kind: 'clients', id: client.id, version: 2 }] } }, auth)
      const feed = await ok(api.staff.studio.$get({ query: { since } }, auth))
      expect(feed.rows.map((r) => `${r.kind}/${r.id}/${r.deleted}`).sort()).toEqual([`cards/A9/false`, `clients/${client.id}/true`])
      const live = await ok(api.staff.studio.$get({ query: {} }, auth))
      expect(live.rows.some((r) => r.id === client.id && r.kind === 'clients')).toBe(false)
    })
    test('bad payloads are refused with a reason', async () => {
      const r = await app.request('/staff/studio/changes', { method: 'POST', headers: { ...auth.headers, 'content-type': 'application/json' }, body: JSON.stringify({ upserts: [{ kind: 'nope', id: 'x', version: 0, data: 1 }] }) }, env)
      expect(r.status).toBe(400)
      expect(((await r.json()) as { issues: string[] }).issues[0]).toContain('kind')
    })
  })

  describe('negotiations', () => {
    // Only the fields the server checks; the rest of a real packet is stored untouched.
    const packet = (round: number, turn: 'client' | 'company', status = 'open', rounds = [{ n: 1, hash: 'h1' }]) =>
      ({ v: 1, id: id(1), round, turn, status, rows: [], rounds }) as unknown as DealPacket
    test('the server enforces who may move', async () => {
      // A client can't open a negotiation; IATC can.
      expect((await api.public.deals[':id'].$put({ param: { id: id(1) }, json: { packet: packet(1, 'client') } })).status).toBe(403)
      expect((await api.staff.deals[':id'].$put({ param: { id: id(1) }, json: { packet: packet(1, 'client') } }, auth)).status).toBe(200)
      // Not IATC's turn now.
      expect((await api.staff.deals[':id'].$put({ param: { id: id(1) }, json: { packet: packet(2, 'company') } }, auth)).status).toBe(409)
      // Client answers, keeping round 1's fingerprint.
      const answered = await api.public.deals[':id'].$put({ param: { id: id(1) }, json: { packet: packet(2, 'company', 'open', [{ n: 1, hash: 'h1' }, { n: 2, hash: 'h2' }]) } })
      expect(answered.status).toBe(200)
      // Rewriting history is refused.
      expect((await api.staff.deals[':id'].$put({ param: { id: id(1) }, json: { packet: packet(3, 'client', 'open', [{ n: 1, hash: 'x' }]) } }, auth)).status).toBe(409)
      const p = await ok(api.public.deals[':id'].$get({ param: { id: id(1) } }))
      expect('packet' in p && p.packet.round).toBe(2)
      const h = await ok(api.staff.deals[':id'].history.$get({ param: { id: id(1) } }, auth))
      expect(h.history.map((x) => x.by)).toEqual(['company', 'client'])
    })
  })

  describe('rate requests', () => {
    const req: RateRequest = {
      v: 1, id: id(7), title: 'Rates 2027', company: { name: 'IATC', website: 'iatc.ae', contact: '' }, provider: { id: 'p3', name: 'Al Quoz Towing' },
      card: 'A1', symmetric: true, pickups: ['al-quoz'], message: '', showSuggest: true, created: '2026-12-10',
      rows: [{ from: 'al-quoz', to: 'deira', km: 20, suggest: 130, current: null }, { from: 'al-quoz', to: 'jvc', km: 15, suggest: 110, current: 120 }],
    }
    const reply = { v: 1 as const, answers: [{ from: 'al-quoz', to: 'deira', price: 135, off: false, src: 'own' as const }], groups: [{ from: 'al-quoz', to: 'em:Fujairah', price: null, off: true }], note: '', name: 'Imran', updated: '', submitted: null }

    test('create, provider fills and submits, IATC accepts, sheet closes', async () => {
      expect((await api.staff['rate-requests'].$post({ json: req }, auth)).status).toBe(201)
      const open = await ok(api.public['rate-requests'][':id'].$get({ param: { id: req.id } }))
      expect('request' in open && open.request.rows).toHaveLength(2)

      expect((await api.public['rate-requests'][':id'].$put({ param: { id: req.id }, json: { reply, submit: false } })).status).toBe(200)
      const sent = await ok(api.public['rate-requests'][':id'].$put({ param: { id: req.id }, json: { reply, submit: true } }))
      expect('status' in sent && sent.status).toBe('submitted')

      const list = await ok(api.staff['rate-requests'].$get({ query: { card: 'A1' } }, auth))
      expect(list.requests[0]).toMatchObject({ status: 'submitted', rows: 2, answers: 2 })

      expect((await api.staff['rate-requests'][':id'].$patch({ param: { id: req.id }, json: { status: 'accepted' } }, auth)).status).toBe(200)
      expect((await api.public['rate-requests'][':id'].$put({ param: { id: req.id }, json: { reply, submit: true } })).status).toBe(409)
      expect((await api.staff['rate-requests'][':id'].$patch({ param: { id: req.id }, json: { status: 'open' } }, auth)).status).toBe(409)
    })
    test('unknown or withdrawn sheets are not shown', async () => {
      expect((await api.public['rate-requests'][':id'].$get({ param: { id: id(99) } })).status).toBe(404)
      expect((await api.public['rate-requests'][':id'].$get({ param: { id: 'short' } })).status).toBe(400)
    })
  })
})

test('SQLite keeps the data in its file across restarts', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(join(tmpdir(), 'iatc-sqlite-'))
  try {
    const file = join(dir, 'data', 'iatc.sqlite')
    const a = sqliteStore(file)
    await a.applyChanges([{ kind: 'clients', id: 'c1', version: 0, data: { name: 'Sahara' } }], [], 'staff')
    a.close()
    const b = sqliteStore(file)
    const { rows } = await b.loadEntities()
    expect(rows).toMatchObject([{ kind: 'clients', id: 'c1', version: 1, data: { name: 'Sahara' } }])
    b.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
