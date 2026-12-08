import * as React from 'react'
import {
  AdvancedMarker,
  Circle,
  ColorScheme,
  ControlPosition,
  InfoWindow,
  Map,
  MapControl,
  Pin,
  Polygon,
  Polyline,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps'
import { Car, Layers, Maximize2, Truck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PLACES, ZONES } from '@/domain/catalog'
import { hull, inflate } from '@/domain/geo'
import type { LatLng } from '@/domain/types'
import { gmapsDir } from '@/lib/format'
import { useReverseGeocode } from './google-services'
import { useMaps } from './maps'
import type { RouteMapProps } from './RouteMap'

const UAE_BOUNDS = { north: 26.3, south: 22.5, east: 56.6, west: 51.4 }
const DASH = [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, scale: 3, strokeColor: '#5b636c' }, offset: '0', repeat: '12px' }]
const ZONE_FILL = ['#0b5cad', '#ffc20e', '#11804a', '#c8202a', '#7a4fd8']

function FitBounds({ points, fitKey }: { points: LatLng[]; fitKey: string }) {
  const map = useMap()
  React.useEffect(() => {
    if (!map || !points.length) return
    const b = new google.maps.LatLngBounds()
    points.forEach((p) => b.extend(p))
    map.fitBounds(b, { top: 64, right: 48, bottom: 40, left: 48 })
    if (points.length === 1 || (map.getZoom() ?? 0) > 14) map.setZoom(Math.min(map.getZoom() ?? 13, 13))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, fitKey])
  return null
}

function Traffic({ on }: { on: boolean }) {
  const map = useMap()
  React.useEffect(() => {
    if (!map || !on) return
    const t = new google.maps.TrafficLayer()
    t.setMap(map)
    return () => t.setMap(null)
  }, [map, on])
  return null
}

const zonePolys = ZONES.map((z, i) => ({
  z,
  color: ZONE_FILL[i % ZONE_FILL.length],
  path: inflate(hull([z, ...PLACES.filter((p) => p.zone === z.id)]), 6),
}))

/** Live Google map: Map, AdvancedMarker + Pin, InfoWindow, Polyline, Polygon, Circle, MapControl, traffic layer. */
export function GoogleRouteMap(p: RouteMapProps) {
  const { from, to, depot, tow, own, route, pick, onPick, zones, traffic, onToggle, freeKm, others, onOther } = p
  const [info, setInfo] = React.useState<'from' | 'to' | 'depot' | null>(null)
  const [aRef, aMarker] = useAdvancedMarkerRef()
  const [bRef, bMarker] = useAdvancedMarkerRef()
  const [yRef, yMarker] = useAdvancedMarkerRef()
  const geocode = useReverseGeocode()
  const [refit, setRefit] = React.useState(0)
  const { mapId } = useMaps()

  const pts = [from, ...(tow ? [to] : []), ...(own ? [depot] : [])]
  const fitKey = `${pts.map((x) => `${x.lat},${x.lng}`).join('|')}|${refit}`
  const legs = route?.legs ?? []
  const loaded = tow ? (legs[1] ?? [from, to]) : null
  const deadIn = own ? (legs[0] ?? [depot, from]) : null
  const deadOut = own ? (legs[tow ? 2 : 1] ?? [tow ? to : from, depot]) : null

  return (
    <Map
      mapId={mapId}
      defaultBounds={UAE_BOUNDS}
      gestureHandling="greedy"
      clickableIcons={false}
      colorScheme={ColorScheme.FOLLOW_SYSTEM}
      mapTypeControl={false}
      streetViewControl={false}
      className="h-full w-full"
      style={{ cursor: pick ? 'crosshair' : undefined }}
      onClick={async (e) => {
        const ll = e.detail.latLng
        if (!pick || !ll) return
        onPick(ll, (await geocode(ll)) ?? undefined)
      }}
    >
      <FitBounds points={pts} fitKey={fitKey} />
      <Traffic on={traffic} />

      {zones &&
        zonePolys.map(({ z, color, path }) => (
          <React.Fragment key={z.id}>
            <Polygon paths={[path]} strokeColor={color} strokeOpacity={0.8} strokeWeight={1.5} fillColor={color} fillOpacity={0.1} clickable={false} />
            <AdvancedMarker position={z} zIndex={1}>
              <span className="bg-background/90 rounded px-1.5 py-0.5 text-xs font-semibold shadow">{z.id}</span>
            </AdvancedMarker>
          </React.Fragment>
        ))}

      {others?.map((o) => (
        <Polyline
          key={o.id}
          path={[o.from, o.to]}
          geodesic
          strokeColor="#0b5cad"
          strokeOpacity={0.35}
          strokeWeight={3}
          clickable={!!onOther}
          onClick={() => onOther?.(o.id)}
        />
      ))}

      {!tow && <Circle center={depot} radius={freeKm * 1000} strokeColor="#0b5cad" strokeOpacity={0.6} strokeWeight={1} fillColor="#0b5cad" fillOpacity={0.06} clickable={false} />}

      {deadIn && <Polyline path={deadIn} strokeOpacity={0} icons={DASH} />}
      {deadOut && <Polyline path={deadOut} strokeOpacity={0} icons={DASH} />}
      {loaded && (
        <>
          <Polyline path={loaded} strokeColor="#111418" strokeWeight={8} strokeOpacity={0.95} geodesic />
          <Polyline path={loaded} strokeColor="#ffc20e" strokeWeight={3.5} geodesic />
        </>
      )}

      {own && (
        <AdvancedMarker ref={yRef} position={depot} title={depot.name} onClick={() => setInfo('depot')} zIndex={5}>
          <span className="bg-foreground text-background grid size-8 place-items-center rounded-md shadow-md ring-2 ring-white">
            <Truck className="size-4" />
          </span>
        </AdvancedMarker>
      )}
      <AdvancedMarker ref={aRef} position={from} title={from.name} onClick={() => setInfo('from')} zIndex={10}>
        <Pin background="#ffc20e" borderColor="#111418" glyphColor="#111418" glyphText="A" scale={1.25} />
      </AdvancedMarker>
      {tow && (
        <AdvancedMarker ref={bRef} position={to} title={to.name} onClick={() => setInfo('to')} zIndex={10}>
          <Pin background="#0b5cad" borderColor="#06305c" glyphColor="#ffffff" glyphText="B" scale={1.25} />
        </AdvancedMarker>
      )}

      {info && (
        <InfoWindow
          anchor={info === 'from' ? aMarker : info === 'to' ? bMarker : yMarker}
          onCloseClick={() => setInfo(null)}
          headerContent={<b className="text-base">{info === 'from' ? from.name : info === 'to' ? to.name : depot.name}</b>}
        >
          <div className="grid gap-1 text-[13px] text-neutral-800">
            <span>
              {info === 'depot' ? 'Dispatch yard' : `${(info === 'from' ? from : to).area} · zone ${(info === 'from' ? from : to).zone}`}
            </span>
            <a
              className="text-[#0b5cad] underline"
              href={gmapsDir(own ? depot : from, tow ? to : from, own && tow ? [from] : undefined)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open trip in Google Maps
            </a>
          </div>
        </InfoWindow>
      )}

      <MapControl position={ControlPosition.TOP_LEFT}>
        <div className="m-2.5 flex gap-1.5">
          <Button size="sm" variant={zones ? 'default' : 'secondary'} className="shadow" onClick={() => onToggle('zones')} aria-pressed={zones}>
            <Layers /> Zones
          </Button>
          <Button size="sm" variant={traffic ? 'default' : 'secondary'} className="shadow" onClick={() => onToggle('traffic')} aria-pressed={traffic}>
            <Car /> Traffic
          </Button>
          <Button size="sm" variant="secondary" className="shadow" onClick={() => setRefit((n) => n + 1)}>
            <Maximize2 /> Fit
          </Button>
        </div>
      </MapControl>
    </Map>
  )
}
