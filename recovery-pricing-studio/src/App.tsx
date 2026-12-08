import * as React from 'react'
import { Fuel, Map as MapIcon } from 'lucide-react'
import { Toaster } from '@/components/ui/sonner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TooltipProvider } from '@/components/ui/tooltip'
import { FuelMarketView } from '@/features/fuel/FuelMarketView'
import { PartiesView } from '@/features/parties/PartiesView'
import { PriceListsView } from '@/features/price-lists/PriceListsView'
import { QuoteView } from '@/features/quote/QuoteView'
import { monthLabel } from '@/lib/format'
import { MapsProvider, useMaps } from '@/maps/maps'
import { useData } from '@/store/studio'

const VIEWS = [
  { id: 'quote', label: 'Quote' },
  { id: 'price-lists', label: 'Price lists' },
  { id: 'parties', label: 'Clients & partners' },
  { id: 'fuel-market', label: 'Fuel & market' },
] as const
type View = (typeof VIEWS)[number]['id']

function useHashView(): [View, (v: View) => void] {
  const read = () => (VIEWS.find((v) => `#${v.id}` === location.hash)?.id ?? 'quote') as View
  const [view, setView] = React.useState<View>(read)
  React.useEffect(() => {
    const on = () => setView(read())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return [view, (v) => (location.hash = v)]
}

function useSystemDark() {
  React.useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const forced = document.documentElement.dataset.theme
      document.documentElement.classList.toggle('dark', forced ? forced === 'dark' : mq.matches)
    }
    apply()
    mq.addEventListener('change', apply)
    const mo = new MutationObserver(apply)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      mq.removeEventListener('change', apply)
      mo.disconnect()
    }
  }, [])
}

function Header({ view, setView }: { view: View; setView: (v: View) => void }) {
  const d = useData()
  const maps = useMaps()
  return (
    <header className="bg-brand text-brand-foreground">
      <div className="chevron h-1.5" aria-hidden />
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-end gap-x-8 gap-y-3 px-[max(2vw,16px)] pt-4">
        <div className="grid gap-0.5 pb-3">
          <h1 className="font-heading text-[clamp(30px,3.6vw,42px)] leading-none font-bold tracking-tight">Recovery Pricing Studio</h1>
          <p className="text-sm font-medium opacity-80">{d.settings.company} · quotes, rate cards and partner pricing across the UAE</p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2 pb-3 text-sm font-semibold">
          <button onClick={() => setView('fuel-market')} className="flex items-center gap-1.5 rounded-full bg-black/85 px-3 py-1.5 text-white">
            <Fuel className="size-4" /> Diesel AED {d.settings.diesel.toFixed(2)} · {monthLabel(d.settings.fuelMonth)}
          </button>
          <span className="flex items-center gap-1.5 rounded-full bg-white/70 px-3 py-1.5 text-neutral-900">
            <MapIcon className="size-4" /> {maps.state === 'ready' ? 'Google Maps live' : maps.state === 'loading' ? 'Loading Google Maps' : 'Offline map'}
          </span>
        </div>
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none bg-transparent p-0" aria-label="Studio sections">
          {VIEWS.map((v) => (
            <TabsTrigger
              key={v.id}
              value={v.id}
              onClick={() => setView(v.id)}
              className="font-heading data-[state=active]:bg-background data-[state=active]:text-foreground h-11 flex-none rounded-t-xl rounded-b-none border-0 px-4 text-[17px] font-bold text-neutral-900 shadow-none data-[state=active]:shadow-none"
            >
              {v.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <span className="sr-only">Current section: {view}</span>
    </header>
  )
}

export default function App() {
  const [view, setView] = useHashView()
  useSystemDark()
  return (
    <MapsProvider>
      <TooltipProvider>
        <Tabs value={view} onValueChange={(v) => setView(v as View)} className="min-h-svh gap-0">
          <Header view={view} setView={setView} />
          <main className="mx-auto w-full max-w-[1440px] px-[max(2vw,16px)] pt-5 pb-10">
            <TabsContent value="quote">
              <QuoteView />
            </TabsContent>
            <TabsContent value="price-lists">
              <PriceListsView />
            </TabsContent>
            <TabsContent value="parties">
              <PartiesView />
            </TabsContent>
            <TabsContent value="fuel-market">
              <FuelMarketView />
            </TabsContent>
            <p className="text-muted-foreground mt-8 text-[13px]">
              Sample data: clients, partners, rates and market ranges are examples to replace with your own. Fuel prices are the official UAE rates for Nov and Dec 2026.
            </p>
          </main>
        </Tabs>
        <Toaster position="bottom-center" />
      </TooltipProvider>
    </MapsProvider>
  )
}
