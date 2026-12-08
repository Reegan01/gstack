import { StaticMap, createStaticMapsUrl } from '@vis.gl/react-google-maps'
import type { Depot, LatLng, Loc, RoadRoute } from '@/domain/types'
import { FallbackRouteMap } from './FallbackRouteMap'
import { GoogleRouteMap } from './GoogleRouteMap'
import { useMaps } from './maps'

export interface RouteMapProps {
  from: Loc
  to: Loc
  depot: Depot
  tow: boolean
  own: boolean
  route: RoadRoute | null
  pick: 'from' | 'to' | null
  onPick: (p: LatLng, name?: string) => void
  zones: boolean
  traffic: boolean
  onToggle: (k: 'zones' | 'traffic') => void
  freeKm: number
  /** Other routes of a price list, drawn faint; clicking one selects it. */
  others?: { id: string; from: LatLng; to: LatLng }[]
  onOther?: (id: string) => void
}

/** Google map when Maps is live, the drawn offline map otherwise. */
export function RouteMap(p: RouteMapProps) {
  const { state } = useMaps()
  return state === 'ready' ? <GoogleRouteMap {...p} /> : <FallbackRouteMap {...p} />
}

/** Thin out a path so the Static Maps URL stays under its length limit. */
function thin(path: LatLng[], max = 60): LatLng[] {
  if (path.length <= max) return path
  const step = path.length / max
  return Array.from({ length: max }, (_, i) => path[Math.floor(i * step)]).concat(path[path.length - 1])
}

/** Static Maps image for job sheets and rate cards (Google only). */
export function StaticRouteImage({ from, to, depot, tow, route }: Pick<RouteMapProps, 'from' | 'to' | 'depot' | 'tow' | 'route'>) {
  const { state, key } = useMaps()
  if (state !== 'ready') return null
  const r = (p: LatLng) => ({ lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) })
  const url = createStaticMapsUrl({
    apiKey: key,
    width: 640,
    height: 260,
    scale: 2,
    region: 'AE',
    markers: [
      { location: r(from), color: 'yellow', label: 'A' },
      ...(tow ? [{ location: r(to), color: 'blue', label: 'B' }] : []),
      { location: r(depot), color: 'black', label: 'Y', size: 'small' as const },
    ],
    paths: tow ? [{ coordinates: thin(route?.legs[1] ?? [from, to]).map(r), color: '0x111418ff', weight: 5 }] : [],
  })
  return <StaticMap url={url} className="h-auto w-full rounded-md border" />
}
