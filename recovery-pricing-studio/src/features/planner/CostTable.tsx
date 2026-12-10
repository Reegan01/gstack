import { Plus, Trash2 } from 'lucide-react'
import { NumInput, SimpleSelect } from '@/components/field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { CLASSES, SERVICES } from '@/domain/catalog'
import { WHY_LABEL } from '@/domain/optimizer'
import { pairLabel, rowPrice, type RowPrice } from '@/domain/planner'
import type { RouteRow } from '@/domain/types'
import { fmt, signed } from '@/lib/format'
import { cn } from '@/lib/utils'
import { PlaceSearch } from '@/maps/PlaceSearch'
import { uid } from '@/store/studio'
import { useSheet } from './use-sheet'

const TOW_SERVICES = SERVICES.filter((s) => s.tow)

const REASON: Record<RowPrice['reason'], { label: string; tone: string }> = {
  increase: { label: 'band', tone: '' },
  floor: { label: 'min margin', tone: 'bg-brand text-brand-foreground' },
  'cost-plus': { label: 'expected margin', tone: 'bg-sign text-white' },
  manual: { label: 'manual', tone: 'bg-foreground text-background' },
  optimised: { label: 'smart', tone: 'bg-good text-white' },
}

function Money({ v, dp = 0, className }: { v: number | null | undefined; dp?: number; className?: string }) {
  if (v == null) return <span className="text-muted-foreground">—</span>
  return <span className={cn('tabular-nums', className)}>{fmt(v, dp)}</span>
}

/** One row per route: distance, fuel, cost, current vs proposed price and profit per job and per month. */
export function CostTable({ selected, onSelect }: { selected: string | null; onSelect: (id: string) => void }) {
  const { d, sh, edit } = useSheet()
  if (!sh) return null
  const home = d.clients.find((c) => c.id === sh.client)
  const extras = home?.addr ? [{ label: home.name, loc: home.addr }] : []
  const row = (id: string, fn: (r: RouteRow) => void) => edit((s) => fn(s.rows.find((r) => r.id === id)!))
  const priced = sh.rows.map((r) => ({ r, p: rowPrice(d, sh, r) }))
  const tot = priced.reduce(
    (a, { r, p }) => {
      if (!p) return a
      const j = r.jobs || 0
      a.jobs += j
      a.cost += p.cost * j
      a.now += (p.current ?? 0) * j
      a.new += p.proposed * j
      a.profNow += (p.profitNow ?? 0) * j
      a.profNew += p.profitNew * j
      return a
    },
    { jobs: 0, cost: 0, now: 0, new: 0, profNow: 0, profNew: 0 },
  )

  return (
    <section aria-labelledby="pl-table" className="bg-card overflow-hidden rounded-xl border">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <h2 id="pl-table" className="text-base font-semibold">
          Route costing & profit
        </h2>
        <span className="text-muted-foreground text-[13px]">AED per job, excluding VAT and tolls. Click a row to see it on the map.</span>
        <Button
          size="sm"
          variant="outline"
          className="ml-auto"
          onClick={() =>
            edit((s) => {
              const id = uid('row')
              s.rows.push({
                id, ref: `R${String(s.rows.length + 1).padStart(3, '0')}`, fromText: '', toText: '', from: null, to: null,
                fromMatch: 'none', toMatch: 'none', cls: 'car', svc: 'flat', kmOv: '', road: null, current: '', jobs: 0, price: '', notes: '',
              })
              onSelect(id)
            })
          }
        >
          <Plus /> Add route
        </Button>
      </div>
      <Table className="min-w-[1500px] text-[13px]">
        <TableHeader>
          <TableRow className="bg-muted/60 [&>th]:h-auto [&>th]:py-2 [&>th]:align-bottom [&>th]:text-[12px] [&>th]:leading-tight">
            <TableHead className="bg-muted sticky left-0 z-10 w-14">Ref</TableHead>
            <TableHead className="w-[210px]">From</TableHead>
            <TableHead className="w-[210px]">To</TableHead>
            <TableHead className="w-[150px]">Emirates · vehicle · service</TableHead>
            <TableHead className="w-16 text-right">Jobs / month</TableHead>
            <TableHead className="w-24 text-right">Tow km</TableHead>
            <TableHead className="text-right">Empty km (expected)</TableHead>
            <TableHead className="text-right">Diesel</TableHead>
            <TableHead className="text-right">Crew, wear, overhead</TableHead>
            <TableHead className="text-right">Cost / job</TableHead>
            <TableHead className="text-right">Market</TableHead>
            <TableHead className="w-24 text-right">Client's current</TableHead>
            <TableHead>Band</TableHead>
            <TableHead className="w-24 text-right">Proposed</TableHead>
            <TableHead className="text-right">Change</TableHead>
            <TableHead className="text-right">Profit / job now → new</TableHead>
            <TableHead className="text-right">Margin new</TableHead>
            <TableHead className="text-right">Profit / month</TableHead>
            <TableHead className="w-10">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {priced.map(({ r, p }) => {
            const sel = r.id === selected
            return (
              <TableRow
                key={r.id}
                data-state={sel ? 'selected' : undefined}
                onClick={() => onSelect(r.id)}
                className={cn('cursor-pointer [&>td]:py-1.5', sel && 'bg-brand/15 hover:bg-brand/20')}
              >
                <TableCell className={cn('bg-card sticky left-0 z-10 font-semibold', sel && 'bg-[color-mix(in_oklab,var(--brand)_15%,var(--card))]')}>
                  <Input value={r.ref} aria-label="Route ref" className="h-7 w-14 px-1.5 text-[13px]" onChange={(e) => row(r.id, (x) => void (x.ref = e.target.value))} />
                </TableCell>
                {(['from', 'to'] as const).map((k) => (
                  <TableCell key={k} className="max-w-[210px]">
                    <div className="flex items-center gap-1">
                      <div className="min-w-0 flex-1">
                        <PlaceSearch
                          id={`${r.id}-${k}`}
                          badge={k === 'from' ? 'A' : 'B'}
                          compact
                          value={r[k]}
                          placeholder={(k === 'from' ? r.fromText : r.toText) || 'Choose a place'}
                          seed={k === 'from' ? r.fromText : r.toText}
                          depots={d.depots}
                          extras={extras}
                          onChange={(l) =>
                            row(r.id, (x) => {
                              x[k] = { ...l }
                              x[k === 'from' ? 'fromMatch' : 'toMatch'] = 'manual'
                              x.road = null
                            })
                          }
                        />
                      </div>
                      {r[k === 'from' ? 'fromMatch' : 'toMatch'] === 'approx' && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Badge variant="outline" className="shrink-0 px-1 text-[10px]">
                              ≈
                            </Badge>
                          </TooltipTrigger>
                          <TooltipContent>
                            Matched loosely from “{k === 'from' ? r.fromText : r.toText}”. Check it, or pick the exact place.
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  </TableCell>
                ))}
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <div className="grid gap-1">
                    {p ? (
                      <span className={cn('truncate text-[11px] font-medium', p.inter ? 'text-sign' : 'text-muted-foreground')} title="Emirates">
                        {pairLabel(p)}
                      </span>
                    ) : null}
                    <SimpleSelect
                      value={r.cls}
                      aria-label="Vehicle class"
                      className="h-7 text-[13px]"
                      onChange={(v) => row(r.id, (x) => void (x.cls = v))}
                      options={CLASSES.map((c) => ({ value: c.id, label: c.short }))}
                    />
                    <SimpleSelect
                      value={r.svc}
                      aria-label="Service"
                      className="h-7 text-[13px]"
                      onChange={(v) => row(r.id, (x) => void (x.svc = v))}
                      options={TOW_SERVICES.map((s) => ({ value: s.id, label: s.name }))}
                    />
                  </div>
                </TableCell>
                <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                  <NumInput value={r.jobs} aria-label="Jobs per month" className="ml-auto block h-7 w-14 px-1.5 text-right text-[13px]" onCommit={(v) => row(r.id, (x) => void (x.jobs = Math.max(0, Math.round(Number(v) || 0))))} />
                </TableCell>
                <TableCell className="text-right">
                  {p ? (
                    <div className="grid justify-items-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                      <NumInput
                        value={r.kmOv === '' ? Math.round(p.km) : r.kmOv}
                        allowEmpty
                        aria-label="Tow distance km"
                        className="block h-7 w-16 px-1.5 text-right text-[13px]"
                        onCommit={(v) => row(r.id, (x) => void (x.kmOv = v === '' || v === Math.round(p.km) ? '' : v))}
                      />
                      <span className={cn('text-[11px]', p.kmSrc === 'estimate' ? 'text-muted-foreground' : p.kmSrc === 'google' ? 'text-good' : 'text-sign')}>
                        {p.kmSrc === 'google' ? 'Google road' : p.kmSrc === 'manual' ? 'manual' : 'estimate'}
                      </span>
                    </div>
                  ) : (
                    <span className="text-destructive text-[12px]">place needed</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {p ? (
                    <span className="grid leading-tight">
                      <Money v={p.dead + p.ret} />
                      {p.backhaul > 0 ? <span className="text-muted-foreground text-[11px]">backhaul {fmt(p.backhaul * 100)}%</span> : null}
                    </span>
                  ) : (
                    <Money v={null} />
                  )}
                </TableCell>
                {p?.offBy ? (
                  <TableCell colSpan={2} className="text-right text-[12px] text-amber-700 dark:text-amber-400">
                    {p.offBy} doesn't serve this route · own fleet
                  </TableCell>
                ) : p?.partner ? (
                  <TableCell colSpan={2} className="text-muted-foreground text-right text-[12px]">
                    {p.partner.name} {p.partner.how === 'estimate' ? 'estimated price (no own price yet)' : p.partner.how === 'broader' ? 'price (broader area rule)' : 'agreed price'}
                  </TableCell>
                ) : (
                  <>
                    <TableCell className="text-right">
                      {p ? (
                        <span className="grid leading-tight">
                          <Money v={p.fuel} />
                          <span className="text-muted-foreground text-[11px]">{fmt(p.litres, 1)} L</span>
                        </span>
                      ) : (
                        <Money v={null} />
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Money v={p ? p.crew + p.wear + p.oh + p.handling : null} />
                    </TableCell>
                  </>
                )}
                <TableCell className="text-right font-semibold">
                  <Money v={p?.cost} />
                </TableCell>
                <TableCell className="text-muted-foreground text-right">
                  <Money v={p ? Math.round(p.market / 5) * 5 : null} />
                </TableCell>
                <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                  <NumInput value={r.current} allowEmpty aria-label="Client's current price" className="ml-auto block h-7 w-20 px-1.5 text-right text-[13px]" onCommit={(v) => row(r.id, (x) => void (x.current = v))} />
                </TableCell>
                <TableCell>
                  {p ? (
                    <span className="grid leading-tight">
                      <span className="font-medium">{p.band.label}</span>
                      <span className="text-muted-foreground text-[11px]">
                        +{fmt(p.pctUp, 1)}%{p.inter && sh.cross ? ' incl. emirates' : ''}
                      </span>
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                  {p ? (
                    <div className="grid justify-items-end gap-0.5">
                      <NumInput
                        value={r.price === '' ? p.proposed : r.price}
                        allowEmpty
                        aria-label="Proposed price"
                        className="block h-7 w-20 px-1.5 text-right text-[13px] font-semibold"
                        onCommit={(v) => row(r.id, (x) => void (x.price = v === '' || (r.price === '' && v === p.proposed) ? '' : v))}
                      />
                      <span className={cn('rounded px-1 text-[10px] font-semibold', REASON[p.reason].tone || 'text-muted-foreground')}>
                        {p.reason === 'optimised' && p.why ? WHY_LABEL[p.why] : REASON[p.reason].label}
                        {p.reason === 'manual' && (
                          <button className="ml-1 underline" onClick={() => row(r.id, (x) => void (x.price = ''))} aria-label="Clear manual price">
                            reset
                          </button>
                        )}
                      </span>
                    </div>
                  ) : null}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {p?.change != null ? `${signed(p.change * 100, 1)}%` : <span className="text-muted-foreground">new</span>}
                  {p && sh.mode === 'optimise' ? <span className="text-muted-foreground block text-[11px]">keeps {fmt(p.keep * 100)}%</span> : null}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {p ? (
                    <>
                      <Money v={p.profitNow} className={(p.profitNow ?? 0) < 0 ? 'text-destructive font-semibold' : 'text-muted-foreground'} />
                      <span className="text-muted-foreground mx-1">→</span>
                      <Money v={p.profitNew} className={cn('font-semibold', p.profitNew < 0 ? 'text-destructive' : 'text-good')} />
                    </>
                  ) : null}
                </TableCell>
                <TableCell className="text-right">
                  {p ? (
                    <span className={cn('tabular-nums', p.marginNew < sh.floor ? 'text-destructive font-semibold' : p.marginNew >= sh.target ? 'text-good' : '')}>
                      {fmt(p.marginNew, 1)}%
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="text-right font-semibold">
                  <Money v={p ? p.profitNew * (r.jobs || 0) : null} className={p && p.profitNew < 0 ? 'text-destructive' : ''} />
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Button variant="ghost" size="icon" className="size-7" aria-label={`Delete route ${r.ref}`} onClick={() => edit((s) => void (s.rows = s.rows.filter((x) => x.id !== r.id)))}>
                    <Trash2 />
                  </Button>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
        <TableFooter>
          <TableRow className="font-semibold [&>td]:py-2.5">
            <TableCell className="bg-muted sticky left-0 z-10" colSpan={1}>
              Total
            </TableCell>
            <TableCell colSpan={3} className="text-muted-foreground font-normal">
              {sh.rows.length} routes · monthly figures weighted by jobs
            </TableCell>
            <TableCell className="text-right tabular-nums">{fmt(tot.jobs)}</TableCell>
            <TableCell colSpan={4} />
            <TableCell className="text-right tabular-nums">{fmt(tot.cost)}</TableCell>
            <TableCell />
            <TableCell className="text-right tabular-nums">{fmt(tot.now)}</TableCell>
            <TableCell />
            <TableCell className="text-right tabular-nums">{fmt(tot.new)}</TableCell>
            <TableCell className="text-right tabular-nums">{tot.now ? `${signed(((tot.new - tot.now) / tot.now) * 100, 1)}%` : ''}</TableCell>
            <TableCell className="text-right whitespace-nowrap tabular-nums">
              {fmt(tot.profNow)} <span className="text-muted-foreground mx-1">→</span> <span className="text-good">{fmt(tot.profNew)}</span>
            </TableCell>
            <TableCell className="text-right tabular-nums">{tot.new ? `${fmt((tot.profNew / tot.new) * 100, 1)}%` : ''}</TableCell>
            <TableCell className="text-right tabular-nums">{fmt(tot.profNew)}</TableCell>
            <TableCell />
          </TableRow>
        </TableFooter>
      </Table>
    </section>
  )
}
