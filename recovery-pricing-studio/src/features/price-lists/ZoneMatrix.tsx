import * as React from 'react'
import { Eraser, Loader2, Route } from 'lucide-react'
import { toast } from 'sonner'
import { SimpleSelect } from '@/components/field'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CLASSES, ZONE, ZONES } from '@/domain/catalog'
import { cellPrice, marketZone, ownCostZone, zoneKey } from '@/domain/pricing'
import type { ClassId, PriceList, ZoneId } from '@/domain/types'
import { fmt } from '@/lib/format'
import { useZoneMatrix } from '@/maps/google-services'
import { useMaps } from '@/maps/maps'
import { useData, useUpdate } from '@/store/studio'

function MeasureButton() {
  const measure = useZoneMatrix()
  const update = useUpdate()
  const [busy, setBusy] = React.useState(false)
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        try {
          const km = await measure(ZONES.map((z) => ({ id: z.id, lat: z.lat, lng: z.lng })))
          update((x) => void (x.zoneKm = km))
          toast.success(`Measured ${Object.keys(km).length} zone pairs with Google Route Matrix`)
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Route Matrix failed')
        } finally {
          setBusy(false)
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <Route />} Measure road km with Google
    </Button>
  )
}

function CellInput({ L, li, cls, a, b }: { L: PriceList; li: number; cls: ClassId; a: ZoneId; b: ZoneId }) {
  const d = useData()
  const update = useUpdate()
  const cp = cellPrice(d, L, cls, a, b)
  const [draft, setDraft] = React.useState<string | null>(null)
  let tint = ''
  let title = `${ZONE[a].name} → ${ZONE[b].name}: ${fmt(cp.km)} km`
  if (d.ui.heat === 'market') {
    const m = marketZone(d, cls, cp.km)
    const r = cp.value / m.med
    tint = r < 0.9 ? 'color-mix(in srgb, var(--color-sign) 22%, transparent)' : r > 1.1 ? 'color-mix(in srgb, var(--destructive) 20%, transparent)' : ''
    title += ` · market median ${fmt(m.med)}`
  } else {
    const cost = ownCostZone(d, cls, cp.km)
    const mg = ((cp.value - cost) / cp.value) * 100
    tint =
      mg < 10
        ? 'color-mix(in srgb, var(--destructive) 22%, transparent)'
        : mg < d.settings.target
          ? 'color-mix(in srgb, var(--color-brand) 35%, transparent)'
          : 'color-mix(in srgb, var(--color-good) 20%, transparent)'
    title += ` · own-fleet margin ${fmt(mg)}%`
  }
  const commit = (raw: string) => {
    setDraft(null)
    const v = raw.trim() === '' ? null : Number(raw)
    if (v != null && !Number.isFinite(v)) return
    update((x) => {
      const M = (x.lists[li].ov[cls] ??= {})
      const keys = [zoneKey(a, b), ...(x.ui.mirror && a !== b ? [zoneKey(b, a)] : [])]
      for (const k of keys) {
        if (v == null || v === cp.computed) delete M[k]
        else M[k] = v
      }
    })
  }
  return (
    <input
      aria-label={`${cls} ${a} to ${b}`}
      title={title}
      inputMode="decimal"
      className={`h-10 w-[5.2rem] rounded-md border px-2 text-right text-[15px] tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${cp.overridden ? 'border-foreground font-bold' : 'border-transparent'}`}
      style={{ background: tint || undefined }}
      value={draft ?? String(cp.value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') setDraft(null)
      }}
    />
  )
}

export function ZoneMatrix({ L, li }: { L: PriceList; li: number }) {
  const d = useData()
  const update = useUpdate()
  const maps = useMaps()
  const cls = L.rates[d.ui.mxClass]?.on ? d.ui.mxClass : (CLASSES.find((c) => L.rates[c.id]?.on)?.id ?? 'car')
  const nOv = Object.keys(L.ov[cls] ?? {}).length
  const measured = Object.keys(d.zoneKm).length > 0

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <ToggleGroup
          type="single"
          variant="outline"
          value={cls}
          onValueChange={(v) => v && update((x) => void (x.ui.mxClass = v as ClassId))}
          className="flex-wrap"
          aria-label="Vehicle class"
        >
          {CLASSES.filter((c) => L.rates[c.id]?.on).map((c) => (
            <ToggleGroupItem key={c.id} value={c.id} className="h-9 px-3">
              {c.short}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="w-48">
          <SimpleSelect
            aria-label="Cell colouring"
            value={d.ui.heat}
            onChange={(v) => update((x) => void (x.ui.heat = v))}
            options={[
              { value: 'market', label: 'Colour vs market' },
              { value: 'margin', label: 'Colour by own-fleet margin' },
            ]}
          />
        </div>
        <div className="flex items-center gap-2">
          <Switch id="mirror" checked={d.ui.mirror} onCheckedChange={(v) => update((x) => void (x.ui.mirror = v))} />
          <Label htmlFor="mirror">Same price both ways</Label>
        </div>
      </div>
      {L.basis !== 'zone' && (
        <p className="bg-muted rounded-lg px-3 py-2 text-sm">
          This list prices by kilometre, so quotes use the rate table. The matrix below shows what each zone pair would cost; switch the pricing basis to “Zone matrix” under Terms to bill
          from it.
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className="bg-muted sticky left-0 z-10 px-2 py-2 text-left font-semibold">From \ To</th>
              {ZONES.map((z) => (
                <th key={z.id} className="bg-muted px-1 py-2 text-right font-semibold" title={z.name}>
                  {z.id}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ZONES.map((a) => (
              <tr key={a.id} className="border-t">
                <th className="bg-card sticky left-0 z-10 px-2 py-1 text-left font-semibold whitespace-nowrap" title={a.name}>
                  {a.id} <span className="text-muted-foreground hidden font-normal @6xl:inline">{a.name}</span>
                </th>
                {ZONES.map((b) => (
                  <td key={b.id} className="p-0.5 text-right">
                    <CellInput L={L} li={li} cls={cls} a={a.id} b={b.id} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="text-muted-foreground flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
        {d.ui.heat === 'market' ? (
          <>
            <span><i className="mr-1 inline-block size-3 rounded-sm align-middle" style={{ background: 'color-mix(in srgb, var(--color-sign) 22%, transparent)' }} />Over 10% under market median</span>
            <span><i className="mr-1 inline-block size-3 rounded-sm align-middle" style={{ background: 'color-mix(in srgb, var(--destructive) 20%, transparent)' }} />Over 10% above</span>
          </>
        ) : (
          <>
            <span><i className="mr-1 inline-block size-3 rounded-sm align-middle" style={{ background: 'color-mix(in srgb, var(--destructive) 22%, transparent)' }} />Margin under 10%</span>
            <span><i className="mr-1 inline-block size-3 rounded-sm align-middle" style={{ background: 'color-mix(in srgb, var(--color-brand) 35%, transparent)' }} />Under {d.settings.target}% target</span>
            <span><i className="mr-1 inline-block size-3 rounded-sm align-middle" style={{ background: 'color-mix(in srgb, var(--color-good) 20%, transparent)' }} />At or above target</span>
          </>
        )}
        <span><b className="text-foreground">Bold</b> = agreed override ({nOv})</span>
        <span>{measured ? 'Distances: Google road km' : `Distances: straight line × ${d.settings.road}`}</span>
        <span className="ml-auto flex gap-2">
          {maps.state === 'ready' && <MeasureButton />}
          <Button variant="outline" size="sm" disabled={!nOv} onClick={() => update((x) => void delete x.lists[li].ov[cls])}>
            <Eraser /> Clear overrides
          </Button>
        </span>
      </div>
    </div>
  )
}
