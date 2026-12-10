import { parseRateText, upsertRule } from './area-rates'
import { CLASSES, PLACE } from './catalog'
import { nodeLoc } from './gazetteer'
import type { AreaCard, ClassId, Job, Loc, PriceList, Rate, RouteRow, RouteSheet, ServiceId, StudioData } from './types'
import { BRAND } from '@/lib/brand'

type Row = [base: number, incl: number, km: number, wait: number]
const rates = (rows: Row[], off: ClassId[] = []) =>
  Object.fromEntries(
    CLASSES.map((c, i) => [c.id, { on: !off.includes(c.id), base: rows[i][0], incl: rows[i][1], km: rows[i][2], wait: rows[i][3] }]),
  ) as Record<ClassId, Rate>

const STD: Row[] = [[180, 10, 3.5, 75], [220, 10, 4, 90], [320, 10, 5, 120], [150, 10, 3, 60], [280, 10, 4.5, 100], [1100, 10, 12.5, 250]]
const NOOR: Row[] = [[180, 10, 3.5, 75], [220, 10, 4, 90], [320, 10, 5, 120], [150, 10, 3, 60], [260, 10, 4.2, 95], [1000, 10, 11.5, 220]]
const PROV_N: Row[] = [[130, 10, 2.6, 50], [150, 10, 2.9, 60], [220, 10, 3.6, 80], [100, 10, 2.2, 40], [190, 10, 3.2, 70], [800, 10, 9, 180]]
const PROV_D: Row[] = [[140, 15, 2.4, 50], [160, 15, 2.7, 60], [240, 15, 3.4, 80], [110, 15, 2, 40], [200, 15, 3, 70], [820, 15, 8.8, 180]]

const list = (p: Partial<PriceList> & Pick<PriceList, 'id' | 'name' | 'kind'>): PriceList => ({
  party: null, basis: 'km', from: '2026-01-01', to: '2026-12-31', terms: 0, adj: 0, round: 5,
  bd: null, clause: 5, share: 25, notes: '', rates: rates(STD), ov: {}, ...p,
})

type SR = [ref: string, from: string | Loc | null, to: string, cls: ClassId, svc: ServiceId, current: number | '', jobs: number]
const SHEET_ROWS: SR[] = [
  ['R001', 'marina', 'mussafah', 'suv', 'flat', 560, 18],
  ['R002', 'deira', 'shjind', 'car', 'flat', 150, 42],
  ['R003', 'bb', 'barsha', 'car', 'flat', 140, 55],
  ['R004', 'dso', 'mirdif', 'car', 'flat', 130, 30],
  ['R005', 'dxb', 'alain', 'car', 'flat', 450, 6],
  ['R006', 'yas', 'marina', 'suv', 'flat', 520, 10],
  ['R007', 'rakcity', 'quoz', 'car', 'flat', 420, 8],
  ['R008', 'fujcity', 'shjind', 'lcv', 'flat', 600, 4],
  ['R009', 'khalifa', 'mussafah', 'suv', 'flat', 160, 25],
  ['R010', 'liwa', 'mussafah', 'suv', 'desert', 1250, 2],
  ['R011', 'ajman', 'deira', 'car', 'flat', 170, 20],
  ['R012', 'jafza', 'ruwais', 'hvy', 'flat', 3600, 3],
  ['R013', 'corniche', 'dxb', 'lux', 'flat', '', 3],
  ['R014', null, 'quoz', 'car', 'flat', 120, 12],
]

/** A company address seeded from a known place. */
const office = (place: string, name: string): Loc => {
  const p = PLACE[place]
  return { name, area: `${p.name}, ${p.area}`, zone: p.zone, lat: p.lat, lng: p.lng }
}

export function seedSheet(): RouteSheet {
  const rows: RouteRow[] = SHEET_ROWS.map(([ref, f, t, cls, svc, current, jobs], i) => {
    const from = typeof f === 'string' ? PLACE[f] : f
    return {
      id: `row${i + 1}`, ref,
      fromText: from?.name ?? 'Karama, near ADCB metro', toText: PLACE[t].name,
      from: from ? { ...from } : null, to: { ...PLACE[t] },
      fromMatch: from ? 'exact' : 'none', toMatch: 'exact',
      cls, svc, kmOv: '', road: null, current, jobs, price: '', notes: '',
    }
  })
  return {
    id: 'S1', name: 'Sahara Fleet 2027 renewal', client: 'c1', status: 'draft', from: '2027-01-01', to: '2027-12-31',
    bands: [
      { id: 'b1', label: 'City', upTo: 30, pct: 15 },
      { id: 'b2', label: 'Inter-emirate', upTo: 150, pct: 10 },
      { id: 'b3', label: 'Long haul', upTo: null, pct: 6 },
    ],
    floor: 15, round: 5, returnLeg: true, cross: 3, fleet: 'own', mode: 'optimise', target: 25, opt: { sens: 'medium', avgCap: 15, ceiling: true }, backhaul: true, rows, created: '2026-12-08',
  }
}

export const SEED_JOB: Job = {
  svc: 'flat', cls: 'suv', from: PLACE.marina, to: PLACE.mussafah, depot: 'auto', kmOv: '', gatesOv: '',
  wait: 0, night: false, weekend: false, urgent: false, basement: false,
  bill: 'c1', fleet: 'own', ref: 'none', plate: 'Dubai N 48213',
}

export function seedData(): StudioData {
  return {
    v: 1,
    settings: {
      company: BRAND.name, website: BRAND.site, trn: '100000000000003', vat: 5, road: 1.2, night: 25, weekend: 15, urgent: 20,
      toll: 4, free: 20, target: 25, speed: 65, handling: 0.75, diesel: 4.24, fuelMonth: '2026-12', validity: 24,
    },
    fuel: [
      { m: '2026-12', s98: 3.28, s95: 3.16, e91: 3.09, d: 4.24, src: 'UAE Fuel Price Committee, announced 30 Nov 2026' },
      { m: '2026-11', s98: 4.16, s95: 4.04, e91: null, d: 4.75, src: 'UAE Fuel Price Committee' },
    ],
    fleet: {
      car: { lpk: 18, wear: 0.45, hr: 35, oh: 40 },
      suv: { lpk: 18, wear: 0.45, hr: 35, oh: 40 },
      lux: { lpk: 19, wear: 0.5, hr: 40, oh: 55 },
      moto: { lpk: 14, wear: 0.35, hr: 35, oh: 30 },
      lcv: { lpk: 22, wear: 0.6, hr: 40, oh: 50 },
      hvy: { lpk: 42, wear: 1.2, hr: 85, oh: 150 },
    },
    market: {
      car: { b: [150, 250], k: [2.5, 4.5] },
      suv: { b: [180, 300], k: [3, 5] },
      lux: { b: [250, 450], k: [4, 6.5] },
      moto: { b: [100, 200], k: [2, 4] },
      lcv: { b: [220, 380], k: [3.5, 5.5] },
      hvy: { b: [900, 1600], k: [10, 15] },
    },
    svcMarket: { winch: [200, 450], jump: [100, 180], tyre: [100, 200], fuel: [90, 160], lock: [120, 250] },
    depots: [
      { id: 'd1', name: 'Al Quoz yard', lat: 25.135, lng: 55.23 },
      { id: 'd2', name: 'Mussafah yard', lat: 24.35, lng: 54.5 },
      { id: 'd3', name: 'Sharjah Industrial yard', lat: 25.31, lng: 55.41 },
      { id: 'd4', name: 'Al Ain yard', lat: 24.195, lng: 55.7 },
    ],
    clients: [
      { id: 'c1', name: 'Sahara Fleet Rentals', trn: '100234567800003', list: 'L2', disc: 0, terms: 60, limit: 50000, out: 31800, contact: 'Fleet desk · 04 555 0142', addr: office('khalifa', 'Sahara Fleet head office') },
      { id: 'c2', name: 'Al Noor Logistics', trn: '100345678900003', list: 'L3', disc: 0, terms: 30, limit: 80000, out: 12400, contact: 'Operations · 02 555 0188', addr: office('shjind', 'Al Noor Logistics depot') },
      { id: 'c3', name: 'Marina Auto Leasing', trn: '100456789000003', list: 'L1', disc: 8, terms: 90, limit: 25000, out: 24100, contact: 'Accounts · 04 555 0177', addr: office('marina', 'Marina Auto Leasing branch') },
    ],
    providers: [
      { id: 'p1', name: 'Northern Star Recovery', zones: ['RAK', 'AJU', 'FUJ'], list: 'L4', resp: 35, rating: 4.6, contact: '07 555 0110', base: office('rakcity', 'Northern Star base') },
      { id: 'p2', name: 'Al Dhafra Tow Services', zones: ['DHF', 'MUS', 'AUH'], list: 'L5', resp: 50, rating: 4.2, contact: '02 555 0165', base: office('icad', 'Al Dhafra Tow base') },
      { id: 'p3', name: 'Al Quoz Towing (sample)', zones: ['DXC', 'DXS', 'SHJ'], list: 'L4', resp: 30, rating: 4.4, contact: '04 555 0150', base: { ...nodeLoc('al-quoz'), name: 'Al Quoz Towing yard' }, card: 'A1' },
    ],
    refs: [
      { id: 'r1', name: 'Quick Fix Garage, Al Quoz', type: 'Garage', model: 'pct', rate: 10, contact: '04 555 0121' },
      { id: 'r2', name: 'Shield Insurance Brokers', type: 'Insurance broker', model: 'fixed', rate: 50, contact: '04 555 0190' },
      { id: 'r3', name: 'Airport rental desk T3', type: 'Car rental', model: 'pct', rate: 7.5, contact: '04 555 0133' },
    ],
    lists: [
      list({ id: 'L1', name: 'Standard retail 2026', kind: 'std', notes: 'Walk-in customers pay on completion by cash or card.' }),
      list({
        id: 'L2', name: 'Sahara Fleet corporate 2026', kind: 'client', party: 'c1', basis: 'zone', from: '2026-11-01', to: '2027-10-31',
        terms: 60, adj: -12, bd: 4.75, clause: 5, share: 25, ov: { suv: { 'DXC>AUH': 590, 'AUH>DXC': 590 } },
        notes: 'Monthly statement, invoices due 60 days from statement date. Replacement-car moves billed at the same rates.',
      }),
      list({
        id: 'L3', name: 'Al Noor heavy fleet 2026', kind: 'client', party: 'c2', basis: 'zone', from: '2026-07-01', to: '2027-06-30',
        terms: 30, adj: -8, bd: 4.24, clause: 7, share: 30, rates: rates(NOOR, ['moto', 'lux']),
        notes: 'Heavy recoveries need a site contact on scene. Cargo transfer quoted separately.',
      }),
      list({ id: 'L4', name: 'Northern Star buy rates', kind: 'provider', party: 'p1', terms: 30, bd: 4.75, clause: 5, share: 30, rates: rates(PROV_N) }),
      list({ id: 'L5', name: 'Al Dhafra Tow buy rates', kind: 'provider', party: 'p2', terms: 30, rates: rates(PROV_D) }),
    ],
    sheets: [seedSheet()],
    deals: [],
    cards: [seedCard()],
    quotes: [],
    seq: 1,
    job: SEED_JOB,
    zoneKm: {},
    ui: { sheet: 'S1', list: 'L2', mxClass: 'suv', heat: 'market', mirror: true, zones: false, traffic: false },
  }
}

/** Example jobs saved as quotes on first run so the log isn't empty. */
export const SEED_QUOTES: { job: Partial<Job>; date: string; status: 'Quoted' | 'Won' | 'Lost' }[] = [
  { job: { bill: 'retail', cls: 'car', svc: 'flat', from: PLACE.deira, to: PLACE.shjind, ref: 'r1', fleet: 'own', plate: '' }, date: '2026-12-02', status: 'Won' },
  { job: { bill: 'c2', cls: 'hvy', svc: 'flat', from: PLACE.jafza, to: PLACE.ruwais, ref: 'none', fleet: 'own', plate: 'Abu Dhabi 12 55871' }, date: '2026-12-03', status: 'Won' },
  { job: { bill: 'c1', cls: 'suv', svc: 'acc', from: PLACE.yas, to: PLACE.mussafah, ref: 'r2', fleet: 'p2', plate: 'Dubai K 20931' }, date: '2026-12-05', status: 'Quoted' },
  { job: { bill: 'retail', cls: 'car', svc: 'jump', from: PLACE.rakcity, to: PLACE.rakcity, ref: 'none', fleet: 'p1', night: true, plate: '' }, date: '2026-12-06', status: 'Lost' },
]

/** A provider list in the shape providers send it: one yard, a price to each destination. */
export const SAMPLE_RATE_TEXT = `Car recovery rates
Starting Location: Al Quoz, Dubai | Currency: AED
From Destination Rate (AED)
Al Quoz Al Quoz 60
Al Quoz Al Barsha 80
Al Quoz Jumeirah 80
Al Quoz Business Bay 100
Al Quoz Downtown 100
Al Quoz The Springs 100
Al Quoz Dubai Marina 100
Al Quoz Ras Al Khor 110
Al Quoz Meydan 110
Al Quoz Al Karama 120
Al Quoz Bur Dubai 130
Al Quoz Jebel Ali 130
Al Quoz Dubai Investment Park (DIP) 130
Al Quoz Dubai Silicon Oasis 130
Al Quoz Deira 135
Al Quoz Mirdif 145
Al Quoz Dubai South 145
Al Quoz Sharjah 175
Al Quoz Ajman 220
Al Quoz Umm Al Quwain (UAQ) 270
Al Quoz Ras Al Khaimah (RAK) 420
Al Quoz Fujairah 420
Al Quoz Abu Dhabi 420`

export function seedCard(): AreaCard {
  const card: AreaCard = { id: 'A1', name: 'Al Quoz Towing 2027 rates', provider: 'p3', base: 'al-quoz', symmetric: true, classes: ['car', 'suv'], rules: [], created: '2026-12-08' }
  for (const r of parseRateText(SAMPLE_RATE_TEXT).rows)
    if (r.from.node && r.to.node) upsertRule(card, { id: `a${r.line}`, from: r.from.node, to: r.to.node, price: r.price, text: r.raw, note: r.to.note ?? '' })
  return card
}

/**
 * A clean start for a new company database: settings, fuel prices, fleet costs, market references,
 * yards and the standard retail list, but no sample clients, providers, quotes or price lists.
 */
export function starterData(): StudioData {
  const d = seedData()
  return {
    ...d,
    clients: [], providers: [], refs: [], quotes: [], sheets: [], deals: [], cards: [], seq: 0,
    lists: d.lists.filter((l) => l.kind === 'std'),
    job: { ...d.job, bill: 'retail', fleet: 'own', ref: 'none', plate: '' },
    ui: { ...d.ui, sheet: '', list: d.lists.find((l) => l.kind === 'std')?.id ?? d.ui.list },
  }
}
