import type { RateReply, RateRequest, RequestStatus } from './rate-request'
export type ClassId = 'car' | 'suv' | 'lux' | 'moto' | 'lcv' | 'hvy'
export type ServiceId = 'flat' | 'lift' | 'acc' | 'desert' | 'winch' | 'jump' | 'tyre' | 'fuel' | 'lock'
export type ZoneId = 'DXC' | 'DXS' | 'SHJ' | 'AJU' | 'RAK' | 'FUJ' | 'AUH' | 'MUS' | 'AAN' | 'DHF'

export interface LatLng {
  lat: number
  lng: number
}

/** A pickup / drop-off point. `placeId` is set when it came from Google Places. */
export interface Loc extends LatLng {
  id?: string
  name: string
  area: string
  zone: ZoneId
  placeId?: string
  /** Pricing node in the offline place tree (src/domain/gazetteer.ts); derived from the point when absent */
  node?: string
}

export interface Rate {
  on: boolean
  /** Call-out & hook-up fee, AED */
  base: number
  /** Kilometres included in the call-out */
  incl: number
  /** AED per km beyond the included distance */
  km: number
  /** AED per waiting hour */
  wait: number
}

export type ListKind = 'std' | 'client' | 'provider'
export type ListBasis = 'zone' | 'km'

export interface PriceList {
  id: string
  name: string
  kind: ListKind
  /** Client id for `client` lists, provider id for `provider` lists */
  party: string | null
  basis: ListBasis
  from: string
  to: string
  /** Payment terms in days, 0 = cash */
  terms: number
  /** Adjustment vs. the rate table, % (negative = discount) */
  adj: number
  /** Round final prices to this step, AED */
  round: number
  /** Diesel AED/L the list was agreed at; null = no fuel clause */
  bd: number | null
  /** Fuel clause trigger band, % change in diesel */
  clause: number
  /** Share of price that is fuel, % (used to size the adjustment) */
  share: number
  notes: string
  rates: Record<ClassId, Rate>
  /** Manual zone-to-zone overrides: ov[class]["DXC>AUH"] = AED */
  ov: Partial<Record<ClassId, Record<string, number>>>
}

export interface Client {
  id: string
  name: string
  trn: string
  list: string
  /** Extra discount when the client is on the standard list, % */
  disc: number
  terms: number
  limit: number
  out: number
  contact: string
  /** Company address: offered as a one-click pickup / drop-off, and the default start of their routes */
  addr?: Loc | null
}

export interface Provider {
  id: string
  name: string
  zones: ZoneId[]
  list: string
  resp: number
  rating: number
  contact: string
  /** Where their trucks start: sets the empty run when a job or route list is given to them */
  base?: Loc | null
  /** Area rate card with their agreed prices; when set it prices their jobs before the zone list */
  card?: string | null
}

export interface Referral {
  id: string
  name: string
  type: string
  model: 'pct' | 'fixed'
  rate: number
  contact: string
}

export interface FuelMonth {
  /** YYYY-MM */
  m: string
  s98: number | null
  s95: number | null
  e91: number | null
  d: number
  src: string
}

export interface FleetCost {
  /** Litres of diesel per 100 km */
  lpk: number
  /** Wear, tyres & maintenance AED per km */
  wear: number
  /** Crew cost AED per hour */
  hr: number
  /** Fixed overhead per job, AED */
  oh: number
}

export interface MarketRef {
  b: [number, number]
  k: [number, number]
}

export interface Settings {
  company: string
  /** Website shown on quotes, rate cards and agreements, e.g. iatc.ae */
  website: string
  trn: string
  vat: number
  road: number
  night: number
  weekend: number
  urgent: number
  toll: number
  free: number
  target: number
  speed: number
  handling: number
  diesel: number
  fuelMonth: string
  validity: number
}

export interface Depot extends LatLng {
  id: string
  name: string
}

export interface Job {
  svc: ServiceId
  cls: ClassId
  from: Loc
  to: Loc
  depot: string
  kmOv: number | ''
  gatesOv: number | ''
  wait: number
  night: boolean
  weekend: boolean
  urgent: boolean
  basement: boolean
  bill: string
  fleet: string
  ref: string
  plate: string
}

export type QuoteStatus = 'Quoted' | 'Won' | 'Lost'

export interface SavedQuote {
  ref: string
  date: string
  billName: string
  route: string
  cls: ClassId
  svc: ServiceId
  net: number
  total: number
  cost: number
  comm: number
  margin: number
  status: QuoteStatus
  job: Job
}

/** Price increase applied to routes up to `upTo` km (null = no upper limit). */
export interface Band {
  id: string
  label: string
  upTo: number | null
  pct: number
}

/** Driven legs measured with Google: yard → pickup, pickup → drop, drop → yard. */
export interface RoadLegs {
  dead: number
  km: number
  ret: number
  mins: number
  tollAed: number | null
}

export type MatchKind = 'exact' | 'approx' | 'google' | 'manual' | 'none'

export interface RouteRow {
  id: string
  ref: string
  /** Text as the client wrote it in the template */
  fromText: string
  toText: string
  from: Loc | null
  to: Loc | null
  fromMatch: MatchKind
  toMatch: MatchKind
  cls: ClassId
  svc: ServiceId
  kmOv: number | ''
  road: RoadLegs | null
  /** Client's current price, AED excl. VAT ('' = not given) */
  current: number | ''
  jobs: number
  /** Manual proposed price ('' = use the rules) */
  price: number | ''
  notes: string
}

export type SheetStatus = 'draft' | 'sent' | 'accepted'

export interface RouteSheet {
  id: string
  name: string
  client: string | null
  status: SheetStatus
  from: string
  to: string
  bands: Band[]
  /** Never propose below this margin over cost, % (0 = off) */
  floor: number
  round: number
  /** Cost the empty drive back to the yard */
  returnLeg: boolean
  /** Extra increase for routes between two emirates, % on top of the distance band */
  cross: number
  /** 'increase': raise the client's current prices by band; 'margin': price every route from cost at the expected margin */
  mode: 'increase' | 'margin' | 'optimise'
  /** Smart pricing: client sensitivity, list-wide average increase cap %, cap prices at the market high */
  opt: { sens: 'low' | 'medium' | 'high'; avgCap: number; ceiling: boolean }
  /** Discount the empty return by the chance of a return load near the drop (from this list's own pickups) */
  backhaul: boolean
  /** Expected margin on this list, % of price */
  target: number
  /** Who runs these routes: 'own' fleet, or a provider id (their agreed price becomes the cost) */
  fleet: string
  rows: RouteRow[]
  created: string
}

export interface UiPrefs {
  sheet: string
  list: string
  mxClass: ClassId
  heat: 'market' | 'margin'
  mirror: boolean
  zones: boolean
  traffic: boolean
}

export interface StudioData {
  v: 1
  settings: Settings
  fuel: FuelMonth[]
  fleet: Record<ClassId, FleetCost>
  market: Record<ClassId, MarketRef>
  svcMarket: Partial<Record<ServiceId, [number, number]>>
  depots: Depot[]
  clients: Client[]
  providers: Provider[]
  refs: Referral[]
  lists: PriceList[]
  sheets: RouteSheet[]
  /** Price-list negotiations with clients (link or API based) */
  deals: Deal[]
  cards: AreaCard[]
  quotes: SavedQuote[]
  seq: number
  job: Job
  /** Road km between zone centroids measured with Google Route Matrix, "A>B" */
  zoneKm: Record<string, number>
  ui: UiPrefs
}

/** A driven route from Google Routes: yard → pickup → drop → yard */
export interface RoadRoute {
  dead: number
  km: number
  ret: number
  mins: number
  tollAed: number | null
  legs: LatLng[][]
}

/* ---------- Client negotiation ---------- */

export type Party = 'client' | 'company'

/** One side's price for a route. A client price of null means "please quote". */
export interface Position {
  price: number | null
  note: string
  round: number
  at: string
}

export interface DealRow {
  id: string
  ref: string
  from: Loc
  to: Loc
  cls: ClassId
  svc: ServiceId
  jobs: number
  /** The client's own notes about the route */
  notes: string
  addedBy: Party
  client: Position | null
  company: Position | null
  removed: { by: Party; reason: string; round: number } | null
}

export interface Consent {
  party: Party
  name: string
  role: string
  contact: string
  at: string
  /** SHA-256 of the agreed schedule this person approved */
  hash: string
}

export interface DealRound {
  n: number
  by: Party
  at: string
  added: number
  agreed: number
  countered: number
  removed: number
  /** SHA-256 of the whole negotiation state as sent in this round */
  hash: string
}

export type DealStatus = 'open' | 'agreed' | 'cancelled'

/** Everything both sides see. This is what travels in a link, a file or the host API. */
export interface DealPacket {
  v: 1
  id: string
  title: string
  company: { name: string; trn: string; contact: string; website?: string }
  client: { name: string; trn: string; addr: Loc | null }
  /** Validity of the agreed list */
  from: string
  to: string
  terms: { vat: number; payDays: number; tollsAtCost: boolean; message: string }
  /** May the client add routes of their own */
  allowNew: boolean
  turn: Party
  /** Number of rounds submitted so far */
  round: number
  status: DealStatus
  rows: DealRow[]
  rounds: DealRound[]
  consents: Consent[]
}

/** Company-side record: the packet plus fields that never leave the company. */
export interface Deal extends DealPacket {
  clientId: string | null
  /** Route sheet used for costing the deal's routes */
  sheetId: string | null
  internalNotes: string
  created: string
  updated: string
}

/* ---------- Area rate cards ---------- */

/** One price between two places of the offline place tree (area, region or whole emirate). */
export interface AreaRule {
  id: string
  from: string
  to: string
  price: number
  /** The wording it came from, e.g. "DAMAC Hills 1 / DAMAC Hills → Al Quoz" */
  text: string
  note: string
  /** The provider doesn't go there: an explicit "no", unlike a pair with no price yet */
  off?: boolean
  /** Where the price came from when it wasn't typed for this pair */
  src?: 'own' | 'band' | 'group' | 'suggest' | 'copy' | 'paste' | 'estimate'
}

export interface LocalRateRequest {
  request: RateRequest
  reply: RateReply | null
  status: RequestStatus
  updated: string
}

/** A price list keyed by places instead of free text: a provider's buy rates or a client's agreed rates. */
export interface AreaCard {
  id: string
  name: string
  /** Provider whose job cost this card sets ('' = not linked) */
  provider: string
  /** Where the provider's trucks start (node id), for radial lists like "from Al Quoz" */
  base: string | null
  /** A → B costs the same as B → A */
  symmetric: boolean
  /** Vehicle classes these prices are for; other classes use the provider's zone list */
  classes: ClassId[]
  rules: AreaRule[]
  created: string
  /**
   * Price sheets sent to the provider by link when there is no pricing server (with the server they
   * live in its rate_requests table instead).
   */
  requests?: LocalRateRequest[]
}
