import { ArrowDownUp } from 'lucide-react'
import { Field, NumInput, SimpleSelect } from '@/components/field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { CLASSES, SERVICE, SERVICES, termsLabel } from '@/domain/catalog'
import type { Ctx } from '@/domain/pricing'
import type { ClassId, Job, ServiceId } from '@/domain/types'
import { fmt } from '@/lib/format'
import { PlaceSearch } from '@/maps/PlaceSearch'
import { useData, useUpdate } from '@/store/studio'

function Toggle({ id, label, sub, checked, onChange }: { id: string; label: string; sub: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="hover:bg-muted/60 flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5">
      <span className="grid leading-tight">
        <span className="text-[15px] font-medium">{label}</span>
        <span className="text-muted-foreground text-xs">{sub}</span>
      </span>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </label>
  )
}

export function JobForm({ c, pick, setPick }: { c: Ctx; pick: 'from' | 'to' | null; setPick: (p: 'from' | 'to' | null) => void }) {
  const d = useData()
  const update = useUpdate()
  const j = d.job
  const s = d.settings
  const sv = SERVICE[j.svc]
  const set = <K extends keyof Job>(k: K, v: Job[K]) => update((x) => void (x.job[k] = v))
  const client = d.clients.find((x) => x.id === j.bill)
  const prov = d.providers.find((x) => x.id === j.fleet)
  const covered = !prov || prov.zones.includes(c.zf)
  // The billed client's address first, then every other company on file.
  const extras = [
    ...(client?.addr ? [{ label: client.name, loc: client.addr }] : []),
    ...d.clients.filter((x) => x.addr && x.id !== client?.id).map((x) => ({ label: x.name, loc: x.addr! })),
    ...d.providers.filter((x) => x.base).map((x) => ({ label: `${x.name} (provider)`, loc: x.base! })),
  ]

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="text-lg font-semibold">New quote</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Service" htmlFor="svc">
            <SimpleSelect<ServiceId> id="svc" value={j.svc} onChange={(v) => set('svc', v)} options={SERVICES.map((x) => ({ value: x.id, label: x.name }))} />
          </Field>
          <Field label="Vehicle" htmlFor="cls">
            <SimpleSelect<ClassId> id="cls" value={j.cls} onChange={(v) => set('cls', v)} options={CLASSES.map((x) => ({ value: x.id, label: x.name }))} />
          </Field>
        </div>

        <div className="grid gap-2">
          <Field label={sv.tow ? 'Pickup (from)' : 'Customer location'} htmlFor="loc-from">
            <PlaceSearch
              id="loc-from"
              badge="A"
              value={j.from}
              depots={d.depots}
              extras={extras}
              onChange={(l) => set('from', l)}
              picking={pick === 'from'}
              onPickOnMap={() => setPick(pick === 'from' ? null : 'from')}
            />
          </Field>
          {sv.tow && (
            <>
              <div className="flex justify-center">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => update((x) => void ([x.job.from, x.job.to] = [x.job.to, x.job.from]))}
                  aria-label="Swap pickup and drop-off"
                >
                  <ArrowDownUp /> Swap
                </Button>
              </div>
              <Field label="Drop-off (to)" htmlFor="loc-to">
                <PlaceSearch
                  id="loc-to"
                  badge="B"
                  value={j.to}
                  depots={d.depots}
                  extras={extras}
                  onChange={(l) => set('to', l)}
                  picking={pick === 'to'}
                  onPickOnMap={() => setPick(pick === 'to' ? null : 'to')}
                />
              </Field>
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Actual km" htmlFor="kmov" hint={sv.tow ? `${c.distSource === 'google' ? 'Google' : 'Est.'} ${fmt(c.distSource === 'manual' ? c.kmEst : c.km)} km` : 'Not used'}>
            <NumInput id="kmov" value={j.kmOv} allowEmpty min={0} disabled={!sv.tow} placeholder="auto" onCommit={(v) => set('kmOv', v)} />
          </Field>
          <Field label="Dispatch from" htmlFor="depot" hint={`${fmt(c.dead)} km to ${sv.tow ? 'pickup' : 'site'}`}>
            {prov?.base ? (
              <p id="depot" className="flex h-9 items-center truncate text-sm" title="The provider's trucks start at their base">
                {c.depot.name}
              </p>
            ) : (
              <SimpleSelect
                id="depot"
                value={j.depot}
                onChange={(v) => set('depot', v)}
                options={[{ value: 'auto', label: `Nearest (${c.depot.name})` }, ...d.depots.map((x) => ({ value: x.id, label: x.name }))]}
              />
            )}
          </Field>
        </div>

        <Separator />
        <div className="grid gap-0.5">
          <Toggle id="night" label="Night" sub={`22:00–06:00 · +${s.night}%`} checked={j.night} onChange={(v) => set('night', v)} />
          <Toggle id="weekend" label="Weekend / public holiday" sub={`+${s.weekend}%`} checked={j.weekend} onChange={(v) => set('weekend', v)} />
          <Toggle id="urgent" label="Priority response" sub={`Under 30 min ETA · +${s.urgent}%`} checked={j.urgent} onChange={(v) => set('urgent', v)} />
          <Toggle id="basement" label="Basement / car park extraction" sub={`+AED ${j.cls === 'hvy' ? 250 : 100}`} checked={j.basement} onChange={(v) => set('basement', v)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Waiting hours" htmlFor="wait">
            <NumInput id="wait" value={j.wait} min={0} step={0.5} onCommit={(v) => set('wait', Number(v) || 0)} />
          </Field>
          <Field label="Toll gates" htmlFor="gates" hint={c.tollSource === 'google' ? 'Google toll estimate used' : `Est. ${c.gatesEst} × AED ${s.toll}`}>
            <NumInput id="gates" value={j.gatesOv} allowEmpty min={0} step={1} placeholder="auto" onCommit={(v) => set('gatesOv', v)} />
          </Field>
        </div>

        <Separator />
        <Field
          label="Bill to"
          htmlFor="bill"
          hint={client ? `${termsLabel(client.terms)} · AED ${fmt(client.limit - client.out)} credit available` : 'Cash or card on completion'}
        >
          <SimpleSelect
            id="bill"
            value={j.bill}
            onChange={(v) => set('bill', v)}
            options={[{ value: 'retail', label: 'Walk-in / retail' }, ...d.clients.map((x) => ({ value: x.id, label: x.name, hint: 'corporate' }))]}
          />
        </Field>
        <Field
          label="Fulfilled by"
          htmlFor="fleet"
          hint={prov ? (covered ? `Covers ${prov.zones.join(', ')} · ~${prov.resp} min response` : `Does not cover zone ${c.zf}: check before assigning`) : 'Our own trucks and crew'}
        >
          <SimpleSelect
            id="fleet"
            value={j.fleet}
            onChange={(v) => set('fleet', v)}
            options={[{ value: 'own', label: 'Own fleet' }, ...d.providers.map((x) => ({ value: x.id, label: x.name, hint: 'provider' }))]}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Referred by" htmlFor="ref">
            <SimpleSelect
              id="ref"
              value={j.ref}
              onChange={(v) => set('ref', v)}
              options={[{ value: 'none', label: 'No referral' }, ...d.refs.map((x) => ({ value: x.id, label: x.name }))]}
            />
          </Field>
          <Field label="Plate / vehicle" htmlFor="plate">
            <Input id="plate" value={j.plate} placeholder="Dubai A 12345" onChange={(e) => set('plate', e.target.value)} />
          </Field>
        </div>
      </CardContent>
    </Card>
  )
}
