import { Plus, Trash2 } from 'lucide-react'
import { Field, NumInput, SimpleSelect } from '@/components/field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { CLASSES } from '@/domain/catalog'
import { bandRange } from '@/domain/planner'
import { monthLabel } from '@/lib/format'
import { uid, useUpdate } from '@/store/studio'
import { useSheet } from './use-sheet'

/** Cost inputs and the distance-band increase rules for the open sheet. */
export function Assumptions() {
  const { d, sh, edit } = useSheet()
  const update = useUpdate()
  if (!sh) return null
  const bands = [...sh.bands].sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity))

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="text-base font-semibold">Costing & increase rules</CardTitle>
        <CardDescription>Every route is costed from yard to pickup, the tow, and back to the yard.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <Field label="How to set prices" htmlFor="pl-mode">
          <SimpleSelect
            id="pl-mode"
            value={sh.mode}
            onChange={(v) => edit((s) => void (s.mode = v))}
            options={[
              { value: 'increase', label: 'Raise current prices by distance' },
              { value: 'margin', label: 'Cost plus expected margin' },
              { value: 'optimise', label: 'Smart: best expected profit' },
            ]}
          />
        </Field>
        {sh.mode === 'optimise' && (
          <div className="bg-muted/40 grid gap-3 rounded-md border p-3">
            <p className="text-muted-foreground text-[12px] leading-snug">
              Each route gets the price with the highest expected profit: jobs × chance the client keeps the route × (price − cost), within the band caps below,
              the market ceiling and the minimum margin. A list-wide limit holds back increases where they earn least.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Client price sensitivity" htmlFor="pl-sens">
                <SimpleSelect
                  id="pl-sens"
                  value={sh.opt.sens}
                  onChange={(v) => edit((s) => void (s.opt.sens = v))}
                  options={[
                    { value: 'low', label: 'Low (locked-in)' },
                    { value: 'medium', label: 'Medium' },
                    { value: 'high', label: 'High (shops around)' },
                  ]}
                />
              </Field>
              <Field label="List average increase ≤ %" htmlFor="pl-avg" hint="0 = no limit">
                <NumInput id="pl-avg" value={sh.opt.avgCap} onCommit={(v) => edit((s) => void (s.opt.avgCap = Math.max(0, Number(v) || 0)))} />
              </Field>
            </div>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>Never above the market high</span>
              <Switch checked={sh.opt.ceiling} onCheckedChange={(v) => edit((s) => void (s.opt.ceiling = v))} />
            </label>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Diesel AED / L" htmlFor="pl-diesel" hint={`Official price, ${monthLabel(d.settings.fuelMonth)}`}>
            <NumInput id="pl-diesel" value={d.settings.diesel} step={0.01} onCommit={(v) => update((x) => void (x.settings.diesel = Number(v) || 0))} />
          </Field>
          <Field label="Expected margin %" htmlFor="pl-target" hint={sh.mode === 'margin' ? 'Every route is priced at this' : 'Routes with no current price'}>
            <NumInput id="pl-target" value={sh.target} onCommit={(v) => edit((s) => void (s.target = Math.min(90, Math.max(0, Number(v) || 0))))} />
          </Field>
          <Field label="Minimum margin %" htmlFor="pl-floor" hint="No route is proposed below this">
            <NumInput id="pl-floor" value={sh.floor} onCommit={(v) => edit((s) => void (s.floor = Math.min(90, Number(v) || 0)))} />
          </Field>
          <Field label="Round prices to AED" htmlFor="pl-round">
            <NumInput id="pl-round" value={sh.round} onCommit={(v) => edit((s) => void (s.round = Math.max(0, Number(v) || 0)))} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Routes run by" htmlFor="pl-fleet" hint={sh.fleet === 'own' ? 'Our trucks from the nearest yard' : 'Their agreed price is our cost'}>
            <SimpleSelect
              id="pl-fleet"
              value={sh.fleet}
              onChange={(v) => edit((s) => void (s.fleet = v))}
              options={[{ value: 'own', label: 'Own fleet' }, ...d.providers.map((p) => ({ value: p.id, label: p.name }))]}
            />
          </Field>
          <Field label="Between emirates +%" htmlFor="pl-cross" hint="On top of the distance band">
            <NumInput id="pl-cross" value={sh.cross} onCommit={(v) => edit((s) => void (s.cross = Number(v) || 0))} />
          </Field>
        </div>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            <span className="font-semibold">Cost the empty run back to the yard</span>
            <span className="text-muted-foreground block text-[13px]">Turn off if trucks usually pick up another job near the drop.</span>
          </span>
          <Switch checked={sh.returnLeg} onCheckedChange={(v) => edit((s) => void (s.returnLeg = v))} />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            <span className="font-semibold">Count return loads (backhaul)</span>
            <span className="text-muted-foreground block text-[13px]">Discounts the empty return by the chance of a pickup from this list within 15 km of the drop.</span>
          </span>
          <Switch checked={sh.backhaul} disabled={!sh.returnLeg} onCheckedChange={(v) => edit((s) => void (s.backhaul = v))} />
        </label>

        <fieldset className="grid gap-2">
          <legend className="text-muted-foreground mb-1 text-[13px] font-semibold">Truck fuel use, L / 100 km (shared with quotes)</legend>
          <div className="grid grid-cols-3 gap-2">
            {CLASSES.map((c) => (
              <label key={c.id} className="grid gap-1 text-[13px]">
                <span className="truncate">{c.short}</span>
                <NumInput
                  value={d.fleet[c.id].lpk}
                  aria-label={`${c.name} litres per 100 km`}
                  className="h-8"
                  onCommit={(v) => update((x) => void (x.fleet[c.id].lpk = Number(v) || 0))}
                />
              </label>
            ))}
          </div>
        </fieldset>

        {sh.mode !== 'margin' && <fieldset className="grid gap-2">
          <legend className="text-muted-foreground mb-1 text-[13px] font-semibold">
            {sh.mode === 'optimise' ? 'Largest increase allowed, by tow distance' : "Increase on the client's current price, by tow distance"}
          </legend>
          {bands.map((b) => (
            <div key={b.id} className="grid grid-cols-[minmax(0,1fr)_84px_72px_32px] items-end gap-2">
              <label className="grid gap-1 text-[13px]">
                <span className="text-muted-foreground">{bandRange(sh, b)}</span>
                <Input value={b.label} className="h-8" aria-label="Band name" onChange={(e) => edit((s) => void (s.bands.find((x) => x.id === b.id)!.label = e.target.value))} />
              </label>
              <label className="grid gap-1 text-[13px]">
                <span className="text-muted-foreground">Up to km</span>
                {b.upTo == null ? (
                  <span className="text-muted-foreground flex h-8 items-center px-1 text-sm">and over</span>
                ) : (
                  <NumInput
                    value={b.upTo}
                    className="h-8"
                    aria-label={`${b.label} upper distance`}
                    onCommit={(v) => edit((s) => void (s.bands.find((x) => x.id === b.id)!.upTo = Math.max(1, Number(v) || 1)))}
                  />
                )}
              </label>
              <label className="grid gap-1 text-[13px]">
                <span className="text-muted-foreground">{sh.mode === 'optimise' ? 'Max %' : 'Increase %'}</span>
                <NumInput value={b.pct} className="h-8" aria-label={`${b.label} increase`} onCommit={(v) => edit((s) => void (s.bands.find((x) => x.id === b.id)!.pct = Number(v) || 0))} />
              </label>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Remove ${b.label} band`}
                disabled={b.upTo == null || bands.length < 2}
                onClick={() => edit((s) => void (s.bands = s.bands.filter((x) => x.id !== b.id)))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            className="justify-self-start"
            onClick={() =>
              edit((s) => {
                const fixed = s.bands.filter((x) => x.upTo != null).map((x) => x.upTo!)
                const top = fixed.length ? Math.max(...fixed) : 0
                s.bands.push({ id: uid('b'), label: 'New band', upTo: top + 50, pct: 8 })
              })
            }
          >
            <Plus /> Add distance band
          </Button>
        </fieldset>}
      </CardContent>
    </Card>
  )
}
