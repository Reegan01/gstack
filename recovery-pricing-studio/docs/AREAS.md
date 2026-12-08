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
5. Optional: "Use the estimates as prices" to close the card for now (marked "estimate").

The provider's jobs, subcontracted routes and quotes are costed from the card for the vehicle classes
it covers; other classes fall back to the provider's zone list.

## Limits

- Area centres are approximate and snapping is by distance to the nearest centre, not by official
  boundaries. A pin on a border can land in the neighbouring area; pick the place by name to override.
- The list covers the areas recovery jobs usually go to, not every community. Unlisted places fall to
  their city or region, which is still one consistent place.
- Estimate quality depends on the card: fewer than 3 priced pairs gives no estimate, and a model fitted
  to one base's radial list extrapolates poorly to trips far from that base.
