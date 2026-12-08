import { ZONES, ZONE } from './catalog'
import type { Depot, LatLng, Loc, ZoneId } from './types'

const R = 6371

/** Great-circle distance in km. */
export function haversine(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Estimated road km: straight line × road factor. */
export const roadKm = (a: LatLng, b: LatLng, factor: number) => haversine(a, b) * factor

export function nearestZone(p: LatLng): ZoneId {
  let best = ZONES[0]
  let d = Infinity
  for (const z of ZONES) {
    const k = haversine(p, z)
    if (k < d) {
      d = k
      best = z
    }
  }
  return best.id
}

export function nearestDepot(p: LatLng, depots: Depot[]): Depot {
  return depots.reduce((a, b) => (haversine(p, b) < haversine(p, a) ? b : a), depots[0])
}

/**
 * Reads coordinates from text: "25.2, 55.3", a Google Maps URL with "@25.2,55.3",
 * "?q=25.2,55.3" or "!3d25.2!4d55.3". Only accepts points in or near the UAE.
 */
export function parseCoords(text: string): LatLng | null {
  const t = text.trim()
  const m3d = t.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
  const m = m3d ?? t.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/)
  if (!m) return null
  const lat = Number(m[1])
  const lng = Number(m[2])
  if (lat < 21.5 || lat > 26.8 || lng < 51 || lng > 57) return null
  return { lat, lng }
}

export function pinLoc(p: LatLng, name?: string): Loc {
  return {
    name: name ?? `Pin ${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`,
    area: 'Dropped pin',
    zone: nearestZone(p),
    lat: p.lat,
    lng: p.lng,
  }
}

export const zoneLabel = (z: ZoneId) => `${z} · ${ZONE[z].name}`

/** Convex hull (monotone chain) used to draw pricing-zone polygons. */
export function hull(points: LatLng[]): LatLng[] {
  const p = [...points].sort((a, b) => a.lng - b.lng || a.lat - b.lat)
  if (p.length < 3) return p
  const cross = (o: LatLng, a: LatLng, b: LatLng) => (a.lng - o.lng) * (b.lat - o.lat) - (a.lat - o.lat) * (b.lng - o.lng)
  const lower: LatLng[] = []
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop()
    lower.push(q)
  }
  const upper: LatLng[] = []
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop()
    upper.push(q)
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

/** Pushes hull points away from their centroid so a zone reads as an area, not a line. */
export function inflate(poly: LatLng[], km: number): LatLng[] {
  if (!poly.length) return poly
  const c = { lat: poly.reduce((s, p) => s + p.lat, 0) / poly.length, lng: poly.reduce((s, p) => s + p.lng, 0) / poly.length }
  if (poly.length < 3) {
    const d = km / 111
    return [
      { lat: c.lat + d, lng: c.lng },
      { lat: c.lat, lng: c.lng + d },
      { lat: c.lat - d, lng: c.lng },
      { lat: c.lat, lng: c.lng - d },
    ]
  }
  return poly.map((p) => {
    const dx = p.lng - c.lng
    const dy = p.lat - c.lat
    const len = Math.hypot(dx, dy) || 1
    const d = km / 111
    return { lat: p.lat + (dy / len) * d, lng: p.lng + (dx / len) * d }
  })
}
