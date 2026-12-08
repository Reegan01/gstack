# Recovery Pricing Studio

A pricing workbench for a UAE vehicle recovery company. Dispatchers quote jobs from A to B with a live map, and sales builds the rate cards that corporate clients, service providers and referral partners work from. No login: data lives in the browser (with JSON backup/restore).

Built with React 19, TypeScript, Vite, Tailwind v4, shadcn/ui (Radix) and `@vis.gl/react-google-maps`.

## Run it

```bash
npm install
cp .env.example .env.local   # optional: add a Google Maps key
npm run dev                  # http://localhost:5173
npm run build                # static site in dist/, deployable anywhere
```

Without a key the studio runs on a drawn UAE map with estimated road distances (straight line × road factor). With a key, it switches to Google for search, routing, traffic and tolls. The key can also be pasted in **Fuel & market → Settings** at runtime.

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
| **Quote** | Service and vehicle class, pickup / drop-off search, dispatch yard, night / weekend / priority / basement, waiting, tolls, bill-to, own fleet or provider, referral partner. Shows the route, an itemised ticket with VAT, job economics (fuel, crew, wear, overhead or provider price, commission, margin vs target) and a market check. Save, copy, WhatsApp, Google Maps, job sheet. Saved-quote log with win rate and won margin. |
| **Price lists** | Standard retail, corporate sell lists and provider buy lists. Terms (validity, payment terms, adjustment %, rounding, fuel clause), per-class rate table vs market, a 10×10 zone matrix with agreed overrides coloured by market position or own-fleet margin, and a rate-card preview with copy / CSV export. |
| **Clients & partners** | Corporate clients on credit (TRN, list, terms, limit, outstanding, available), service providers (coverage zones, buy list, response, rating), referral partners (% or fixed commission, jobs and commission owed from won quotes). |
| **Fuel & market** | Official UAE fuel prices by month (Dec 2026 diesel AED 4.24, Nov 4.75), fuel-clause monitor across all lists, own-fleet cost model, market reference ranges, settings, yards, Maps key and data backup. |

## Pricing model

`src/domain/pricing.ts` is pure and framework-free.

- **Distance**: manual km override → Google driven km → estimate.
- **Sell price**: zone-matrix lists charge the agreed zone-pair price; per-km lists charge call-out + (km − included km) × rate. Then service factor and handling fee, basement extraction, list adjustment or client discount, surcharges on the transport price, waiting, fuel-index adjustment, rounding. Tolls are passed through at cost; VAT on the price.
- **Fuel clause**: when official diesel moves more than the list's band from its base price, transport moves by `fuel share × change`.
- **Cost**: own fleet = (empty run + loaded + empty return) km × diesel L/100 km × price + crew hours + wear + overhead; provider = their buy list priced with the same engine. Referral commission is deducted before margin.
- **Market**: per-class call-out and per-km ranges (sample values; replace with your own survey).

Sample clients, partners, rates and market ranges are examples. Fuel prices for Nov and Dec 2026 are the published UAE rates.
