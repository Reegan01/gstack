# IATC Pricing Studio

The pricing workbench of IATC ([iatc.ae](https://iatc.ae)), UAE vehicle recovery. Sales builds route price lists for corporate clients on Google Maps, with every cost fact and the expected profit per route; dispatchers quote single jobs; rate cards cover service providers and referral partners. Plain styling, built to embed in the IATC dashboard (React + shadcn/ui). Runs on its own in the browser, or on the IATC pricing API (Hono on Cloudflare Workers, Neon Postgres) so the whole team shares one dataset: see [docs/API.md](docs/API.md).

Built with React 19, TypeScript, Vite, Tailwind v4, shadcn/ui (Radix) and `@vis.gl/react-google-maps`. API: Hono 5, Zod 4, `@neondatabase/serverless`, Wrangler.

## Run it

```bash
npm install
cp .env.example .env.local   # optional: add a Google Maps key
npm run dev                  # http://localhost:5173
npm run build                # static site in dist/, deployable anywhere
npm run build:lib            # embeddable package in dist-lib/ (pricing-studio.js + style.css)

npm run api:dev              # local pricing API on :8787 (SQLite file in ./.api-data, token "dev-token")
VITE_API_URL=http://localhost:8787 npm run dev   # studio on the API
bun test test/               # domain + API tests
```

Branding defaults to IATC / iatc.ae (`src/lib/brand.ts`); `VITE_BRAND_NAME` and `VITE_BRAND_SITE` override it for demos.

Google Maps is the planning surface: with a key, every pickup and drop-off comes from Google Places, every route is measured on Google roads (yard → pickup → drop → yard, with toll estimates) and drawn on the live map. Key order: the host app's `mapsApiKey` prop, then `VITE_GOOGLE_MAPS_API_KEY`, then a key pasted in **Fuel, market & settings**. Without a key the studio falls back to a drawn UAE map with estimated distances (straight line × road factor), so it never stops working.

## Embed it in your app

```tsx
import { PricingStudio } from './dist-lib/pricing-studio.js'   // React 19 is a peer dependency
import './dist-lib/style.css'

<PricingStudio
  mapsApiKey={GOOGLE_KEY}            // browser key, referrer-restricted
  initialData={savedFromYourBackend}  // optional
  onChange={(data) => save(data)}     // full dataset after every change
  storageKey={null}                   // null: no localStorage, your backend owns the data
  views={['route-planner', 'quote']}  // optional subset / order of sections
  header={false}                      // hide the studio title row
  theme="inherit"                     // follow the host's .dark class
  api={{ url: 'https://api.iatc.ae/pricing', headers: () => ({ authorization: `Bearer ${token}` }) }}  // optional: shared dataset on the IATC API
/>
```

Non-React hosts: `const s = mount(el, props); s.update({ view: 'quote' }); s.unmount()`. See `embed-demo.html` (run `npm run dev`, open `/embed-demo.html`).

- **No global CSS**: the embed stylesheet has no page-wide reset; a reset scoped to `.rps-root` and the studio's popovers replaces it, so the host page keeps its own look.
- **Theme with CSS variables** on `:root` or `.rps-root`: `--studio-font` (defaults to the host's font), `--primary`, `--radius`, `--border`, `--sign` (accent), `--good`, `--destructive`, and the rest of the shadcn tokens.
- **Responsive to its container, not the window**: layouts use container queries, so the studio fits a side panel or a full page.
- **IATC API**: with `api`, the dataset, negotiations and provider price sheets live in Neon behind the Hono API, read and written through Hono's typed client (`hc<PricingApi>`). Without it, everything stays in the browser. See [docs/API.md](docs/API.md).
- **Client and provider links**: pass `portalUrl` (a public page of your app) and render `<NegotiationPortal api={{ url }} />` (or `mountPortal(el)`) there; it opens client negotiation links and provider price-sheet links. Details in [docs/NEGOTIATION.md](docs/NEGOTIATION.md) and [docs/AREAS.md](docs/AREAS.md).
- Exports for your own code: `rowPrice`, `sheetSummary`, `optimise`, `retention`, `seedData`, `normalise`, `negotiation` (the rules engine), `encodePacket` / `decodePacket`, `agreementHtml`, `scheduleXlsx`, `rateRequests` (the price-sheet engine), `RateGrid`, `createApiClient`, `staffDealApi` / `publicDealApi`, `staffRates` / `publicRates`, `starterData`, `BRAND`, `type PricingApi`, and every data type.

### Google Cloud setup

Enable these APIs on one browser key and restrict it by HTTP referrer:

| API | Used for |
|---|---|
| Maps JavaScript API | Interactive map, markers, overlays, traffic layer |
| Places API (New) | Pickup / drop-off autocomplete, UAE-restricted, session tokens |
| Routes API | Driven km yard → pickup → drop → yard, traffic-aware time, toll estimate, zone-to-zone Route Matrix |
| Geocoding API | Names for pins dropped on the map |
| Maps Static API | Route image on the job sheet |

For production, create a Map ID (vector) and set `VITE_GOOGLE_MAPS_MAP_ID`; `DEMO_MAP_ID` is used otherwise.

### Google Maps components used

`APIProvider`, `Map`, `AdvancedMarker`, `Pin`, `InfoWindow`, `MapControl`, `Polyline` (tow leg and dashed empty legs), `Polygon` (pricing zones), `Circle` (roadside free radius), `StaticMap` + `createStaticMapsUrl` (job sheet), and the hooks `useMap`, `useMapsLibrary` (`places`, `routes`, `geocoding`), `useAdvancedMarkerRef`, `useApiLoadingStatus`.

## What's in the studio

| Section | What it does |
|---|---|
| **Route price lists** | The builder. Every pickup and drop-off is priced as one of the offline UAE areas, so the same trip can't be added twice (also when entered backwards or with a different pin in the same area). Plan routes on Google Maps (Places search, client and provider addresses, or click the map) and see each route's full cost build-up and profit before adding it. Costing & profit table per route: tow km and source, expected empty km and backhaul, diesel litres and AED, crew, wear, overhead, cost, market, client's current price, distance band, proposed price, change, profit per job now → new, margin, monthly profit, retention. KPIs, emirate-to-emirate matrix. Excel/CSV template out, client's filled list back in, proposal (Excel/CSV/cover email) and internal costing out. Accepted lists feed quotes automatically. |
| **Client negotiations** | For clients without Excel: send a link, the client picks each route on the map and prices it, the company agrees, counters or withdraws route by route (with cost, margin and the smart suggestion beside each), rounds go back and forth, both sides approve the same SHA-256-fingerprinted list, and the studio prints the rate agreement with signature and stamp blocks. Works with no backend (the list travels in the link) or on the IATC API, where the client's answers reach the dashboard by themselves. See [docs/NEGOTIATION.md](docs/NEGOTIATION.md). |
| **Area prices** | Provider price lists keyed by a fixed offline UAE place list (7 emirates, 19 cities and regions, 153 areas). Paste a list as the provider sent it (PDF text, email, WhatsApp) or open Excel/CSV; misread places are flagged and fixable. A second list updates prices pair by pair and reports every change. Coverage shows which trips have the provider's own price, a broader rule ("Dubai → Sharjah city"), or only an estimate, and exports the missing pairs as a sheet. **Ask for prices** sends the provider a phone-friendly price sheet, pre-filled with suggestions, where one price covers a whole city or emirate, "None" marks what they don't serve, and distance bands, ±% on the suggestions, paste-a-column and copy-another-pickup fill the rest; IATC reviews and accepts the answers into the card. See [docs/AREAS.md](docs/AREAS.md). |
| **Quote** | Service and vehicle class, pickup / drop-off search, dispatch yard, night / weekend / priority / basement, waiting, tolls, bill-to, own fleet or provider, referral partner. Shows the route, an itemised ticket with VAT, job economics (fuel, crew, wear, overhead or provider price, commission, margin vs target) and a market check. Save, copy, WhatsApp, Google Maps, job sheet. Saved-quote log with win rate and won margin. |
| **Price lists** | Standard retail, corporate sell lists and provider buy lists. Terms (validity, payment terms, adjustment %, rounding, fuel clause), per-class rate table vs market, a 10×10 zone matrix with agreed overrides coloured by market position or own-fleet margin, and a rate-card preview with copy / CSV export. |
| **Clients & partners** | Corporate clients on credit (company address, TRN, list, terms, limit, outstanding, available), service providers (truck base, coverage zones, buy list, response, rating), referral partners (% or fixed commission, jobs and commission owed from won quotes). |
| **Fuel & market** | Official UAE fuel prices by month (Dec 2026 diesel AED 4.24, Nov 4.75), fuel-clause monitor across all lists, own-fleet cost model, market reference ranges, settings, yards, Maps key and data backup. |

## Pricing model

`src/domain/pricing.ts` is pure and framework-free.

- **Distance**: manual km override → Google driven km → estimate.
- **Sell price**: zone-matrix lists charge the agreed zone-pair price; per-km lists charge call-out + (km − included km) × rate. Then service factor and handling fee, basement extraction, list adjustment or client discount, surcharges on the transport price, waiting, fuel-index adjustment, rounding. Tolls are passed through at cost; VAT on the price.
- **Fuel clause**: when official diesel moves more than the list's band from its base price, transport moves by `fuel share × change`.
- **Cost**: own fleet = (empty run + loaded + empty return) km × diesel L/100 km × price + crew hours + wear + overhead; provider = their area price card when it covers the vehicle class (own price, broader rule or labelled estimate), otherwise their buy list priced with the same engine. Referral commission is deducted before margin.
- **Market**: per-class call-out and per-km ranges (sample values; replace with your own survey).

Sample clients, partners, rates and market ranges are examples. Fuel prices for Nov and Dec 2026 are the published UAE rates.

## Route price-list algorithm

`src/domain/planner.ts` and `src/domain/optimizer.ts`, pure TypeScript.

**Cost per route (activity-based).** The truck starts at the nearest company yard, or at the provider's base when the list is subcontracted (then their agreed price is the cost). Distance is Google driven km (or a manual override, or an estimate). Cost = diesel (km × L/100 km × official price) + crew hours + wear per km + overhead + service handling. The empty return is costed as **expected** km: `return km × (1 − backhaul)`.

**Backhaul.** Pickups on the same list within 15 km of a route's drop-off arrive as a Poisson stream of `jobs per month ÷ 22` a day. Only about a quarter of the day is a usable window, so `P(return load) = 1 − e^(−rate × 0.25)`, capped at 50%.

**Emirates.** Each end is classified by emirate (from its address, else its zone). Routes between emirates can carry an extra increase, the proposal is grouped by emirate pair, and the planner shows an emirate-to-emirate price matrix.

**Three ways to price a list:**

1. *Raise current prices by distance*: current × (1 + band % + between-emirates %), never below the minimum margin.
2. *Cost plus expected margin*: cost ÷ (1 − margin) for every route.
3. *Smart: best expected profit*. For each route choose the price `p` that maximises
   `jobs × retention(x) × (p − cost)`, with `x` the increase on the current price (or on the market median for a new route).
   `retention(x)` is a logistic acceptance curve whose 50% point sits at +45% / +30% / +18% for low / medium / high client price sensitivity.
   The search runs over 0.5% steps up to the route's band cap, below the market high, and never under the minimum margin.
   One list-wide rule couples the routes: the job-weighted average increase stays under a limit. This is solved with a Lagrange multiplier λ (the cost of one dirham of added revenue), found by bisection. Increases go first where they add the most expected profit per dirham: loss-making routes rise and well-paid routes hold. Each route reports what set its price: best expected profit, band cap, market ceiling, list average cap or minimum margin.

On the sample list at medium sensitivity, smart pricing gives AED 16,834 expected monthly profit against AED 15,621 for flat band increases (+7.8%) with the same band caps and no list-average limit. The default 15% list-average limit gives AED 16,071 (+2.9%) while keeping the overall increase lower (+20.9% vs +21.6% revenue).
