import * as React from 'react'
import { Layers, Maximize2, Minimize2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PLACES, UAE_OUTLINE, ZONES } from '@/domain/catalog'
import { hull, inflate } from '@/domain/geo'
import type { LatLng } from '@/domain/types'
import type { RouteMapProps } from './RouteMap'

const LABELS = [
  { t: 'Arabian Gulf', lng: 53.6, lat: 25.35 },
  { t: 'Gulf of Oman', lng: 56.62, lat: 24.95 },
  { t: 'Oman', lng: 56.05, lat: 23.55 },
  { t: 'Saudi Arabia', lng: 52.4, lat: 22.75 },
]
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Offline map drawn in SVG: used when no Google Maps key is set or Google fails to load. */
export function FallbackRouteMap(p: RouteMapProps) {
  const { from, to, depot, tow, own, route, pick, onPick, zones, onToggle, others, onOther } = p
  const box = React.useRef<HTMLDivElement>(null)
  const [size, setSize] = React.useState({ W: 0, H: 0 })
  const [whole, setWhole] = React.useState(false)

  React.useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ W: el.clientWidth, H: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const { W, H } = size
  const pts = [from, ...(tow ? [to] : []), ...(own ? [depot] : [])]
  let x0 = 51.4, x1 = 56.7, y0 = 22.5, y1 = 26.3
  if (!whole) {
    const xs = pts.map((q) => q.lng), ys = pts.map((q) => q.lat)
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2
    const sx = Math.max(Math.max(...xs) - Math.min(...xs), 0.45) * 1.4 + 0.12
    const sy = Math.max(Math.max(...ys) - Math.min(...ys), 0.3) * 1.4 + 0.12
    x0 = cx - sx / 2; x1 = cx + sx / 2; y0 = cy - sy / 2; y1 = cy + sy / 2
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const k = Math.cos((cy * Math.PI) / 180)
  const sc = W && H ? Math.min(W / ((x1 - x0) * k), H / (y1 - y0)) : 1
  const P = (q: LatLng): [number, number] => [W / 2 + (q.lng - cx) * k * sc, H / 2 - (q.lat - cy) * sc]
  const inv = (x: number, y: number): LatLng => ({ lng: cx + (x - W / 2) / (k * sc), lat: cy - (y - H / 2) / sc })
  const line = (path: LatLng[]) => path.map((q, i) => `${i ? 'L' : 'M'}${P(q).map((v) => v.toFixed(1)).join(' ')}`).join('')

  const land = `M${UAE_OUTLINE.map(([lng, lat]) => P({ lng, lat }).map((v) => v.toFixed(1)).join(' ')).join('L')}Z`
  const [ax, ay] = P(from), [bx, by] = P(to), [dx, dy] = P(depot)
  // Gentle curve for the tow leg when we have no driven path.
  const mx = (ax + bx) / 2, my = (ay + by) / 2, len = Math.hypot(bx - ax, by - ay)
  const qx = mx - ((by - ay) / (len || 1)) * len * 0.12, qy = my + ((bx - ax) / (len || 1)) * len * 0.12
  const legs = route?.legs ?? []
  const loadedD = tow && len > 2 ? (legs[1] ? line(legs[1]) : `M${ax} ${ay}Q${qx} ${qy} ${bx} ${by}`) : ''
  const pxKm = sc / 111.32
  const bar = [5, 10, 20, 50, 100, 200].find((n) => n * pxKm >= 60) ?? 200
  const label = (x: number, y: number, t: string, sub?: string, above = false) => {
    if (above) {
      return (
        <text x={x} y={y - 18} textAnchor="middle" className="map-label">
          <tspan fontWeight={700}>{t}</tspan>
        </text>
      )
    }
    const right = x < W - 170
    return (
      <text x={x + (right ? 16 : -16)} y={y + 5} textAnchor={right ? 'start' : 'end'} className="map-label">
        <tspan fontWeight={700}>{t.length > 26 ? `${t.slice(0, 25)}…` : t}</tspan>
        {sub ? <tspan x={x + (right ? 16 : -16)} dy={16} className="map-sub">{sub}</tspan> : null}
      </text>
    )
  }

  return (
    <div
      ref={box}
      className="relative h-full w-full overflow-hidden"
      style={{ cursor: pick ? 'crosshair' : undefined }}
      onClick={(e) => {
        if (!pick) return
        const r = e.currentTarget.getBoundingClientRect()
        onPick(inv(e.clientX - r.left, e.clientY - r.top))
      }}
    >
      {W > 0 && (
        <svg className="absolute inset-0 h-full w-full" width={W} height={H} role="img" aria-label={`Route map from ${from.name}${tow ? ` to ${to.name}` : ''}`}>
          <rect width={W} height={H} fill="var(--sea)" />
          <path d={land} fill="var(--land)" stroke="var(--land-edge)" strokeWidth={1.5} />
          {LABELS.map((l) => {
            const [x, y] = P(l)
            return x > 0 && x < W && y > 56 && y < H - 30 ? (
              <text key={l.t} x={x} y={y} textAnchor="middle" className="map-region">{l.t}</text>
            ) : null
          })}
          {zones &&
            ZONES.map((z) => {
              const poly = inflate(hull([z, ...PLACES.filter((q) => q.zone === z.id)]), 6)
              const [zx, zy] = P(z)
              return (
                <g key={z.id}>
                  <path d={`${line(poly)}Z`} fill="var(--color-sign)" fillOpacity={0.08} stroke="var(--color-sign)" strokeOpacity={0.5} />
                  <text x={zx} y={zy} textAnchor="middle" className="map-zone">{z.id}</text>
                </g>
              )
            })}
          {PLACES.map((q) => {
            const [x, y] = P(q)
            return x > 0 && x < W && y > 0 && y < H ? <circle key={q.id} cx={x} cy={y} r={2.5} fill="var(--land-edge)" /> : null
          })}
          {others?.map((o) => {
            const [x1, y1] = P(o.from), [x2, y2] = P(o.to)
            return (
              <g key={o.id} className={onOther ? 'cursor-pointer' : undefined} onClick={(e) => (e.stopPropagation(), onOther?.(o.id))}>
                <title>Show this route</title>
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={12} />
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--color-sign)" strokeOpacity={0.35} strokeWidth={2.5} strokeLinecap="round" />
                <circle cx={x1} cy={y1} r={3} fill="var(--color-sign)" fillOpacity={0.5} />
                <circle cx={x2} cy={y2} r={3} fill="var(--color-sign)" fillOpacity={0.5} />
              </g>
            )
          })}
          {own && (
            <g fill="none" stroke="var(--muted-foreground)" strokeWidth={2} strokeDasharray="5 6">
              <path d={legs[0] ? line(legs[0]) : `M${dx} ${dy}L${ax} ${ay}`} />
              {tow && <path d={legs[2] ? line(legs[2]) : `M${bx} ${by}L${dx} ${dy}`} />}
            </g>
          )}
          {!tow && <circle cx={dx} cy={dy} r={p.freeKm * pxKm} fill="var(--color-sign)" fillOpacity={0.06} stroke="var(--color-sign)" strokeOpacity={0.5} />}
          {loadedD && (
            <g fill="none" strokeLinecap="round">
              <path id="tow-leg" d={loadedD} stroke="#111418" strokeWidth={9} />
              <path d={loadedD} stroke="#ffc20e" strokeWidth={3} strokeDasharray="10 8" />
              {!reduced() && (
                <circle r={7} fill="#ffc20e" stroke="#111418" strokeWidth={3} key={loadedD}>
                  <animateMotion dur="2.4s" fill="freeze" path={loadedD} />
                </circle>
              )}
            </g>
          )}
          {own && (
            <g>
              <rect x={dx - 11} y={dy - 11} width={22} height={22} rx={5} fill="#111418" stroke="#fff" strokeWidth={2} />
              <path d={`M${dx - 6} ${dy + 3}h12M${dx - 5} ${dy + 3}v-6h6l4 4v2`} stroke="#ffc20e" strokeWidth={2} fill="none" />
              {label(dx, dy, depot.name, undefined, true)}
            </g>
          )}
          <g>
            <circle cx={ax} cy={ay} r={12} fill="#ffc20e" stroke="#111418" strokeWidth={3} />
            <text x={ax} y={ay + 5} textAnchor="middle" className="map-pin">A</text>
            {label(ax, ay, from.name, tow ? 'pickup' : 'job site')}
          </g>
          {tow && (
            <g>
              <circle cx={bx} cy={by} r={12} fill="#0b5cad" stroke="#fff" strokeWidth={3} />
              <text x={bx} y={by + 5} textAnchor="middle" className="map-pin" fill="#fff">B</text>
              {label(bx, by, to.name, 'drop-off')}
            </g>
          )}
          <g transform={`translate(14 ${H - 18})`}>
            <rect width={bar * pxKm} height={5} fill="var(--foreground)" />
            <text y={-6} className="map-sub">{bar} km</text>
          </g>
        </svg>
      )}
      <div className="absolute top-2.5 left-2.5 flex gap-1.5">
        <Button size="sm" variant={zones ? 'default' : 'secondary'} className="shadow" onClick={(e) => (e.stopPropagation(), onToggle('zones'))} aria-pressed={zones}>
          <Layers /> Zones
        </Button>
        <Button size="sm" variant="secondary" className="shadow" onClick={(e) => (e.stopPropagation(), setWhole((v) => !v))}>
          {whole ? <Minimize2 /> : <Maximize2 />} {whole ? 'Fit route' : 'Whole UAE'}
        </Button>
      </div>
    </div>
  )
}
