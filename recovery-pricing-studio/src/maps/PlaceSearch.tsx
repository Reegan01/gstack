import * as React from 'react'
import { Crosshair, Loader2, MapPin, Search, Warehouse } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PLACES } from '@/domain/catalog'
import { nearestZone, parseCoords, pinLoc } from '@/domain/geo'
import type { Depot, Loc } from '@/domain/types'
import { cn } from '@/lib/utils'
import { GooglePlaceSuggestions, resolvePrediction, type Suggestion } from './google-services'
import { useMaps } from './maps'

function score(p: Loc, q: string): number {
  const n = p.name.toLowerCase()
  const t = q.toLowerCase()
  if (n.startsWith(t)) return 4
  if (n.split(/[\s/(]+/).some((w) => w.startsWith(t))) return 3
  if (n.includes(t)) return 2
  if (`${p.area} ${p.zone}`.toLowerCase().includes(t)) return 1
  return 0
}

/**
 * Location picker: Google Places (New) suggestions when Maps is live, the studio's UAE presets,
 * company yards, and pasted coordinates or Google Maps links.
 */
export function PlaceSearch({
  id,
  badge,
  value,
  onChange,
  depots,
  onPickOnMap,
  picking,
}: {
  id: string
  badge: 'A' | 'B'
  value: Loc
  onChange: (l: Loc) => void
  depots: Depot[]
  onPickOnMap: () => void
  picking: boolean
}) {
  const { state } = useMaps()
  const [open, setOpen] = React.useState(false)
  const [q, setQ] = React.useState('')
  const [g, setG] = React.useState<{ items: Suggestion[]; loading: boolean }>({ items: [], loading: false })
  const onResults = React.useCallback((items: Suggestion[], loading: boolean) => setG({ items, loading }), [])

  const coords = parseCoords(q)
  const presets = React.useMemo(() => {
    const t = q.trim()
    if (!t) return PLACES.slice(0, 10)
    return PLACES.map((p) => [p, score(p, t)] as const)
      .filter(([, s]) => s > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([p]) => p)
  }, [q])
  const yards = depots.filter((d) => !q.trim() || d.name.toLowerCase().includes(q.trim().toLowerCase()))

  const pick = (l: Loc) => {
    onChange(l)
    setOpen(false)
    setQ('')
  }

  return (
    <div className="flex gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="h-auto min-h-11 flex-1 justify-start gap-3 px-2.5 py-1.5 text-left font-normal"
          >
            <span
              className={cn(
                'grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold',
                badge === 'A' ? 'bg-brand text-brand-foreground ring-2 ring-foreground' : 'bg-sign text-white',
              )}
            >
              {badge}
            </span>
            <span className="grid min-w-0">
              <span className="truncate text-[15px] font-semibold">{value.name}</span>
              <span className="text-muted-foreground truncate text-xs">
                {value.area} · zone {value.zone}
              </span>
            </span>
            <Search className="ml-auto opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) min-w-80 p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput placeholder="Area, landmark, address or lat,lng…" value={q} onValueChange={setQ} className="text-base" />
            {state === 'ready' && open ? <GooglePlaceSuggestions query={q} onResults={onResults} /> : null}
            <CommandList className="max-h-80">
              <CommandEmpty>No match. Paste coordinates or a Google Maps link, or pick on the map.</CommandEmpty>
              {coords ? (
                <CommandGroup heading="Coordinates">
                  <CommandItem value="coords" onSelect={() => pick(pinLoc(coords))}>
                    <Crosshair />
                    {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                    <span className="text-muted-foreground ml-auto text-xs">zone {nearestZone(coords)}</span>
                  </CommandItem>
                </CommandGroup>
              ) : null}
              {state === 'ready' && (g.items.length || g.loading) ? (
                <CommandGroup heading="Google Places">
                  {g.loading ? (
                    <div className="text-muted-foreground flex items-center gap-2 px-2 py-2 text-sm">
                      <Loader2 className="size-4 animate-spin" /> Searching…
                    </div>
                  ) : null}
                  {g.items.map((s) => (
                    <CommandItem
                      key={s.id}
                      value={`g-${s.id}`}
                      onSelect={async () => {
                        try {
                          pick(await resolvePrediction(s))
                        } catch {
                          toast.error('Could not load that place from Google')
                        }
                      }}
                    >
                      <MapPin />
                      <span className="grid min-w-0">
                        <span className="truncate">{s.main}</span>
                        <span className="text-muted-foreground truncate text-xs">{s.secondary}</span>
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
              {presets.length ? (
                <CommandGroup heading={q.trim() ? 'UAE locations' : 'Frequent locations'}>
                  {presets.map((p) => (
                    <CommandItem key={p.id} value={`p-${p.id}`} onSelect={() => pick(p)}>
                      <MapPin />
                      <span className="truncate">{p.name}</span>
                      <span className="text-muted-foreground ml-auto shrink-0 text-xs">
                        {p.area} · {p.zone}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
              {yards.length ? (
                <CommandGroup heading="Company yards">
                  {yards.map((d) => (
                    <CommandItem key={d.id} value={`y-${d.id}`} onSelect={() => pick({ ...pinLoc(d, d.name), area: 'Company yard', id: d.id })}>
                      <Warehouse />
                      {d.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <Button
        type="button"
        variant={picking ? 'default' : 'outline'}
        size="icon-lg"
        className="size-11 shrink-0"
        onClick={onPickOnMap}
        aria-pressed={picking}
        aria-label={`Pick ${badge === 'A' ? 'pickup' : 'drop-off'} on the map`}
        title="Pick on the map"
      >
        <Crosshair />
      </Button>
    </div>
  )
}
