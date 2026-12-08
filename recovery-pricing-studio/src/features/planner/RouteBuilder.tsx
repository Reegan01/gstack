import { ArrowDownUp, Plus, X } from 'lucide-react'
import { Field, NumInput, SimpleSelect } from '@/components/field'
import { Button } from '@/components/ui/button'
import { CLASSES, SERVICES } from '@/domain/catalog'
import { pairKey, pairLabelOf } from '@/domain/gazetteer'
import { pairLabel, rowPrice } from '@/domain/planner'
import type { ClassId, Loc, RoadLegs, RouteRow, ServiceId } from '@/domain/types'
import { aed, fmt } from '@/lib/format'
import { cn } from '@/lib/utils'
import { PlaceSearch } from '@/maps/PlaceSearch'
import { uid } from '@/store/studio'
import { useSheet } from './use-sheet'

export interface Draft {
  from: Loc | null
  to: Loc | null
  cls: ClassId
  svc: ServiceId
  jobs: number
  current: number | ''
  /** Driven legs measured by Google for the preview */
  road: RoadLegs | null
}

export const emptyDraft = (): Draft => ({ from: null, to: null, cls: 'car', svc: 'flat', jobs: 10, current: '', road: null })

export function draftRow(x: Draft, ref = 'New'): RouteRow {
  return {
    id: 'draft', ref, fromText: x.from?.name ?? '', toText: x.to?.name ?? '', from: x.from, to: x.to, fromMatch: 'manual', toMatch: 'manual',
    cls: x.cls, svc: x.svc, kmOv: '', road: x.road, current: x.current, jobs: x.jobs, price: '', notes: '',
  }
}

/** Plan a new route with Google Places (or a click on the map), see every cost fact and the profit, then add it to the list. */
export function RouteBuilder({
  draft,
  setDraft,
  pick,
  setPick,
  onAdded,
}: {
  draft: Draft
  setDraft: (fn: (x: Draft) => Draft) => void
  pick: 'from' | 'to' | null
  setPick: (p: 'from' | 'to' | null) => void
  onAdded: (id: string) => void
}) {
  const { d, sh, edit } = useSheet()
  if (!sh) return null
  const home = d.clients.find((c) => c.id === sh.client)
  const extras = [
    ...(home?.addr ? [{ label: home.name, loc: home.addr }] : []),
    ...d.clients.filter((c) => c.addr && c.id !== home?.id).map((c) => ({ label: c.name, loc: c.addr! })),
  ]
  const p = draft.from && draft.to ? rowPrice(d, sh, draftRow(draft)) : null
  // One row per route: same areas (either way), vehicle and service is the same route.
  const dup = draft.from && draft.to ? sh.rows.find((r) => r.from && r.to && pairKey(r.from, r.to, r.cls, r.svc) === pairKey(draft.from!, draft.to!, draft.cls, draft.svc)) : undefined
  const set = (patch: Partial<Draft>) => setDraft((x) => ({ ...x, ...patch }))
  const facts: [string, string, string?][] = p
    ? [
        ['Tow distance', `${fmt(p.km)} km`, p.kmSrc === 'google' ? 'Google road' : 'estimate'],
        ['Empty running', `${fmt(p.dead + p.ret)} km`, `from ${p.depot.name}${p.backhaul ? `, ${fmt(p.backhaul * 100)}% backhaul` : ''}`],
        ...(p.partner
          ? ([['Partner price', aed(p.partner.price), `${p.partner.name}${p.partner.how === 'estimate' ? ' · estimate' : p.partner.how === 'broader' ? ' · broader rule' : ''}`]] as [string, string, string][])
          : ([
              ['Diesel', aed(p.fuel), `${fmt(p.litres, 1)} L × ${d.settings.diesel.toFixed(2)}`],
              ['Crew', aed(p.crew), `${fmt(p.hours, 1)} h`],
              ['Wear & tyres', aed(p.wear)],
              ['Overhead & handling', aed(p.oh + p.handling)],
            ] as [string, string, string?][])),
        ['Cost per job', aed(p.cost)],
        ['Market', aed(Math.round(p.market / 5) * 5), 'median'],
        ['Tolls (passed through)', aed(p.tolls)],
        ...(sh.mode === 'optimise' ? ([['Client keeps the route', `${fmt(p.keep * 100)}%`, 'retention model']] as [string, string, string][]) : []),
      ]
    : []

  return (
    <section aria-labelledby="pl-builder" className="bg-card grid gap-3 rounded-lg border p-4">
      <div className="flex items-center justify-between">
        <h2 id="pl-builder" className="text-base font-semibold">
          Route builder
        </h2>
        {(draft.from || draft.to) && (
          <Button variant="ghost" size="sm" onClick={() => (setDraft(() => emptyDraft()), setPick(null))}>
            <X /> Clear
          </Button>
        )}
      </div>
      <Field label="From" htmlFor="rb-from">
        <PlaceSearch id="rb-from" badge="A" value={draft.from} placeholder="Search Google Places or click the map" depots={d.depots} extras={extras}
          onChange={(l) => set({ from: l, road: null })} picking={pick === 'from'} onPickOnMap={() => setPick(pick === 'from' ? null : 'from')} />
      </Field>
      <div className="-my-1 flex justify-center">
        <Button variant="ghost" size="sm" aria-label="Swap from and to" onClick={() => setDraft((x) => ({ ...x, from: x.to, to: x.from, road: null }))}>
          <ArrowDownUp /> Swap
        </Button>
      </div>
      <Field label="To" htmlFor="rb-to">
        <PlaceSearch id="rb-to" badge="B" value={draft.to} placeholder="Search Google Places or click the map" depots={d.depots} extras={extras}
          onChange={(l) => set({ to: l, road: null })} picking={pick === 'to'} onPickOnMap={() => setPick(pick === 'to' ? null : 'to')} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Vehicle" htmlFor="rb-cls">
          <SimpleSelect<ClassId> id="rb-cls" value={draft.cls} onChange={(v) => set({ cls: v })} options={CLASSES.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Service" htmlFor="rb-svc">
          <SimpleSelect<ServiceId> id="rb-svc" value={draft.svc} onChange={(v) => set({ svc: v })} options={SERVICES.filter((s) => s.tow).map((s) => ({ value: s.id, label: s.name }))} />
        </Field>
        <Field label="Jobs per month" htmlFor="rb-jobs">
          <NumInput id="rb-jobs" value={draft.jobs} min={0} onCommit={(v) => set({ jobs: Math.max(0, Math.round(Number(v) || 0)) })} />
        </Field>
        <Field label="Client's current price" htmlFor="rb-cur" hint="Optional">
          <NumInput id="rb-cur" value={draft.current} allowEmpty min={0} placeholder="none" onCommit={(v) => set({ current: v })} />
        </Field>
      </div>

      {p ? (
        <div className="grid gap-2 border-t pt-3">
          <p className="text-muted-foreground text-[12px]">{pairLabel(p)}</p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-[13px]">
            {facts.map(([k, v, sub]) => (
              <div key={k} className="contents">
                <dt className={cn(k === 'Cost per job' && 'font-semibold')}>
                  {k} {sub ? <span className="text-muted-foreground text-[11px]">· {sub}</span> : null}
                </dt>
                <dd className={cn('text-right tabular-nums', k === 'Cost per job' && 'font-semibold')}>{v}</dd>
              </div>
            ))}
          </dl>
          <div className="bg-muted/50 grid grid-cols-3 gap-2 rounded-md p-2.5 text-center">
            <div>
              <div className="text-muted-foreground text-[11px]">Proposed</div>
              <div className="font-semibold tabular-nums">{aed(p.proposed)}</div>
            </div>
            <div>
              <div className="text-muted-foreground text-[11px]">Margin</div>
              <div className={cn('font-semibold tabular-nums', p.marginNew < sh.target ? 'text-destructive' : 'text-good')}>{fmt(p.marginNew, 1)}%</div>
            </div>
            <div>
              <div className="text-muted-foreground text-[11px]">Profit / month</div>
              <div className="font-semibold tabular-nums">{aed(p.profitNew * draft.jobs)}</div>
            </div>
          </div>
          {dup ? (
            <div className="bg-muted grid gap-2 rounded-md p-2.5 text-[13px]">
              <p>
                <b>{dup.ref}</b> already covers {pairLabelOf(draft.from!, draft.to!)} for this vehicle and service. One price per area pair, both directions.
              </p>
              <Button variant="outline" size="sm" className="justify-self-start" onClick={() => (setDraft(() => emptyDraft()), onAdded(dup.id))}>
                Open {dup.ref}
              </Button>
            </div>
          ) : (
          <Button
            onClick={() => {
              const id = uid('row')
              edit((s) => void s.rows.push({ ...draftRow(draft, `R${String(s.rows.length + 1).padStart(3, '0')}`), id }))
              setDraft((x) => ({ ...emptyDraft(), from: x.from, cls: x.cls, svc: x.svc }))
              onAdded(id)
            }}
          >
            <Plus /> Add to {sh.name}
          </Button>
          )}
        </div>
      ) : (
        <p className="text-muted-foreground text-[13px]">Pick a pickup and drop-off to see distance, diesel, crew and wear cost, the proposed price and the profit.</p>
      )}
    </section>
  )
}
