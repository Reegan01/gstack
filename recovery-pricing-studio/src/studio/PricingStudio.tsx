import * as React from 'react'
import { Toaster } from '@/components/ui/sonner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { StudioData } from '@/domain/types'
import { ApiContext, SyncGate, SyncStatus, syncBlocks, useApi, useApiClient, useStudioApi } from '@/api/context'
import type { ApiConfig } from '@/api/client'
import { publicDealApi, staffDealApi } from '@/api/deals'
import { publicRates } from '@/api/rates'
import { RatesPortal } from '@/features/areas/RatesPortal'
import { ClientPortal } from '@/features/deals/ClientPortal'
import { DealsContext, type DealApi } from '@/features/deals/deal-io'
import { AreaCardsView } from '@/features/areas/AreaCardsView'
import { DealsView } from '@/features/deals/DealsView'
import { FuelMarketView } from '@/features/fuel/FuelMarketView'
import { PartiesView } from '@/features/parties/PartiesView'
import { PlannerView } from '@/features/planner/PlannerView'
import { PriceListsView } from '@/features/price-lists/PriceListsView'
import { QuoteView } from '@/features/quote/QuoteView'
import { monthLabel } from '@/lib/format'
import { cn } from '@/lib/utils'
import { MapsProvider, useMaps } from '@/maps/maps'
import { useData, useStudio } from '@/store/studio'
import { PRODUCT } from '@/lib/brand'

export const STUDIO_VIEWS = [
  { id: 'route-planner', label: 'Route price lists', render: () => <PlannerView /> },
  { id: 'negotiations', label: 'Client negotiations', render: () => <DealsView /> },
  { id: 'quote', label: 'Quote', render: () => <QuoteView /> },
  { id: 'price-lists', label: 'Rate cards', render: () => <PriceListsView /> },
  { id: 'area-prices', label: 'Area prices', render: () => <AreaCardsView /> },
  { id: 'parties', label: 'Clients & partners', render: () => <PartiesView /> },
  { id: 'fuel-market', label: 'Fuel, market & settings', render: () => <FuelMarketView /> },
] as const
export type StudioView = (typeof STUDIO_VIEWS)[number]['id']

export interface PricingStudioProps {
  /** Google Maps browser key. Enables Places search, driven routes, tolls and the live map. */
  mapsApiKey?: string
  /** Google Maps Map ID (needed for advanced markers outside development). */
  mapId?: string
  /** Sections to show, in order. Default: all. */
  views?: StudioView[]
  /** Uncontrolled starting section. */
  defaultView?: StudioView
  /** Controlled section. */
  view?: StudioView
  onViewChange?: (v: StudioView) => void
  /** 'hash' keeps the section in location.hash (standalone page); 'memory' leaves the host's URL alone. Default 'memory'. */
  routing?: 'hash' | 'memory'
  /** Starting data, e.g. loaded from your backend. Replaces what is stored locally. */
  initialData?: StudioData
  /** Called after every change with the full dataset, to save it in your backend. */
  onChange?: (data: StudioData) => void
  /** localStorage key for the browser copy of the data; null disables local persistence. */
  storageKey?: string | null
  /** 'inherit' follows a .dark class set by the host; the others force or follow the OS. */
  theme?: 'inherit' | 'light' | 'dark' | 'system'
  /** Show the studio's own title row. Default true. */
  header?: boolean
  title?: string
  className?: string
  /**
   * Page where clients open negotiation links (the link is this URL + #deal=…). Default: the current page.
   * Point it at a public route of your app that renders <NegotiationPortal />.
   */
  portalUrl?: string
  /**
   * The IATC pricing API (api/src/app.ts). With it the dataset lives in Neon and is shared by everyone
   * at IATC, negotiations and provider price sheets go through the server, and links carry only an id.
   * Without it everything stays in this browser and links carry their whole content.
   */
  api?: ApiConfig
  /** Custom negotiation storage (overrides the one from `api`). */
  dealApi?: DealApi
  /**
   * Show the client portal when the URL holds #deal= or #deal-id=. Default: on with routing 'hash'.
   * Hosts with their own router can render <NegotiationPortal /> on a public route instead.
   */
  portal?: boolean
}

/** Reads a client or provider link (#deal=, #deal-id=, #rates=, #rates-id=) from the address and follows changes. */
export function usePortalHash(enabled: boolean) {
  const read = (): { kind: 'deal' | 'rates'; code?: string; id?: string } | null => {
    if (!enabled || typeof location === 'undefined') return null
    const m = location.hash.match(/^#(deal|rates)(-id)?=([A-Za-z0-9._-]+)/)
    if (!m) return null
    const kind = m[1] as 'deal' | 'rates'
    return m[2] ? { kind, id: m[3] } : { kind, code: m[3] }
  }
  const [v, setV] = React.useState(read)
  React.useEffect(() => {
    if (!enabled) return
    const on = () => setV(read())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled])
  return v
}

function useHashView(enabled: boolean, ids: StudioView[], fallback: StudioView): [StudioView, (v: StudioView) => void] {
  const read = React.useCallback(() => (ids.find((v) => `#${v}` === location.hash) ?? fallback) as StudioView, [ids, fallback])
  const [view, setView] = React.useState<StudioView>(() => (enabled ? read() : fallback))
  React.useEffect(() => {
    if (!enabled) return
    const on = () => setView(read())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [enabled, read])
  return [view, (v) => (enabled ? (location.hash = v) : setView(v))]
}

function useSystemDark(on: boolean) {
  const [dark, setDark] = React.useState(() => on && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches)
  React.useEffect(() => {
    if (!on) return
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => setDark(mq.matches)
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [on])
  return dark
}

/** Wires host data in and out of the store. */
function useHostData(initialData: StudioData | undefined, onChange: PricingStudioProps['onChange'], storageKey: string | null | undefined) {
  const first = React.useRef(true)
  if (first.current) {
    first.current = false
    if (storageKey !== undefined) {
      // null: keep everything in memory only (the host saves through onChange).
      useStudio.persist.setOptions(storageKey === null ? { storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } } : { name: storageKey })
      if (storageKey) void useStudio.persist.rehydrate()
    }
    if (initialData) useStudio.getState().replace(initialData)
  }
  const cb = React.useRef(onChange)
  React.useEffect(() => void (cb.current = onChange), [onChange])
  React.useEffect(() => useStudio.subscribe((s, prev) => s.data !== prev.data && cb.current?.(s.data)), [])
}

function Status() {
  const d = useData()
  const maps = useMaps()
  const { sync } = useApi()
  return (
    <span className="text-muted-foreground text-[13px]">
      Diesel AED {d.settings.diesel.toFixed(2)} ({monthLabel(d.settings.fuelMonth)}) · {maps.state === 'ready' ? 'Google Maps live' : maps.state === 'loading' ? 'Loading Google Maps' : maps.state === 'failed' ? 'Google Maps failed' : 'Offline map'}
      {sync && <> · <SyncStatus /></>}
    </span>
  )
}

/** The whole pricing studio as one component, for a standalone page or inside another app. */
export function PricingStudio({
  mapsApiKey,
  mapId,
  views,
  defaultView,
  view: controlled,
  onViewChange,
  routing = 'memory',
  initialData,
  onChange,
  storageKey,
  theme = 'inherit',
  header = true,
  title = PRODUCT,
  className,
  portalUrl,
  api,
  dealApi,
  portal,
}: PricingStudioProps) {
  useHostData(initialData, onChange, storageKey)
  const link = usePortalHash(portal ?? routing === 'hash')
  // A client or provider opening their link is not IATC staff: no dataset sync on those pages.
  const apiCtx = useStudioApi(api, !link)
  const client = apiCtx.client
  const deals = React.useMemo(() => ({ portalUrl, api: dealApi ?? (client ? (link ? publicDealApi(client) : staffDealApi(client)) : undefined) }), [portalUrl, dealApi, client, link])
  const rates = React.useMemo(() => (client ? publicRates(client) : null), [client])
  const shown = React.useMemo(() => STUDIO_VIEWS.filter((v) => !views || views.includes(v.id)), [views])
  const ids = React.useMemo(() => shown.map((v) => v.id), [shown])
  const [own, setOwn] = useHashView(routing === 'hash' && controlled === undefined, ids, defaultView ?? ids[0])
  const view = controlled ?? own
  const setView = (v: StudioView) => (onViewChange?.(v), controlled === undefined && setOwn(v))
  const sysDark = useSystemDark(theme === 'system')
  const dark = theme === 'dark' || (theme === 'system' && sysDark)

  return (
    <div className={cn('rps-root bg-background text-foreground @container font-sans', dark && 'dark', className)}>
      <MapsProvider apiKey={mapsApiKey} mapId={mapId}>
        <ApiContext.Provider value={apiCtx}>
        <DealsContext.Provider value={deals}>
        <TooltipProvider>
          {link?.kind === 'deal' ? (
            <ClientPortal code={link.code} id={link.id} />
          ) : link?.kind === 'rates' ? (
            <RatesPortal code={link.code} id={link.id} api={rates} />
          ) : (
          <>
          <SyncGate />
          {!syncBlocks(apiCtx.sync) && (
          <Tabs value={view} onValueChange={(v) => setView(v as StudioView)} className="gap-0">
            <div className="flex flex-wrap items-end gap-x-6 gap-y-2 border-b px-4 pt-3">
              {header && (
                <div className="grid gap-0.5 pb-2">
                  <h1 className="text-lg font-semibold">{title}</h1>
                  <Status />
                </div>
              )}
              <TabsList variant="line" className="h-auto max-w-full justify-start gap-1 overflow-x-auto bg-transparent p-0" aria-label="Studio sections">
                {shown.map((v) => (
                  <TabsTrigger key={v.id} value={v.id} className="h-10 flex-none px-3">
                    {v.label}
                  </TabsTrigger>
                ))}
              </TabsList>
              {!header && (
                <div className="ml-auto pb-2.5">
                  <Status />
                </div>
              )}
            </div>
            <div className="px-4 pt-4 pb-8">
              {shown.map((v) => (
                <TabsContent key={v.id} value={v.id}>
                  {v.render()}
                </TabsContent>
              ))}
            </div>
          </Tabs>
          )}
          </>
          )}
          <Toaster position="bottom-center" />
        </TooltipProvider>
        </DealsContext.Provider>
        </ApiContext.Provider>
      </MapsProvider>
    </div>
  )
}

export interface NegotiationPortalProps {
  /** Packet code from a #deal= or #rates= link; read from the address when omitted. */
  code?: string
  /** Id from a #deal-id= or #rates-id= link (needs the API); read from the address when omitted. */
  id?: string
  /** Which link the code or id is for (default 'deal'); read from the address when omitted. */
  kind?: 'deal' | 'rates'
  /** The IATC pricing API; only its public routes are used here. */
  api?: Pick<ApiConfig, 'url' | 'fetch'>
  /** Custom negotiation storage (overrides the one from `api`). */
  dealApi?: DealApi
  mapsApiKey?: string
  mapId?: string
  theme?: PricingStudioProps['theme']
  className?: string
}

/**
 * The page clients and providers open from their link, for a public route of the host app: a
 * client's negotiation (#deal…) or a provider's price sheet (#rates…). It shows only that: no costs,
 * margins or other IATC data.
 */
export function NegotiationPortal({ code, id, kind = 'deal', api, dealApi, mapsApiKey, mapId, theme = 'inherit', className }: NegotiationPortalProps) {
  const fromHash = usePortalHash(code === undefined && id === undefined)
  const client = useApiClient(api)
  const deals = React.useMemo(() => ({ api: dealApi ?? (client ? publicDealApi(client) : undefined) }), [dealApi, client])
  const rates = React.useMemo(() => (client ? publicRates(client) : null), [client])
  const sysDark = useSystemDark(theme === 'system')
  const dark = theme === 'dark' || (theme === 'system' && sysDark)
  const link = code || id ? { kind, code, id } : fromHash
  return (
    <div className={cn('rps-root bg-background text-foreground @container font-sans', dark && 'dark', className)}>
      <MapsProvider apiKey={mapsApiKey} mapId={mapId}>
        <DealsContext.Provider value={deals}>
          <TooltipProvider>
            {link?.kind === 'rates' ? (
              <RatesPortal code={link.code} id={link.id} api={rates} />
            ) : link ? (
              <ClientPortal code={link.code} id={link.id} />
            ) : (
              <p className="text-muted-foreground p-6">Open the link you received from IATC.</p>
            )}
            <Toaster position="bottom-center" />
          </TooltipProvider>
        </DealsContext.Provider>
      </MapsProvider>
    </div>
  )
}
