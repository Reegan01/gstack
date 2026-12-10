# IATC pricing API (Hono on Cloudflare Workers, Neon Postgres)

The studio works with no backend (everything in the browser, links carry their whole content). With
the API, the dataset lives in Neon and is shared by everyone at IATC, client negotiations and provider
price sheets go through the server, and links carry only a 128-bit id.

```
dashboard (React + shadcn)  ──hc<PricingApi>──▶  Hono app on Workers  ──HTTP──▶  Neon Postgres
client / provider link page ──/public/*──────▶   (api/src/app.ts)
```

## Mount it in the IATC Workers API

`pricingApi()` returns a Hono sub-app. Mount it under any path in the existing API and plug in the
staff session you already have:

```ts
// api/index.ts of the IATC Workers API
import { Hono } from 'hono'
import { pricingApi } from 'recovery-pricing-studio/api/src/app'   // or copy api/src into your repo

const app = new Hono<{ Bindings: Env }>()
app.route('/pricing', pricingApi({
  authenticate: async (c) => {
    const user = await getStaffSession(c)             // your auth: cookie, JWT, Cloudflare Access…
    return user ? { id: user.id, name: user.name } : null
  },
  cors: false,                                          // the host app already sends CORS headers
}))
export default app
```

| Option | Default | Meaning |
|---|---|---|
| `authenticate(c)` | `Authorization: Bearer <STAFF_TOKEN>` | Who is calling `/staff/*`. Return `null` to reject (401). The id is stored as `updated_by` on every change. |
| `store(c)` | — | Any `Store` (`api/src/store.ts`), e.g. `sqliteStore(file)` for local runs. Wins over `db`. |
| `db(c)` | Neon over HTTP with `env.DATABASE_URL` | Any Postgres with `query(text, params)` and `batch([...])` (tests use PGlite). |
| `cors` | `true` | CORS from `env.CORS_ORIGINS` (comma-separated). |

Or deploy it on its own: `api/src/worker.ts` is a complete Worker (`npm run api:deploy`).

## The dashboard consumes it with Hono's typed client

```tsx
import { PricingStudio, createApiClient, staffRates, type PricingApi } from 'recovery-pricing-studio'

// Bearer from your existing sign-in, or let the studio ask for STAFF_TOKEN (signIn: 'token')
<PricingStudio api={{ url: 'https://api.iatc.ae/pricing', headers: () => ({ authorization: `Bearer ${session.token}` }) }} />

// Your own screens, same types end to end:
const client = createApiClient({ url: 'https://api.iatc.ae/pricing' })   // hc<PricingApi>
const res = await client.staff['rate-requests'].$get({ query: { card: cardId } })
```

`PricingApi` is `typeof` the Hono app, so a changed route or payload in `api/src` is a TypeScript
error in the dashboard. The public link page needs no sign-in:

```tsx
<NegotiationPortal api={{ url: 'https://api.iatc.ae/pricing' }} />   // renders #deal-id= and #rates-id= links
```

Standalone (this repo's `npm run dev`): set `VITE_API_URL` in `.env.local` and the studio asks for the
staff token once (kept in `localStorage`).

## Set up Neon and deploy

```bash
# 1. Neon: create a project, copy the pooled connection string (sslmode=require)
DATABASE_URL='postgres://…' npm run api:migrate        # applies api/migrations/*.sql once each

# 2. Worker secrets (never in wrangler.jsonc or the repo)
npx wrangler secret put DATABASE_URL
npx wrangler secret put STAFF_TOKEN                     # only without your own authenticate()

# 3. Allowed origins: vars.CORS_ORIGINS in wrangler.jsonc, then
npm run api:check                                       # bundle dry run (≈640 KiB, 160 KiB gzip)
npm run api:deploy
```

The first staff user to open the studio on an empty database chooses a clean start (settings, fuel,
yards, standard rates) or uploading the data already in their browser.

## Run it locally (SQLite, no Cloudflare or Neon)

```bash
npm install
npm run api:dev                                   # http://localhost:8787 · SQLite file ./.api-data/iatc.sqlite · token "dev-token"
VITE_API_URL=http://localhost:8787 npm run dev    # studio against it: http://localhost:5173, sign in with dev-token
```

Needs [Bun](https://bun.sh) 1.2+ for the API (SQLite is built into Bun; nothing else to install).
Delete `./.api-data` to start over. Other local databases:

```bash
API_DB=pglite npm run api:dev                     # Postgres in-process, ./.api-data/pglite: the same SQL as Neon
DATABASE_URL='postgres://…' npm run api:dev       # a real Neon database
```

Storage sits behind one interface (`Store` in `api/src/store.ts`) with two implementations:
`pgStore` (Neon and PGlite, `api/src/repo.ts`) and `sqliteStore` (`api/src/sqlite.ts`, Bun only, never
bundled into the Worker). The rules for what may be saved (turns, sheet status moves) are shared, and
`bun test test/` runs the whole API suite on both, so local SQLite behaves like production.
Use SQLite for local work and demos; deploy on Neon. Workers can't open a SQLite file; Cloudflare D1 is
SQLite-based and could get a third `Store` later if you ever want it.

## Routes

| Route | | |
|---|---|---|
| `/health` | GET | liveness and database check |
| `/staff/studio` | GET | the dataset; `?since=` returns only changes |
| `/staff/studio/changes` | POST | versioned upserts and deletes |
| `/staff/studio/import` | POST | first load or restore of a whole dataset |
| `/staff/deals/:id` | GET, PUT | a negotiation; IATC's move |
| `/staff/deals/:id/history` | GET | every stored version |
| `/staff/rate-requests` | GET, POST | price sheets (`?card=`); send a new one |
| `/staff/rate-requests/:id` | GET, PATCH | sheet with the provider's answers; accept or withdraw |
| `/public/deals/:id` | GET, PUT | the client's view; the client's move |
| `/public/rate-requests/:id` | GET, PUT | the provider's sheet; their answers (`submit: true` sends) |

Errors are JSON `{ error, issues? }`; validation failures are 400 with the first 10 issues. Bodies are
capped at 8 MB (staff) and 2 MB (public).

## How saving works

- **One row per object.** Clients, providers, price lists, rate cards, sheets, negotiations and quotes
  are stored one per row in `studio_entities` (`kind`, `id`, `data jsonb`, `version`); settings, fuel,
  fleet and market are single rows. The open quote draft and view state stay in the browser.
- **Optimistic concurrency.** Each save carries the version it was based on. If someone else saved
  first, their version is kept, the studio replaces ours and says so in a toast. Nothing merges
  silently.
- **Listening.** Every 30 s and when the tab regains focus, the studio pulls objects changed since its
  last pull, except ones with unsaved local edits. Negotiations waiting on the client are checked on
  the same schedule, so a client's answer shows up without pasting links.
- **Offline.** Edits stay in the browser and are retried with back-off; the header shows the state.
- **Turn rules on the server.** A negotiation save is refused unless it is that side's turn, the stored
  round history is unchanged, and the deal is open. Only staff can open one. Every version is kept in
  `shared_deal_history`.
- **Price sheets.** `rate_requests` moves `open → submitted → accepted`, or `cancelled`. Providers can
  change their answers until IATC accepts them; after that the link is read-only.

## Limits

- Conflicts are per object: two people editing different routes of the same price list at the same
  moment collide, and the later save is replaced by the earlier one (with a toast).
- Quote numbers come from one shared counter. Two people saving a quote within the same few seconds
  read the same number; the second save is renumbered to the next free number (with a toast), so no
  quote is lost, but a number shown on screen before saving can change.
- Changes from other users arrive within 30 s, not instantly (no WebSocket).
- `STAFF_TOKEN` is one shared secret. For named users and audit trails, pass `authenticate`.
