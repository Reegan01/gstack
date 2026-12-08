# Client price-list negotiation

Clients who don't want to fill an Excel template get a link instead. In their browser they pick
each route on the map (pickup → drop-off), add their price per job if they have one, and send the
list back. The recovery company answers each route: agree, counter with a new price, or withdraw.
The list goes back and forth until every route has one price both sides accept. Then both sides
approve it, and the studio prints a rate agreement with signature and stamp blocks for the physical
contract.

## The flow

```
Company                                   Client (link, no login)
───────                                   ───────────────────────
1. New negotiation
   (empty, or seeded from a route
    price list at proposed prices)
2. Send to client ───── link ───────────▶ 3. Build the list on the map,
                                             price each route or "quote please",
                                             answer any seeded routes
4. Import reply  ◀───── reply link ────── Send
   Review every route with cost,
   margin at client price and the
   smart-pricing suggestion.
   Bulk: accept ≥ X% margin,
   counter the rest.
5. Send answers  ───── link ───────────▶ 6. Accept, counter or withdraw
                                             each answered route ... repeat ...
                                          7. Every route agreed: Approve
                                             (name, position, contact, authority box)
8. Import, Countersign ◀── reply link ─── Send approval
   → status AGREED
9. Final link ──────────────────────────▶ Client sees "Agreed by both sides"
10. Create accepted price list (quotes for this client now use the agreed prices)
11. Print agreement / download HTML + Excel schedule, sign and stamp two copies
```

Either side may approve first. The company can also **Preview as client** to walk the client's
side inside the studio; replies made there go straight back into the negotiation.

## Rules (src/domain/negotiation.ts)

Each route holds one **position** per side: `{ price, note, round }`.

| Route state | When |
|---|---|
| agreed | both positions have the same price |
| waiting for company | the company has no position yet, or the client moved later |
| waiting for client | the client has no position yet, or the company moved later |
| withdrawn | either side removed it (final; can be undone only before sending) |

- **Turns.** One side works at a time. A **round** is that side's batch of answers; *Send* closes it
  and passes the turn. A round can't be sent while any route still needs that side's answer.
- **Who may change what.** Each side changes only its own positions and removals. The client owns
  volumes and route notes. The company owns the title, validity, terms and "client may add routes".
- **Approval.** When every remaining route is agreed, each side approves. The approval records name,
  position, contact and time, plus the SHA-256 **fingerprint** of the canonical agreement: parties,
  TRNs, validity, VAT, payment terms, tolls, and every route (ref, both places with coordinates,
  vehicle, service, agreed price). Two approvals over the same fingerprint make the deal **agreed**.
  Any later change to a price, route or term voids the approvals.
- **Merge, not overwrite.** When a reply arrives, `merge()` takes only the other side's moves from it.
  Our positions, our removals, the route details and (for the company) the terms always come from our
  own copy. Round history must extend ours hash-for-hash. Approvals count only when their fingerprint
  matches the schedule we compute ourselves. Anything else is reported as ignored, so an edited link
  can't change the company's prices or forge the other side's approval.

## Transport

**Link mode (default, no backend).** The whole negotiation travels inside the link:
`https://your-app/page#deal=z.<deflate-raw + base64url JSON>`. A 13-route list is about 1.8 KB. The
`#fragment` never reaches a web server. The client's working copy is kept in their browser
(`localStorage`, key `rps-deal:<id>`), so they can close the tab and continue. Every send dialog
offers Copy, WhatsApp, Email and a `.json` file. Use the file for very long lists, because some
email apps cut links over ~2,000 characters.

**API mode.** Pass `dealApi` (for example `httpDealApi('https://api.example.com')`). Links then carry
only the 128-bit random deal id (`#deal-id=…`). Both sides load and save the latest version, and the
company gets **Check for reply** in place of pasting links. `server/deal-server.ts` is a reference
server (Bun, JSON files, no dependencies):

```bash
bun server/deal-server.ts                       # http://localhost:8787, data in ./deal-data
PORT=9000 DEAL_DATA=/var/lib/deals CORS_ORIGIN=https://app.example.com bun server/deal-server.ts
```

`GET /deals/:id` returns the latest packet. `PUT /deals/:id` takes `{ by, packet }`. The server keeps
every version, accepts a save only from the side whose turn it is, only if the stored round history
is unchanged, and only while the deal is open. The company may cancel at any time.

**Where clients open links.** Standalone, the studio page itself shows the client portal when the
address has `#deal=` or `#deal-id=`. Embedded, set `portalUrl` to a public route of your app and
render the portal there:

```tsx
<PricingStudio portalUrl="https://app.example.com/rates" dealApi={api} />   // staff app
<NegotiationPortal dealApi={api} mapsApiKey={key} />                          // public /rates page
// non-React: mountPortal(document.getElementById('rates')!, { dealApi })
```

The portal shows the client only the negotiation: no costs, margins, yards or other studio data.

## Data model

`StudioData.deals: Deal[]` (store version 4). A `Deal` is the shared `DealPacket` plus company-only
fields that never leave the studio: `clientId`, `sheetId` (the route price list whose fleet, bands,
target margin and smart-pricing settings cost the routes), `internalNotes`, `created`, `updated`.

```ts
DealPacket { v: 1, id, title, company {name, trn, contact}, client {name, trn, addr},
             from, to, terms {vat, payDays, tollsAtCost, message}, allowNew,
             turn: 'client'|'company', round, status: 'open'|'agreed'|'cancelled',
             rows: DealRow[], rounds: DealRound[], consents: Consent[] }
DealRow    { id, ref, from, to, cls, svc, jobs, notes, addedBy, client: Position|null,
             company: Position|null, removed: {by, reason, round}|null }
```

## Limits, stated plainly

- **A link is a key.** Whoever holds a link can open and answer that negotiation. Share it like a
  document, not a public URL. In API mode the deal id is 128 random bits. Put the company side of
  your backend behind your own login.
- **Each side's own copy is the source of truth.** In link mode nothing is stored centrally. If the
  client clears their browser before sending, unsent answers are lost; the last link they received
  still opens.
- **The electronic approval is a record, not a qualified e-signature.** It shows who approved which
  exact schedule and when, and the fingerprint lets either party check a printout against their
  copy. The binding contract is the printed agreement, signed and stamped by both parties.
- **Costs in the review use estimated road distance** (straight line × road factor), not Google-driven
  km. Treat the margin column as a guide; check close calls in the route planner.
