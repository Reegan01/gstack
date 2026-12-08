import * as React from 'react'
import { Loader2, Navigation } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SERVICE } from '@/domain/catalog'
import { pinLoc } from '@/domain/geo'
import { buildCtx, computeQuote } from '@/domain/pricing'
import { aed, duration, fmt, gmapsDir } from '@/lib/format'
import { RouteFetcher } from '@/maps/google-services'
import { useMaps, useRoute } from '@/maps/maps'
import { RouteMap } from '@/maps/RouteMap'
import { useData, useUpdate } from '@/store/studio'
import { Economics, MarketCheck } from './Economics'
import { JobForm } from './JobForm'
import { SavedQuotes } from './SavedQuotes'
import { Ticket } from './Ticket'

const keyOf = (pts: ({ lat: number; lng: number } | null)[]) => pts.map((p) => (p ? `${p.lat.toFixed(5)},${p.lng.toFixed(5)}` : '-')).join('|')

export function QuoteView() {
  const d = useData()
  const update = useUpdate()
  const maps = useMaps()
  const rs = useRoute()
  const [pick, setPick] = React.useState<'from' | 'to' | null>(null)
  const j = d.job
  const sv = SERVICE[j.svc]
  // Show the truck's start: our yard, or the provider's base when we know it.
  const prov = d.providers.find((p) => p.id === j.fleet)
  const own = !prov || !!prov.base

  const base = buildCtx(d, j)
  const key = keyOf([base.depot, j.from, sv.tow ? j.to : null])
  const route = maps.state === 'ready' && rs.status === 'ok' && rs.key === key ? rs.route : null
  const q = computeQuote(d, j, route)
  const c = q.c
  const mins = c.mins ?? ((c.tow ? c.dead + c.km + c.ret : c.dead * 2) / d.settings.speed) * 60
  const eta = (c.dead / d.settings.speed) * 60 + 10

  const stats = [
    sv.tow ? { k: 'Tow leg', v: `${fmt(c.km)} km`, b: c.distSource } : { k: 'Job site', v: c.from.zone, b: '' },
    { k: 'Yard to pickup', v: `${fmt(c.dead)} km`, b: '' },
    { k: 'Truck time', v: duration(mins + d.settings.handling * 60), b: c.mins != null ? 'traffic' : '' },
    { k: 'Arrival', v: `~${fmt(eta)} min`, b: '' },
  ]

  return (
    <div className="grid gap-5">
      {maps.state === 'ready' && <RouteFetcher depot={base.depot} from={j.from} to={j.to} tow={sv.tow} />}
      <div className="grid gap-5 @5xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)] @5xl:items-start">
        <div className="order-2 @5xl:order-none @5xl:col-start-1 @5xl:row-span-2 @5xl:row-start-1">
          <JobForm c={c} pick={pick} setPick={setPick} />
        </div>

        <section aria-label="Route map" className="bg-card order-1 overflow-hidden rounded-xl border @5xl:order-none @5xl:col-start-2 @5xl:row-start-1">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
            {stats.map((s) => (
              <div key={s.k} className="grid leading-tight">
                <span className="text-muted-foreground text-xs font-semibold">{s.k}</span>
                <span className="text-lg font-semibold whitespace-nowrap tabular-nums">
                  {s.v}
                  {s.b ? (
                    <Badge variant={s.b === 'google' || s.b === 'traffic' ? 'default' : 'secondary'} className="ml-1.5 align-middle font-sans text-[11px]">
                      {s.b === 'google' ? 'Google road' : s.b === 'manual' ? 'manual' : s.b === 'traffic' ? 'live traffic' : 'estimate'}
                    </Badge>
                  ) : null}
                </span>
              </div>
            ))}
            <div className="ml-auto flex items-center gap-2">
              {maps.state === 'ready' && rs.status === 'loading' && <Loader2 className="text-muted-foreground size-4 animate-spin" aria-label="Routing" />}
              <Button variant="outline" size="sm" asChild>
                <a href={gmapsDir(sv.tow ? c.from : c.depot, sv.tow ? c.to : c.from)} target="_blank" rel="noopener noreferrer">
                  <Navigation /> Route in Google Maps
                </a>
              </Button>
            </div>
          </div>
          {pick && (
            <p className="bg-muted px-4 py-1.5 text-sm">
              Click the map to set the {pick === 'from' ? 'pickup' : 'drop-off'}.{' '}
              <button className="underline" onClick={() => setPick(null)}>
                Cancel
              </button>
            </p>
          )}
          <div className="h-[clamp(300px,44cqw,460px)]">
            <RouteMap
              from={c.from}
              to={c.to}
              depot={c.depot}
              tow={sv.tow}
              own={own}
              route={route}
              pick={pick}
              onPick={(p, name) => {
                if (!pick) return
                update((x) => void (x.job[pick] = pinLoc(p, name)))
                setPick(null)
              }}
              zones={d.ui.zones}
              traffic={d.ui.traffic}
              onToggle={(k) => update((x) => void (x.ui[k] = !x.ui[k]))}
              freeKm={d.settings.free}
            />
          </div>
          {maps.state !== 'ready' ? (
            <p className="text-muted-foreground border-t px-4 py-2 text-[13px]">
              {maps.state === 'failed'
                ? 'Google Maps failed to load (check the key and enabled APIs). Showing the offline map with estimated distances.'
                : maps.state === 'loading'
                  ? 'Loading Google Maps…'
                  : 'Offline map with estimated road distances. Add a Google Maps key under Fuel & market → Settings for live search, routing, traffic and tolls.'}
            </p>
          ) : rs.status === 'error' && rs.key === key ? (
            <p className="text-destructive border-t px-4 py-2 text-[13px]">Google routing failed ({rs.error}). Prices use estimated distances until it succeeds.</p>
          ) : null}
        </section>

        <div className="order-3 grid gap-5 @5xl:order-none @5xl:col-start-2 @5xl:row-start-2 @6xl:grid-cols-2">
          <Ticket q={q} route={route} />
          <div className="grid content-start gap-5">
            <Economics q={q} />
            <MarketCheck q={q} />
          </div>
        </div>
      </div>

      <SavedQuotes />

      <div className="bg-foreground text-background sticky bottom-0 z-20 -mx-1 flex items-center justify-between rounded-t-xl px-4 py-2.5 @5xl:hidden">
        <span className="text-sm">
          Total <b className="text-base font-semibold tabular-nums">{aed(q.price.total, 2)}</b>
        </span>
        <span className="text-sm">
          Margin <b className="tabular-nums">{fmt(q.mpct, 1)}%</b>
        </span>
      </div>
    </div>
  )
}
