import * as React from 'react'
import { useMapsLibrary } from '@vis.gl/react-google-maps'
import { nearestZone } from '@/domain/geo'
import type { LatLng, Loc, RoadLegs, RoadRoute } from '@/domain/types'
import { useRoute } from './maps'

const cache = new Map<string, RoadRoute>()
const ll = (p: LatLng) => ({ lat: p.lat, lng: p.lng })

function moneyToAed(prices: google.maps.places.Money[] | null | undefined): number | null {
  const m = prices?.find((p) => p.currencyCode === 'AED')
  return m ? m.units + m.nanos / 1e9 : null
}

/**
 * Headless: computes the driven loop yard → pickup → (drop →) yard with the Routes API
 * (traffic-aware, toll estimate) and publishes it to the route store.
 */
export function RouteFetcher({ depot, from, to, tow }: { depot: LatLng; from: LatLng; to: LatLng; tow: boolean }) {
  const routes = useMapsLibrary('routes')
  const set = useRoute((s) => s.set)
  const key = [depot, from, tow ? to : null].map((p) => (p ? `${p.lat.toFixed(5)},${p.lng.toFixed(5)}` : '-')).join('|')

  React.useEffect(() => {
    if (!routes) return
    const hit = cache.get(key)
    if (hit) {
      set({ key, route: hit, status: 'ok', error: '' })
      return
    }
    set({ key, status: 'loading', error: '' })
    let stale = false
    const t = setTimeout(async () => {
      try {
        const stops = tow ? [from, to] : [from]
        const { routes: rs } = await routes.Route.computeRoutes({
          origin: ll(depot),
          destination: ll(depot),
          intermediates: stops.map((p) => ({ location: ll(p) })),
          travelMode: 'DRIVING',
          routingPreference: 'TRAFFIC_AWARE',
          departureTime: new Date(),
          extraComputations: ['TOLLS'],
          region: 'ae',
          fields: ['legs', 'distanceMeters', 'durationMillis', 'travelAdvisory', 'path'],
        })
        const r = rs?.[0]
        if (!r?.legs?.length) throw new Error('No driving route found')
        const legs = r.legs
        const km = (i: number) => (legs[i]?.distanceMeters ?? 0) / 1000
        const road: RoadRoute = {
          dead: km(0),
          km: tow ? km(1) : 0,
          ret: tow ? km(2) : km(1),
          mins: (r.durationMillis ?? 0) / 60000,
          tollAed: moneyToAed(r.travelAdvisory?.tollInfo?.estimatedPrices),
          legs: legs.map((l) => l.path.map((p) => ({ lat: p.lat, lng: p.lng }))),
        }
        cache.set(key, road)
        if (!stale) set({ key, route: road, status: 'ok', error: '' })
      } catch (e) {
        if (!stale) set({ key, route: null, status: 'error', error: e instanceof Error ? e.message : 'Route failed' })
      }
    }, 350)
    return () => {
      stale = true
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routes, key])
  return null
}

/** Measures real road km between every pair of zone centroids with the Route Matrix API. */
export function useZoneMatrix() {
  const routes = useMapsLibrary('routes')
  return React.useCallback(
    async (points: (LatLng & { id: string })[]): Promise<Record<string, number>> => {
      if (!routes) throw new Error('Routes library not loaded yet')
      const out: Record<string, number> = {}
      // Route Matrix allows up to 25 elements per call when traffic-unaware: go one origin row at a time.
      for (const o of points) {
        const { matrix } = await routes.RouteMatrix.computeRouteMatrix({
          origins: [ll(o)],
          destinations: points.map(ll),
          travelMode: 'DRIVING',
          region: 'ae',
          fields: ['distanceMeters', 'condition'],
        })
        matrix.rows[0]?.items.forEach((it, i) => {
          const dst = points[i]
          if (dst.id !== o.id && it.distanceMeters) out[`${o.id}>${dst.id}`] = it.distanceMeters / 1000
        })
      }
      return out
    },
    [routes],
  )
}

export interface LegJob {
  id: string
  depot: LatLng
  from: LatLng
  to: LatLng
}

/**
 * Measures many yard → pickup → drop → yard loops with the Routes API (three at a time) and
 * reports each as soon as it lands, so a long route sheet fills in progressively.
 */
export function useRouteBatch() {
  const routes = useMapsLibrary('routes')
  return React.useCallback(
    async (jobs: LegJob[], onRow: (id: string, legs: RoadLegs | null, done: number) => void, signal?: AbortSignal) => {
      if (!routes) throw new Error('Routes library not loaded yet')
      let next = 0
      let done = 0
      const worker = async () => {
        while (next < jobs.length && !signal?.aborted) {
          const j = jobs[next++]
          let legs: RoadLegs | null = null
          try {
            const { routes: rs } = await routes.Route.computeRoutes({
              origin: ll(j.depot),
              destination: ll(j.depot),
              intermediates: [{ location: ll(j.from) }, { location: ll(j.to) }],
              travelMode: 'DRIVING',
              // Price lists are planned for typical traffic, not the traffic of this minute.
              routingPreference: 'TRAFFIC_UNAWARE',
              extraComputations: ['TOLLS'],
              region: 'ae',
              fields: ['legs', 'durationMillis', 'travelAdvisory'],
            })
            const r = rs?.[0]
            const km = (i: number) => (r?.legs?.[i]?.distanceMeters ?? 0) / 1000
            if (r?.legs?.length === 3) {
              legs = { dead: km(0), km: km(1), ret: km(2), mins: (r.durationMillis ?? 0) / 60000, tollAed: moneyToAed(r.travelAdvisory?.tollInfo?.estimatedPrices) }
            }
          } catch {
            legs = null
          }
          onRow(j.id, legs, ++done)
        }
      }
      await Promise.all([worker(), worker(), worker()])
    },
    [routes],
  )
}

/** Finds a free-text place ("Karama, near ADCB metro") with Places text search, restricted to the UAE. */
export function usePlaceTextSearch() {
  const places = useMapsLibrary('places')
  return React.useCallback(
    async (text: string): Promise<Loc | null> => {
      if (!places) throw new Error('Places library not loaded yet')
      const { places: found } = await places.Place.searchByText({
        textQuery: text,
        fields: ['displayName', 'location', 'formattedAddress'],
        locationRestriction: { south: 22.6, west: 51.5, north: 26.1, east: 56.4 },
        maxResultCount: 1,
        region: 'ae',
      })
      const p = found?.[0]
      const loc = p?.location
      if (!p || !loc) return null
      const pt = { lat: loc.lat(), lng: loc.lng() }
      return { name: text, area: p.formattedAddress ?? p.displayName ?? 'Google Places', zone: nearestZone(pt), placeId: p.id, ...pt }
    },
    [places],
  )
}

export interface Suggestion {
  id: string
  main: string
  secondary: string
  prediction: google.maps.places.PlacePrediction
}

/** Headless: Places API (New) autocomplete, biased to the UAE, with session tokens. */
export function GooglePlaceSuggestions({ query, onResults }: { query: string; onResults: (s: Suggestion[], loading: boolean) => void }) {
  const places = useMapsLibrary('places')
  const token = React.useRef<google.maps.places.AutocompleteSessionToken | null>(null)
  React.useEffect(() => {
    if (!places) return
    const q = query.trim()
    if (q.length < 2) {
      onResults([], false)
      return
    }
    token.current ??= new places.AutocompleteSessionToken()
    let stale = false
    onResults([], true)
    const t = setTimeout(async () => {
      try {
        const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: q,
          includedRegionCodes: ['ae'],
          sessionToken: token.current!,
          locationBias: { center: { lat: 24.8, lng: 55.0 }, radius: 50000 },
        })
        if (stale) return
        onResults(
          suggestions
            .map((s) => s.placePrediction)
            .filter((p): p is google.maps.places.PlacePrediction => !!p)
            .map((p) => ({ id: p.placeId, main: p.mainText?.text ?? p.text.text, secondary: p.secondaryText?.text ?? '', prediction: p })),
          false,
        )
      } catch {
        if (!stale) onResults([], false)
      }
    }, 250)
    return () => {
      stale = true
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, query])
  return null
}

/** Turns a Places prediction into a studio location (ends the autocomplete session). */
export async function resolvePrediction(s: Suggestion): Promise<Loc> {
  const place = s.prediction.toPlace()
  await place.fetchFields({ fields: ['displayName', 'location', 'formattedAddress'] })
  const loc = place.location
  if (!loc) throw new Error('Place has no location')
  const p = { lat: loc.lat(), lng: loc.lng() }
  return {
    name: place.displayName ?? s.main,
    area: s.secondary || place.formattedAddress || 'Google Places',
    zone: nearestZone(p),
    placeId: place.id,
    ...p,
  }
}

/** Reverse geocoding for pins dropped on the map. */
export function useReverseGeocode() {
  const geocoding = useMapsLibrary('geocoding')
  return React.useCallback(
    async (p: LatLng): Promise<string | null> => {
      if (!geocoding) return null
      try {
        const res = await new geocoding.Geocoder().geocode({ location: p, region: 'ae' })
        const r = res.results.find((x) => !x.types.includes('plus_code')) ?? res.results[0]
        return r ? r.formatted_address.split(',').slice(0, 2).join(',').trim() : null
      } catch {
        return null
      }
    },
    [geocoding],
  )
}
