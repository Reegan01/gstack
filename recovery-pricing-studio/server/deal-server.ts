/**
 * Reference backend for price-list negotiations (Bun, no dependencies).
 *
 *   bun server/deal-server.ts            # http://localhost:8787, data in ./deal-data
 *   PORT=9000 DEAL_DATA=/var/lib/deals CORS_ORIGIN=https://app.example.com bun server/deal-server.ts
 *
 * Routes (what httpDealApi(baseUrl) calls):
 *   GET /deals/:id   → latest packet, 404 when unknown
 *   PUT /deals/:id   ← { by: 'client' | 'company', packet }
 *
 * The deal id (128 random bits) is the capability: whoever holds the link can read and answer.
 * The server enforces turn order and keeps every version, so a party can never silently replace
 * an earlier round. Put it behind your own auth for the company side if you need more.
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const PORT = Number(process.env.PORT ?? 8787)
const DIR = process.env.DEAL_DATA ?? './deal-data'
const ORIGIN = process.env.CORS_ORIGIN ?? '*'
const MAX = 2_000_000

type Packet = { v: 1; id: string; round: number; turn: 'client' | 'company'; status: string; rows: unknown[]; rounds: { n: number; hash: string }[] }

await mkdir(DIR, { recursive: true })
const cors = { 'access-control-allow-origin': ORIGIN, 'access-control-allow-methods': 'GET, PUT, OPTIONS', 'access-control-allow-headers': 'content-type, authorization' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...cors } })
const fail = (status: number, msg: string) => new Response(msg, { status, headers: cors })
const dir = (id: string) => join(DIR, id)

async function latest(id: string): Promise<Packet | null> {
  try {
    const files = (await readdir(dir(id))).filter((f) => f.endsWith('.json')).sort()
    return files.length ? JSON.parse(await readFile(join(dir(id), files.at(-1)!), 'utf8')) : null
  } catch {
    return null
  }
}

Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url)
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
    const m = url.pathname.match(/^\/deals\/([A-Za-z0-9_-]{16,64})$/)
    if (!m) return fail(404, 'Not found')
    const id = m[1]
    if (req.method === 'GET') {
      const p = await latest(id)
      return p ? json(p) : fail(404, 'Unknown negotiation')
    }
    if (req.method !== 'PUT') return fail(405, 'Method not allowed')
    const text = await req.text()
    if (text.length > MAX) return fail(413, 'Too large')
    let body: { by?: string; packet?: Packet }
    try {
      body = JSON.parse(text)
    } catch {
      return fail(400, 'Invalid JSON')
    }
    const { by, packet } = body
    if ((by !== 'client' && by !== 'company') || packet?.v !== 1 || packet.id !== id || !Array.isArray(packet.rows)) return fail(400, 'Not a negotiation packet')
    const prev = await latest(id)
    if (!prev && by !== 'company') return fail(403, 'Only the company can open a negotiation')
    if (prev) {
      // Sharing the same link again is harmless.
      if (packet.round === prev.round && packet.status === prev.status && prev.turn !== by) return json({ ok: true, round: prev.round, unchanged: true })
      // The company may cancel at any time.
      const cancel = by === 'company' && packet.status === 'cancelled' && prev.status === 'open'
      if (prev.status !== 'open') return fail(409, 'This negotiation is closed')
      if (prev.turn !== by && !cancel) return fail(409, `It is the ${prev.turn}'s turn`)
      if (packet.round < prev.round) return fail(409, 'Older than the stored version')
      const kept = prev.rounds.every((r) => packet.rounds.some((x) => x.n === r.n && x.hash === r.hash))
      if (!kept) return fail(409, 'Round history does not match the stored version')
    }
    await mkdir(dir(id), { recursive: true })
    await writeFile(join(dir(id), `${String(packet.round).padStart(4, '0')}-${Date.now()}-${by}.json`), JSON.stringify(packet))
    return json({ ok: true, round: packet.round })
  },
})
console.log(`Deal server on http://localhost:${PORT} (data in ${DIR})`)
