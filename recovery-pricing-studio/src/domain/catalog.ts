import type { ClassId, Loc, ServiceId, ZoneId } from './types'

export const CLASSES: { id: ClassId; name: string; short: string }[] = [
  { id: 'car', name: 'Sedan / hatchback', short: 'Sedan' },
  { id: 'suv', name: 'SUV / 4x4', short: 'SUV' },
  { id: 'lux', name: 'Luxury / low clearance', short: 'Luxury' },
  { id: 'moto', name: 'Motorcycle', short: 'Moto' },
  { id: 'lcv', name: 'Van / pickup (LCV)', short: 'Van' },
  { id: 'hvy', name: 'Heavy truck / bus', short: 'Heavy' },
]
export const CLASS_NAME = Object.fromEntries(CLASSES.map((c) => [c.id, c.name])) as Record<ClassId, string>

export interface ServiceDef {
  id: ServiceId
  name: string
  /** Moves the vehicle from A to B */
  tow: boolean
  /** Multiplier on the transport price (tow services) */
  mult: number
  /** Fixed handling fee, AED (×2.5 for heavy) */
  fixed: number
}

export const SERVICES: ServiceDef[] = [
  { id: 'flat', name: 'Flatbed tow', tow: true, mult: 1, fixed: 0 },
  { id: 'lift', name: 'Wheel-lift tow', tow: true, mult: 0.9, fixed: 0 },
  { id: 'acc', name: 'Accident recovery', tow: true, mult: 1.15, fixed: 150 },
  { id: 'desert', name: 'Off-road / desert recovery', tow: true, mult: 1.3, fixed: 300 },
  { id: 'winch', name: 'Winching / pull-out', tow: false, mult: 1, fixed: 250 },
  { id: 'jump', name: 'Battery jump-start', tow: false, mult: 1, fixed: 120 },
  { id: 'tyre', name: 'Tyre change', tow: false, mult: 1, fixed: 130 },
  { id: 'fuel', name: 'Fuel delivery (fuel extra)', tow: false, mult: 1, fixed: 110 },
  { id: 'lock', name: 'Lockout', tow: false, mult: 1, fixed: 150 },
]
export const SERVICE = Object.fromEntries(SERVICES.map((s) => [s.id, s])) as Record<ServiceId, ServiceDef>

export interface ZoneDef {
  id: ZoneId
  name: string
  lat: number
  lng: number
  /** Typical km for a job that starts and ends inside the zone */
  intra: number
}

export const ZONES: ZoneDef[] = [
  { id: 'DXC', name: 'Dubai central', lat: 25.22, lng: 55.29, intra: 15 },
  { id: 'DXS', name: 'Dubai south & Jebel Ali', lat: 24.99, lng: 55.1, intra: 18 },
  { id: 'SHJ', name: 'Sharjah', lat: 25.32, lng: 55.42, intra: 14 },
  { id: 'AJU', name: 'Ajman & Umm Al Quwain', lat: 25.47, lng: 55.5, intra: 14 },
  { id: 'RAK', name: 'Ras Al Khaimah', lat: 25.74, lng: 55.92, intra: 18 },
  { id: 'FUJ', name: 'Fujairah & east coast', lat: 25.2, lng: 56.33, intra: 20 },
  { id: 'AUH', name: 'Abu Dhabi city', lat: 24.47, lng: 54.4, intra: 14 },
  { id: 'MUS', name: 'Mussafah & AD mainland', lat: 24.38, lng: 54.55, intra: 16 },
  { id: 'AAN', name: 'Al Ain', lat: 24.21, lng: 55.74, intra: 14 },
  { id: 'DHF', name: 'Al Dhafra (western)', lat: 23.9, lng: 53.3, intra: 60 },
]
export const ZONE = Object.fromEntries(ZONES.map((z) => [z.id, z])) as Record<ZoneId, ZoneDef>

type P = [id: string, name: string, area: string, zone: ZoneId, lat: number, lng: number]
const RAW: P[] = [
  ['marina', 'Dubai Marina', 'Dubai', 'DXC', 25.08, 55.14],
  ['downtown', 'Downtown Dubai', 'Dubai', 'DXC', 25.197, 55.274],
  ['deira', 'Deira', 'Dubai', 'DXC', 25.271, 55.32],
  ['bur', 'Bur Dubai', 'Dubai', 'DXC', 25.255, 55.295],
  ['quoz', 'Al Quoz Industrial', 'Dubai', 'DXC', 25.135, 55.23],
  ['barsha', 'Al Barsha', 'Dubai', 'DXC', 25.112, 55.2],
  ['bb', 'Business Bay', 'Dubai', 'DXC', 25.186, 55.268],
  ['qusais', 'Al Qusais Industrial', 'Dubai', 'DXC', 25.29, 55.39],
  ['rkhor', 'Ras Al Khor Industrial', 'Dubai', 'DXC', 25.18, 55.36],
  ['dxb', 'Dubai Intl Airport (DXB)', 'Dubai', 'DXC', 25.253, 55.365],
  ['dso', 'Dubai Silicon Oasis', 'Dubai', 'DXC', 25.12, 55.38],
  ['mirdif', 'Mirdif', 'Dubai', 'DXC', 25.22, 55.42],
  ['aweer', 'Al Aweer Auto Market', 'Dubai', 'DXC', 25.17, 55.555],
  ['jafza', 'Jebel Ali Free Zone', 'Dubai', 'DXS', 24.995, 55.06],
  ['dip', 'Dubai Investments Park', 'Dubai', 'DXS', 24.985, 55.17],
  ['dwc', 'Al Maktoum Airport (DWC)', 'Dubai', 'DXS', 24.896, 55.161],
  ['jvc', 'Jumeirah Village Circle', 'Dubai', 'DXS', 25.06, 55.21],
  ['shjcity', 'Sharjah city (Al Majaz)', 'Sharjah', 'SHJ', 25.325, 55.385],
  ['shjind', 'Sharjah Industrial Area', 'Sharjah', 'SHJ', 25.31, 55.41],
  ['muwaileh', 'Muwaileh', 'Sharjah', 'SHJ', 25.3, 55.46],
  ['shjair', 'Sharjah Airport', 'Sharjah', 'SHJ', 25.33, 55.517],
  ['sajaa', 'Al Sajaa Industrial', 'Sharjah', 'SHJ', 25.33, 55.65],
  ['khorfakkan', 'Khor Fakkan', 'Sharjah', 'FUJ', 25.34, 56.35],
  ['kalba', 'Kalba', 'Sharjah', 'FUJ', 25.07, 56.35],
  ['ajman', 'Ajman city', 'Ajman', 'AJU', 25.405, 55.445],
  ['ajmind', 'Ajman Industrial Area', 'Ajman', 'AJU', 25.38, 55.475],
  ['uaq', 'Umm Al Quwain city', 'Umm Al Quwain', 'AJU', 25.565, 55.555],
  ['uaqind', 'UAQ Industrial Area', 'Umm Al Quwain', 'AJU', 25.51, 55.64],
  ['rakcity', 'Ras Al Khaimah city', 'Ras Al Khaimah', 'RAK', 25.79, 55.945],
  ['hamra', 'Al Hamra Village', 'Ras Al Khaimah', 'RAK', 25.69, 55.785],
  ['ghail', 'Al Ghail Industrial', 'Ras Al Khaimah', 'RAK', 25.43, 55.99],
  ['jais', 'Jebel Jais', 'Ras Al Khaimah', 'RAK', 25.94, 56.13],
  ['fujcity', 'Fujairah city', 'Fujairah', 'FUJ', 25.125, 56.33],
  ['fujport', 'Fujairah Port', 'Fujairah', 'FUJ', 25.17, 56.36],
  ['dibba', 'Dibba Al Fujairah', 'Fujairah', 'FUJ', 25.59, 56.26],
  ['masafi', 'Masafi', 'Fujairah', 'FUJ', 25.3, 56.165],
  ['corniche', 'Abu Dhabi Corniche', 'Abu Dhabi', 'AUH', 24.476, 54.345],
  ['saadiyat', 'Saadiyat Island', 'Abu Dhabi', 'AUH', 24.54, 54.43],
  ['yas', 'Yas Island', 'Abu Dhabi', 'AUH', 24.49, 54.605],
  ['auhair', 'Abu Dhabi Airport (AUH)', 'Abu Dhabi', 'AUH', 24.44, 54.65],
  ['mussafah', 'Mussafah Industrial', 'Abu Dhabi', 'MUS', 24.35, 54.5],
  ['icad', 'ICAD Mussafah', 'Abu Dhabi', 'MUS', 24.33, 54.48],
  ['khalifa', 'Khalifa City', 'Abu Dhabi', 'MUS', 24.42, 54.58],
  ['shahama', 'Al Shahama', 'Abu Dhabi', 'MUS', 24.53, 54.68],
  ['kizad', 'KIZAD / Khalifa Port', 'Abu Dhabi', 'MUS', 24.79, 54.7],
  ['ghantoot', 'Ghantoot', 'Abu Dhabi', 'MUS', 24.87, 54.83],
  ['alain', 'Al Ain city', 'Abu Dhabi', 'AAN', 24.207, 55.745],
  ['ainind', 'Al Ain Industrial (Sanaiya)', 'Abu Dhabi', 'AAN', 24.195, 55.7],
  ['sweihan', 'Sweihan', 'Abu Dhabi', 'AAN', 24.465, 55.335],
  ['ruwais', 'Ruwais', 'Abu Dhabi', 'DHF', 24.11, 52.73],
  ['mzayed', 'Madinat Zayed', 'Abu Dhabi', 'DHF', 23.68, 53.7],
  ['liwa', 'Liwa (Mezairaa)', 'Abu Dhabi', 'DHF', 23.12, 53.77],
  ['mirfa', 'Mirfa', 'Abu Dhabi', 'DHF', 24.1, 53.44],
  ['ghuwaifat', 'Ghuwaifat border post', 'Abu Dhabi', 'DHF', 24.2, 51.59],
]

export const PLACES: Loc[] = RAW.map(([id, name, area, zone, lat, lng]) => ({ id, name, area, zone, lat, lng }))
export const PLACE = Object.fromEntries(PLACES.map((p) => [p.id!, p])) as Record<string, Loc>

/** Simplified UAE land outline [lng, lat] for the offline map. */
export const UAE_OUTLINE: [number, number][] = [
  [51.58, 24.25], [51.75, 24.03], [52.05, 23.97], [52.6, 24.18], [53.0, 24.12], [53.5, 24.07],
  [53.9, 24.17], [54.2, 24.3], [54.38, 24.5], [54.6, 24.6], [54.75, 24.78], [55.0, 24.98],
  [55.15, 25.1], [55.3, 25.25], [55.45, 25.42], [55.6, 25.57], [55.8, 25.68], [55.95, 25.8],
  [56.08, 26.06], [56.18, 25.85], [56.27, 25.63], [56.36, 25.35], [56.37, 25.02], [56.2, 24.97],
  [56.05, 24.85], [55.95, 24.6], [55.83, 24.4], [55.78, 24.23], [55.97, 24.05], [55.6, 23.7],
  [55.45, 23.3], [55.2, 22.7], [54.3, 22.75], [52.58, 22.94], [51.6, 24.0],
]

export const TERMS = [
  { v: 0, label: 'Cash on job' },
  { v: 30, label: '30 days credit' },
  { v: 45, label: '45 days credit' },
  { v: 60, label: '60 days credit' },
  { v: 90, label: '90 days credit' },
]
export const termsLabel = (d: number) => TERMS.find((t) => t.v === d)?.label ?? `${d} days credit`

/* ---------- Emirates ---------- */

export const EMIRATES = ['Abu Dhabi', 'Dubai', 'Sharjah', 'Ajman', 'Umm Al Quwain', 'Ras Al Khaimah', 'Fujairah'] as const
export type Emirate = (typeof EMIRATES)[number]
export const EMIRATE_CODE: Record<Emirate, string> = {
  'Abu Dhabi': 'AUH', Dubai: 'DXB', Sharjah: 'SHJ', Ajman: 'AJM', 'Umm Al Quwain': 'UAQ', 'Ras Al Khaimah': 'RAK', Fujairah: 'FUJ',
}
const ZONE_EMIRATE: Record<ZoneId, Emirate> = {
  DXC: 'Dubai', DXS: 'Dubai', SHJ: 'Sharjah', AJU: 'Ajman', RAK: 'Ras Al Khaimah', FUJ: 'Fujairah', AUH: 'Abu Dhabi', MUS: 'Abu Dhabi', AAN: 'Abu Dhabi', DHF: 'Abu Dhabi',
}
const EMIRATE_RE: [RegExp, Emirate][] = [
  [/abu\s*dhabi|al\s*ain|ruwais|mussafah|liwa/i, 'Abu Dhabi'],
  [/umm\s*al\s*quwain|\buaq\b/i, 'Umm Al Quwain'],
  [/ras\s*al\s*khaimah|\brak\b/i, 'Ras Al Khaimah'],
  [/sharjah|khor\s*fakkan|kalba/i, 'Sharjah'],
  [/ajman/i, 'Ajman'],
  [/fujairah|dibba/i, 'Fujairah'],
  [/dubai|jebel\s*ali/i, 'Dubai'],
]

/** Emirate of a location: from its address text when it names one, else from its pricing zone. */
export function emirateOf(l: { area?: string; name?: string; zone: ZoneId }): Emirate {
  const text = `${l.area ?? ''}`
  for (const [re, e] of EMIRATE_RE) if (re.test(text)) return e
  return ZONE_EMIRATE[l.zone]
}
