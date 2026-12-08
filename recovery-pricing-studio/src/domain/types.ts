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
