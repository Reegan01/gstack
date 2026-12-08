import * as React from 'react'
import { Copy, Navigation, Plus, Trash2 } from 'lucide-react'
import { Field, SimpleSelect } from '@/components/field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { EMIRATE_CODE, EMIRATES, PLACES } from '@/domain/catalog'
import { pairLabelOf } from '@/domain/gazetteer'
import { pinLoc } from '@/domain/geo'
import { duplicateGroups, pairLabel, rowPrice, sheetSummary } from '@/domain/planner'
import { seedSheet } from '@/domain/seed'
import type { RouteSheet } from '@/domain/types'
import { aed, fmt, gmapsDir, signed } from '@/lib/format'
import { cn } from '@/lib/utils'
import { RouteFetcher } from '@/maps/google-services'
import { useMaps, useRoute } from '@/maps/maps'
import { RouteMap } from '@/maps/RouteMap'
import { today, uid, useUpdate } from '@/store/studio'
import { Assumptions } from './Assumptions'
import { CostTable } from './CostTable'
import { Proposal } from './Proposal'
import { draftRow, emptyDraft, RouteBuilder, type Draft } from './RouteBuilder'
import { useSheet } from './use-sheet'
import { Workflow } from './Workflow'

const keyOf = (pts: { lat: number; lng: number }[]) => pts.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|')

function blankSheet(client: string | null): RouteSheet {
  const y = new Date().getFullYear() + 1
  return { ...seedSheet(), id: uid('S'), name: 'New route price list', client, status: 'draft', from: `${y}-01-01`, to: `${y}-12-31`, rows: [], created: today() }
}

function SheetBar() {
  const { d, sh, edit } = useSheet()
  const update = useUpdate()
  if (!sh) return null
  const open = (s: RouteSheet) => update((x) => void (x.sheets.push(s), (x.ui.sheet = s.id)))
  return (
    <div className="grid gap-3 @4xl:grid-cols-[minmax(0,220px)_minmax(0,1fr)_minmax(0,200px)_150px_150px_auto] @4xl:items-end">
      <Field label="Route price list" htmlFor="pl-sheet">
        <SimpleSelect id="pl-sheet" value={sh.id} onChange={(v) => update((x) => void (x.ui.sheet = v))} options={d.sheets.map((s) => ({ value: s.id, label: s.name }))} />
      </Field>
      <Field label="Name" htmlFor="pl-name">
        <Input id="pl-name" value={sh.name} onChange={(e) => edit((s) => void (s.name = e.target.value))} />
      </Field>
      <Field label="Client" htmlFor="pl-client">
        <SimpleSelect
          id="pl-client"
          value={sh.client ?? 'none'}
          onChange={(v) => edit((s) => void (s.client = v === 'none' ? null : v))}
          options={[{ value: 'none', label: 'No client yet' }, ...d.clients.map((c) => ({ value: c.id, label: c.name }))]}
        />
      </Field>
      <Field label="Valid from" htmlFor="pl-from">
        <Input id="pl-from" type="date" value={sh.from} onChange={(e) => edit((s) => void (s.from = e.target.value))} />
      </Field>
      <Field label="Valid to" htmlFor="pl-to">
        <Input id="pl-to" type="date" value={sh.to} onChange={(e) => edit((s) => void (s.to = e.target.value))} />
      </Field>
      <div className="flex items-center gap-1.5">
        <Badge variant={sh.status === 'accepted' ? 'default' : 'secondary'} className="capitalize">
          {sh.status}
        </Badge>
        <Button variant="outline" size="icon" aria-label="New price list" title="New price list" onClick={() => open(blankSheet(sh.client))}>
          <Plus />
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label="Duplicate price list"
          title="Duplicate"
          onClick={() => open({ ...structuredClone(sh), id: uid('S'), name: `${sh.name} (copy)`, status: 'draft', created: today() })}
        >
          <Copy />
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label="Delete price list"
          title="Delete"
          disabled={d.sheets.length < 2}
          onClick={() => {
            if (!confirm(`Delete “${sh.name}”?`)) return
            update((x) => {
              x.sheets = x.sheets.filter((s) => s.id !== sh.id)
              x.ui.sheet = x.sheets[0]?.id ?? ''
            })
          }}
        >
          <Trash2 />
        </Button>
      </div>
    </div>
  )
}

function Kpis() {
  const { d, sh } = useSheet()
  if (!sh) return null
  const s = sheetSummary(d, sh)
  const items = [
    { k: 'Monthly revenue', v: aed(s.revNew), sub: s.revNow ? `now ${aed(s.revNow)} · ${signed(((s.revNew - s.revNow) / s.revNow) * 100, 1)}%` : 'no current prices' },
    { k: 'Monthly profit', v: aed(s.profNew), sub: `now ${aed(s.profNow)}`, tone: s.profNew >= 0 ? 'text-good' : 'text-destructive' },
    {
      k: 'Margin after',
      v: s.revNew ? `${fmt((s.profNew / s.revNew) * 100, 1)}%` : '—',
      sub: `expected ${sh.target}%${s.revNow ? ` · now ${fmt((s.profNow / s.revNow) * 100, 1)}%` : ''}`,
      tone: s.revNew && (s.profNew / s.revNew) * 100 < sh.target ? 'text-destructive' : 'text-good',
    },
    ...(sh.mode === 'optimise'
      ? [{ k: 'Expected profit', v: aed(s.expProfit), sub: 'after the chance of losing routes', tone: '' }]
      : []),
    { k: 'Losing money today', v: String(s.losing), sub: 'routes below cost', tone: s.losing ? 'text-destructive' : '' },
    { k: 'Lifted to min margin', v: String(s.floored), sub: `${sh.floor}% floor` },
    { k: 'Need a place', v: String(s.unresolved), sub: `${s.priced} of ${sh.rows.length} priced`, tone: s.unresolved ? 'text-destructive' : '' },
  ]
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-[var(--border)] @3xl:grid-cols-3 @5xl:grid-cols-4">
      {items.map((i) => (
        <div key={i.k} className="bg-card grid gap-0.5 p-3">
          <dt className="text-muted-foreground text-[12px]">{i.k}</dt>
          <dd className={cn('text-lg font-semibold tabular-nums', i.tone)}>{i.v}</dd>
          <dd className="text-muted-foreground text-[12px]">{i.sub}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Average proposed price per route, emirate to emirate. */
function EmirateMatrix() {
  const { d, sh } = useSheet()
  if (!sh) return null
  const { perPair } = sheetSummary(d, sh)
  if (!perPair.size) return null
  const cells = [...perPair.values()]
  const froms = EMIRATES.filter((e) => cells.some((c) => c.from === e))
  const tos = EMIRATES.filter((e) => cells.some((c) => c.to === e))
  return (
    <section aria-labelledby="pl-em" className="bg-card overflow-hidden rounded-lg border">
      <h2 id="pl-em" className="px-4 pt-3 pb-1 text-base font-semibold">
        Emirate to emirate
      </h2>
      <p className="text-muted-foreground px-4 pb-2 text-[12px]">Average proposed price per job · routes · change vs current</p>
      <div className="overflow-x-auto px-4 pb-3">
        <table className="w-full text-[12px]">
          <thead>
            <tr>
              <th className="text-muted-foreground py-1 pr-2 text-left font-medium">From \ To</th>
              {tos.map((t) => (
                <th key={t} className="py-1 pr-2 text-right font-medium" title={t}>
                  {EMIRATE_CODE[t]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {froms.map((f) => (
              <tr key={f} className="border-t">
                <th className="py-1.5 pr-2 text-left font-medium" title={f}>
                  {EMIRATE_CODE[f]}
                </th>
                {tos.map((t) => {
                  const c = perPair.get(`${f}>${t}`)
                  return (
                    <td key={t} className={cn('py-1.5 pr-2 text-right tabular-nums', f !== t && c && 'bg-sign/5')}>
                      {c ? (
                        <span className="grid leading-tight">
                          <b>{fmt(c.new / c.n)}</b>
                          <span className="text-muted-foreground">
                            {c.n} · {signed(((c.new - c.now) / c.now) * 100, 0)}%
                          </span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">·</span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function RouteMapCard({
  selected,
  onSelect,
  draft,
  setDraft,
  pick,
  setPick,
}: {
  selected: string | null
  onSelect: (id: string) => void
  draft: Draft
  setDraft: (fn: (x: Draft) => Draft) => void
  pick: 'from' | 'to' | null
  setPick: (p: 'from' | 'to' | null) => void
}) {
  const { d, sh, edit } = useSheet()
  const maps = useMaps()
  const rs = useRoute()
  const rows = sh?.rows ?? []
  // The builder's route, while it has both ends, takes over the map as a preview.
  const previewing = !!(draft.from && draft.to)
  const row = previewing ? draftRow(draft) : (rows.find((r) => r.id === selected && r.from && r.to) ?? rows.find((r) => r.from && r.to))
  const p = sh && row ? rowPrice(d, sh, row) : null
  const key = row && p ? keyOf([p.depot, row.from!, row.to!]) : ''
  const route = maps.state === 'ready' && rs.status === 'ok' && rs.key === key ? rs.route : null

  // A route Google drew for the map also becomes that row's (or the preview's) measured distance.
  React.useEffect(() => {
    if (!route || !row || row.road || sh?.fleet !== 'own') return
    const legs = { dead: route.dead, km: route.km, ret: route.ret, mins: route.mins, tollAed: route.tollAed }
    if (previewing) setDraft((x) => ({ ...x, road: legs }))
    else edit((s) => void (s.rows.find((r) => r.id === row.id)!.road = legs))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, row?.id, previewing])

  // With nothing to show yet, still give a map to pick the builder's first point on.
  const blank = !sh || !row || !p
  const center = draft.from ?? draft.to ?? PLACES.find((x) => x.id === 'downtown') ?? PLACES[0]
  const fallbackDepot = d.depots[0]
  const others = rows.filter((r) => r.id !== row?.id && r.from && r.to).map((r) => ({ id: r.id, from: r.from!, to: r.to! }))
  return (
    <section aria-label={previewing ? 'Route preview' : 'Selected route'} className="bg-card overflow-hidden rounded-lg border">
      {maps.state === 'ready' && !blank && <RouteFetcher depot={p!.depot} from={row!.from!} to={row!.to!} tow />}
      <div className="flex min-h-11 flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 text-sm">
        {blank ? (
          <span className="text-muted-foreground">Pick a pickup and drop-off in the route builder, or click the map.</span>
        ) : (
          <>
            <span className="font-semibold">
              {previewing ? 'Preview' : row!.ref} · {row!.from!.name} → {row!.to!.name}
            </span>
            <span className="text-muted-foreground">{pairLabel(p!)}</span>
            <span className="tabular-nums">
              {fmt(p!.km)} km <span className="text-muted-foreground text-[12px]">{p!.kmSrc === 'google' ? 'Google road' : p!.kmSrc}</span>
            </span>
            <span className="tabular-nums">
              cost {fmt(p!.cost)} → <b>{fmt(p!.proposed)}</b>
            </span>
            <span className={cn('tabular-nums', p!.profitNew < 0 ? 'text-destructive' : 'text-good')}>
              {fmt(p!.marginNew, 1)}% · {fmt(p!.profitNew)} / job
            </span>
            <Button variant="ghost" size="sm" className="ml-auto" asChild>
              <a href={gmapsDir(row!.from!, row!.to!)} target="_blank" rel="noopener noreferrer">
                <Navigation /> Google Maps
              </a>
            </Button>
          </>
        )}
      </div>
      {pick && (
        <p className="bg-muted px-4 py-1.5 text-sm">
          Click the map to set the {pick === 'from' ? 'pickup' : 'drop-off'}.{' '}
          <button className="underline" onClick={() => setPick(null)}>
            Cancel
          </button>
        </p>
      )}
      <div className="h-[clamp(300px,42cqw,480px)]">
        <RouteMap
          from={blank ? center : row!.from!}
          to={blank ? center : row!.to!}
          depot={blank ? fallbackDepot : p!.depot}
          tow={!blank}
          own={!blank}
          route={route}
          pick={pick}
          onPick={(pt, name) => {
            if (!pick) return
            setDraft((x) => ({ ...x, [pick]: pinLoc(pt, name), road: null }))
            setPick(pick === 'from' && !draft.to ? 'to' : null)
          }}
          zones={d.ui.zones}
          traffic={false}
          onToggle={() => {}}
          freeKm={d.settings.free}
          others={others}
          onOther={(id) => (setDraft((x) => ({ ...x, from: null, to: null, road: null })), onSelect(id))}
        />
      </div>
      {!blank && (
        <p className="text-muted-foreground border-t px-4 py-1.5 text-[12px]">
          Truck starts at {p!.depot.name}: {fmt(p!.dead)} km empty to pickup{sh!.returnLeg ? `, ${fmt(p!.ret)} km back` : ''}. Faint lines are the other routes on this list; click one to open it.
        </p>
      )}
    </section>
  )
}

/** Route price-list builder: plan routes on Google Maps, cost every one, set the expected margin, send the proposal. */
export function PlannerView() {
  const { sh } = useSheet()
  const [selected, setSelected] = React.useState<string | null>(null)
  const [draft, setDraftState] = React.useState<Draft>(emptyDraft)
  const [pick, setPick] = React.useState<'from' | 'to' | null>(null)
  const setDraft = React.useCallback((fn: (x: Draft) => Draft) => setDraftState(fn), [])
  const proposal = React.useRef<HTMLDivElement>(null)
  if (!sh) return <p className="text-muted-foreground">No route price lists yet.</p>
  const select = (id: string) => {
    setSelected(id)
    setPick(null)
    if (draft.from && draft.to) setDraft((x) => ({ ...x, from: null, to: null, road: null }))
  }
  return (
    <div className="grid gap-4">
      <SheetBar />
      <Workflow onProposal={() => proposal.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
      <div className="grid gap-4 @5xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)] @5xl:items-start">
        <div className="grid gap-4">
          <RouteMapCard selected={selected} onSelect={select} draft={draft} setDraft={setDraft} pick={pick} setPick={setPick} />
          <Kpis />
          <EmirateMatrix />
        </div>
        <div className="grid gap-4">
          <RouteBuilder draft={draft} setDraft={setDraft} pick={pick} setPick={setPick} onAdded={(id) => setSelected(id)} />
          <Assumptions />
        </div>
      </div>
      <Duplicates onSelect={select} />
      <CostTable selected={selected} onSelect={select} />
      <div ref={proposal} className="scroll-mt-4">
        <Proposal />
      </div>
    </div>
  )
}

/** Rows that repeat a route (same areas either way, vehicle, service), with a one-click merge. */
function Duplicates({ onSelect }: { onSelect: (id: string) => void }) {
  const { sh, edit } = useSheet()
  if (!sh) return null
  const groups = duplicateGroups(sh)
  if (!groups.length) return null
  return (
    <section aria-label="Repeated routes" className="grid gap-2 rounded-lg border border-dashed p-3 text-[13px]">
      <p className="font-semibold">{groups.length} route{groups.length > 1 ? 's are' : ' is'} on this list more than once</p>
      <p className="text-muted-foreground">Prices attach to area pairs, so these rows would price the same trip twice. Merging keeps the first row, adds up the jobs and keeps the lowest current price.</p>
      <ul className="grid gap-1">
        {groups.map((g) => (
          <li key={g[0].id} className="flex flex-wrap items-center gap-2">
            {g.map((r) => (
              <button key={r.id} className="underline" onClick={() => onSelect(r.id)}>
                {r.ref}
              </button>
            ))}
            <span className="text-muted-foreground">{pairLabelOf(g[0].from!, g[0].to!)}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                edit((s) => {
                  const ids = new Set(g.map((r) => r.id))
                  const keep = s.rows.find((r) => r.id === g[0].id)!
                  const rest = s.rows.filter((r) => ids.has(r.id) && r.id !== keep.id)
                  keep.jobs = [keep, ...rest].reduce((n, r) => n + (r.jobs || 0), 0)
                  const cur = [keep, ...rest].map((r) => r.current).filter((v): v is number => typeof v === 'number' && v > 0)
                  if (cur.length) keep.current = Math.min(...cur)
                  keep.notes = [keep.notes, ...rest.map((r) => r.notes)].filter(Boolean).join('; ')
                  s.rows = s.rows.filter((r) => !rest.includes(r))
                })
              }
            >
              Merge into {g[0].ref}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
