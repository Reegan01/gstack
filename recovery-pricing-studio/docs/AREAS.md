# Area prices: one place list for every route

## The problem it solves

Free-text or map-pin routes break a price list in four ways:

1. **Duplicates.** "Dubai Marina → Al Quoz", "Al Quoz → Marina" and two pins 300 m apart in JLT are the
   same job, but as text or coordinates they look like three routes with three prices.
2. **Mixed detail.** Providers price "Al Quoz → Sharjah" (a whole emirate), "Al Quoz → Al Barsha"
   (an area) and "inside Abu Dhabi" (a city). Without a hierarchy you can't tell which price applies to
   Al Quoz → Sharjah Industrial Area 12, or whether a trip inside Mussafah is covered.
3. **Spellings.** "DIP 1 & 2", "Dubai Investments Park", "JVC (Jumeirah Village Circle)",
   "Al Qudra / Al Qudra Lake" each have to land on one place.
4. **Gaps and conflicts.** A provider who only starts from Al Quoz sends 30 destinations, misses others,
   then sends a second list that overlaps the first with different prices.

UAE places are constant, so the studio ships a fixed offline place list and prices **between places,
not between addresses**.

## The place list (`src/domain/gazetteer.ts`)

```
Emirate (7)  →  City / region (19)  →  Area (153)
Dubai           Dubai city              Al Quoz, Al Barsha, JVC, DIP, Jebel Ali, Al Qudra, …
                Hatta
Abu Dhabi       Abu Dhabi city          Mussafah, ICAD, Khalifa City, Yas, …
                Al Ain, Al Dhafra
Sharjah         Sharjah city            Industrial Area, Al Sajaa, Al Nahda, …
                Central (Al Dhaid), East coast (Khor Fakkan, Kalba)
…
```

Each area has a centre, aliases and an "industrial hub" flag. Any address or map pin becomes a place:
the nearest area centre within 6 km (18 km outside cities), else its city / region. That is the
place a route is priced and de-duplicated by.

Text from a provider list resolves in order: exact alias → bracketed alias ("JVC (Jumeirah Village
Circle)") → every slash part naming the same place → the longest known name inside the text, keeping
the leftover words as a note ("Deira (from Al Qudra Lake)" → Deira, note "from Al Qudra Lake"). A bare
emirate ("Sharjah") is read as its main city and flagged as an assumption for you to confirm.

## One route, one price

A route's identity is `{place A, place B} + vehicle class + service`, unordered. Everywhere a route is
added (route builder, imported client sheet, negotiation link, client portal) a second entry with the
same identity is refused with "R007 already covers Dubai Marina ↔ Al Quoz", and an imported sheet
merges repeats into the first row (jobs added, notes joined). Older lists that already contain repeats
show a **Repeated routes** panel with one-click merge.

## Rate cards with rules at any level (`src/domain/area-rates.ts`)

A provider's card holds rules between any two nodes of the tree: area ↔ area, area ↔ city,
"within Abu Dhabi city" (city ↔ same city), emirate ↔ emirate. A trip uses the **most specific**
matching rule (sum of both sides' depth); on a tie the newest rule wins. Cards marked "same price both
directions" match reversed trips too. A rule's pair is unique on the card: a second list replaces the
price and the change is reported (old → new).

Pairs with no matching rule get an **estimate** from a model fitted to that card's own prices:

```
price ≈ a + b × loaded km + c × empty km from the provider's base
```

On the two sample lists from an Al Quoz provider (107 lines, 101 unique pairs) the fit is
AED 88 + 2.48/km loaded + 0.88/km empty, explaining 93% of the variation with a typical error of ±8%.
Estimates are always labelled as estimates and never replace a price the provider gave.

## Workflow for a provider with gaps

1. **Area prices → New rate card**, link it to the provider, paste their list (or open the file).
   "Starting Location: Al Quoz" sets the base; lines with only a destination repeat the pickup above.
2. Check flagged rows (assumed emirate = city, partial reads), fix any place with the picker, add.
3. **Coverage**: pick the pickups (base, every pickup on the card, or every area of an emirate) and the
   drop-off emirates. You see own price / broader rule / estimate / no price for every pair.
4. **Ask provider for N prices**: an Excel sheet of the missing pairs with distance and our estimate,
   plus an empty "Your price" column. When it comes back, open it in step 1: only filled rows are read.
5. Or **Ask for prices** (below): a link instead of a spreadsheet, for providers who never open Excel.
6. Optional: "Use the estimates as prices" to close the card for now (marked "estimate").

The provider's jobs, subcontracted routes and quotes are costed from the card for the vehicle classes
it covers; other classes fall back to the provider's zone list.

## Price sheets for providers who won't type 150 prices (`src/domain/rate-request.ts`)

One- or two-person providers skip anything that looks like a form. **Area prices → Ask <provider> for
prices** sends them one link with every trip already listed and a suggested price on each, so they only
fix what's wrong.

**Composing.** Pick the pickups (their base by default), the drop-off emirates, area or city level, and
"only trips without their own price". Each row carries the distance, their current price if the card
has one, and otherwise a suggestion (a broader rule on the card, or the card's fitted estimate).
Suggestions can be hidden if you'd rather not anchor them.

**Filling it in (phone first).**

| Tool | What it does |
|---|---|
| One price per city / emirate | "120" against *Dubai (city)* answers all 52 Dubai areas at once; an area's own price still wins |
| None | "We don't go there" for a whole city or emirate, or a single row (the ⊘ button) |
| Use suggestions ±% | takes the suggested price, 10% up or down, for every row still empty |
| Distance bands | e.g. up to 10 km 80, 25 km 110, 50 km 160, 100 km 260, then 2.5 per km |
| Select & act | tick rows (shift-click for a range), then set a price, +20 / −10%, not served, or clear |
| Paste a column | a column from Excel or lines from WhatsApp fill rows in order; `x`, `-`, `no`, `n/a` mean not served |
| Copy another pickup | same destinations, + an amount |
| Undo, Next empty, Check | 30 steps of undo; jump to the next empty row; soft warnings for a price far from the usual one (1200 for 120) and a farther trip cheaper than a nearer one |

Every answer records how it was made (own, group, band, suggestion, paste, copy). The draft is kept on
the provider's phone and, with the API, saved to the server as they go; they can keep changing prices
after sending until IATC accepts them. Sending with empty rows asks first, and IATC can ask again for
just those.

**Reviewing.** IATC sees new / changed / same / not served per row and ticks what to take. A city or
emirate answer becomes **one broader rule** on the card, not 50 area rules, and area answers that only
repeat their group's price are dropped. Changed prices replace the old ones pair by pair. **Fill in here
(on a call)** opens the same grid for IATC staff, for providers who would rather read prices out.

**Not served.** A rule can say the provider doesn't serve a pair. Coverage counts it separately (it is
not a gap), quotes and price lists never send that job to them by default: the planner costs the route
on IATC's own fleet and says why. A dispatcher can still pick them by hand; the quote is labelled "they
don't serve this area pair".

**Without the API** the sheet travels in the link (`#rates=…`, about 2.4 KB for 136 trips) and the
provider sends back a short reply link (`#rates-reply=…`, a few hundred characters) that IATC pastes under
the sheet. **With the API** the link carries only an id (`#rates-id=…`), answers arrive on their own,
and the sheet moves `open → submitted → accepted` (or withdrawn), after which the link is read-only.

## Limits

- Area centres are approximate and snapping is by distance to the nearest centre, not by official
  boundaries. A pin on a border can land in the neighbouring area; pick the place by name to override.
- The list covers the areas recovery jobs usually go to, not every community. Unlisted places fall to
  their city or region, which is still one consistent place.
- Estimate quality depends on the card: fewer than 3 priced pairs gives no estimate, and a model fitted
  to one base's radial list extrapolates poorly to trips far from that base.
