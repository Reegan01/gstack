import { Copy, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Field, NumInput, SimpleSelect } from '@/components/field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { CLASSES, TERMS } from '@/domain/catalog'
import { fuelAdj, stdList } from '@/domain/pricing'
import type { ListBasis, ListKind, PriceList, StudioData } from '@/domain/types'
import { fmt } from '@/lib/format'
import { cn } from '@/lib/utils'
import { uid, useData, useUpdate } from '@/store/studio'
import { RateCard } from './RateCard'
import { ZoneMatrix } from './ZoneMatrix'

const KIND: Record<ListKind, string> = { std: 'Standard', client: 'Corporate · sell', provider: 'Provider · buy' }

function partyName(d: StudioData, L: PriceList) {
  if (L.kind === 'client') return d.clients.find((c) => c.id === L.party)?.name ?? 'No client linked'
  if (L.kind === 'provider') return d.providers.find((p) => p.id === L.party)?.name ?? 'No provider linked'
  return 'Walk-in customers'
}

export function PriceListsView() {
  const d = useData()
  const update = useUpdate()
  const li = Math.max(0, d.lists.findIndex((l) => l.id === d.ui.list))
  const L = d.lists[li]

  const create = (kind: ListKind, from?: PriceList) => {
    const id = uid('L')
    update((x) => {
      const src = from ?? stdList(x)
      x.lists.push({
        ...structuredClone(src),
        id,
        kind,
        name: from ? `${from.name} (copy)` : kind === 'client' ? 'New corporate list' : kind === 'provider' ? 'New provider buy rates' : 'New standard list',
        party: from ? from.party : null,
        basis: kind === 'client' ? 'zone' : 'km',
        ov: from ? structuredClone(from.ov) : {},
      })
      x.ui.list = id
    })
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)] lg:items-start">
      <aside className="grid gap-2" aria-label="Price lists">
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-2xl font-bold">Price lists</h2>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm">
                <Plus /> New
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => create('client')}>Corporate client list (sell)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => create('provider')}>Service provider rates (buy)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => create('std')}>Standard / retail list</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {d.lists.map((l) => {
          const fa = fuelAdj(d, l)
          return (
            <button
              key={l.id}
              onClick={() => update((x) => void (x.ui.list = l.id))}
              aria-pressed={l.id === L.id}
              className={cn(
                'bg-card hover:border-foreground/40 grid gap-1 rounded-xl border p-3 text-left transition-colors',
                l.id === L.id && 'border-foreground bg-brand/15 border-2',
              )}
            >
              <span className="flex items-start justify-between gap-2">
                <b className="leading-tight">{l.name}</b>
                <Badge variant={l.kind === 'provider' ? 'outline' : l.kind === 'client' ? 'default' : 'secondary'} className="shrink-0">
                  {KIND[l.kind]}
                </Badge>
              </span>
              <span className="text-muted-foreground text-[13px]">{partyName(d, l)}</span>
              <span className="text-muted-foreground text-[13px]">
                {l.basis === 'zone' ? 'Zone matrix' : 'Per km'} · {l.adj ? `${l.adj > 0 ? '+' : ''}${l.adj}%` : 'list rates'} · to {l.to}
                {fa.on ? <b className="text-foreground"> · fuel {fa.ch > 0 ? '+' : ''}{fmt(fa.ch * l.share, 1)}%</b> : null}
              </span>
            </button>
          )
        })}
      </aside>

      <Card className="gap-4">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="font-heading text-3xl font-bold">{L.name}</CardTitle>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => create(L.kind, L)}>
              <Copy /> Duplicate
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={L.kind === 'std' && d.lists.filter((l) => l.kind === 'std').length === 1}
              onClick={() => {
                const users = [...d.clients.filter((c) => c.list === L.id), ...d.providers.filter((p) => p.list === L.id)]
                update((x) => {
                  x.lists.splice(li, 1)
                  const fallback = stdList(x).id
                  x.clients.forEach((c) => c.list === L.id && (c.list = fallback))
                  x.providers.forEach((p) => p.list === L.id && (p.list = fallback))
                  x.ui.list = x.lists[0].id
                })
                toast(`Deleted ${L.name}${users.length ? `; ${users.length} linked part${users.length > 1 ? 'ies' : 'y'} moved to standard rates` : ''}`)
              }}
            >
              <Trash2 /> Delete
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue={L.basis === 'zone' ? 'matrix' : 'rates'} key={L.id}>
            <TabsList className="mb-4 flex-wrap">
              <TabsTrigger value="terms">Terms</TabsTrigger>
              <TabsTrigger value="rates">Rates by vehicle</TabsTrigger>
              <TabsTrigger value="matrix">Zone matrix</TabsTrigger>
              <TabsTrigger value="card">Rate card</TabsTrigger>
            </TabsList>
            <TabsContent value="terms">
              <ListTerms L={L} li={li} />
            </TabsContent>
            <TabsContent value="rates">
              <RateTable L={L} li={li} />
            </TabsContent>
            <TabsContent value="matrix">
              <ZoneMatrix L={L} li={li} />
            </TabsContent>
            <TabsContent value="card">
              <RateCard L={L} />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  )
}

function ListTerms({ L, li }: { L: PriceList; li: number }) {
  const d = useData()
  const update = useUpdate()
  const set = <K extends keyof PriceList>(k: K, v: PriceList[K]) => update((x) => void (x.lists[li][k] = v))
  const fa = fuelAdj(d, L)
  const parties =
    L.kind === 'client' ? d.clients.map((c) => ({ value: c.id, label: c.name })) : L.kind === 'provider' ? d.providers.map((p) => ({ value: p.id, label: p.name })) : []

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <Field label="List name" htmlFor="ln" className="sm:col-span-2 xl:col-span-1">
        <Input id="ln" value={L.name} onChange={(e) => set('name', e.target.value)} />
      </Field>
      <Field label="List type" htmlFor="lk">
        <SimpleSelect<ListKind>
          id="lk"
          value={L.kind}
          onChange={(v) => update((x) => void Object.assign(x.lists[li], { kind: v, party: null }))}
          options={(Object.keys(KIND) as ListKind[]).map((k) => ({ value: k, label: KIND[k] }))}
        />
      </Field>
      <Field label={L.kind === 'provider' ? 'Provider' : 'Corporate client'} htmlFor="lp" hint={L.kind === 'std' ? 'Standard lists apply to everyone not on a list' : 'Linking also assigns this list to them'}>
        <SimpleSelect
          id="lp"
          disabled={L.kind === 'std'}
          value={L.party ?? ''}
          placeholder={L.kind === 'std' ? 'Everyone' : 'Choose…'}
          onChange={(v) =>
            update((x) => {
              x.lists[li].party = v
              const party = L.kind === 'client' ? x.clients.find((c) => c.id === v) : x.providers.find((p) => p.id === v)
              if (party) party.list = L.id
            })
          }
          options={parties}
        />
      </Field>
      <Field label="Pricing basis" htmlFor="lb" hint={L.basis === 'zone' ? 'Fixed price per zone pair, agreed in advance' : 'Call-out + per-km from the rate table'}>
        <SimpleSelect<ListBasis>
          id="lb"
          value={L.basis}
          onChange={(v) => set('basis', v)}
          options={[
            { value: 'zone', label: 'Zone matrix' },
            { value: 'km', label: 'Per km formula' },
          ]}
        />
      </Field>
      <Field label="Valid from" htmlFor="lf">
        <Input id="lf" type="date" value={L.from} onChange={(e) => set('from', e.target.value)} />
      </Field>
      <Field label="Valid to" htmlFor="lt">
        <Input id="lt" type="date" value={L.to} onChange={(e) => set('to', e.target.value)} />
      </Field>
      <Field label="Payment terms" htmlFor="lterms">
        <SimpleSelect id="lterms" value={String(L.terms)} onChange={(v) => set('terms', Number(v))} options={TERMS.map((t) => ({ value: String(t.v), label: t.label }))} />
      </Field>
      <Field label="Adjustment vs rate table, %" htmlFor="ladj" hint="Negative for a discount, e.g. −12">
        <NumInput id="ladj" value={L.adj} onCommit={(v) => set('adj', Number(v) || 0)} />
      </Field>
      <Field label="Round prices to" htmlFor="lr">
        <SimpleSelect
          id="lr"
          value={String(L.round)}
          onChange={(v) => set('round', Number(v))}
          options={[1, 5, 10, 25].map((n) => ({ value: String(n), label: `AED ${n}` }))}
        />
      </Field>
      <Field label="Fuel clause: base diesel AED/L" htmlFor="lbd" hint={L.bd ? `Today ${d.settings.diesel.toFixed(2)} (${fa.ch > 0 ? '+' : ''}${fmt(fa.ch * 100, 1)}%)` : 'Blank = no fuel clause'}>
        <NumInput id="lbd" value={L.bd ?? ''} allowEmpty min={0} step={0.01} onCommit={(v) => set('bd', v === '' ? null : v)} />
      </Field>
      <Field label="Clause trigger, ± %" htmlFor="lcl">
        <NumInput id="lcl" value={L.clause} min={0} onCommit={(v) => set('clause', Number(v) || 0)} />
      </Field>
      <Field label="Fuel share of price, %" htmlFor="lsh" hint={fa.on ? `Clause active: prices move ${fmt(fa.ch * L.share, 1)}%` : 'Clause not triggered'}>
        <NumInput id="lsh" value={L.share} min={0} max={100} onCommit={(v) => set('share', Number(v) || 0)} />
      </Field>
      <Field label="Notes printed on the rate card" htmlFor="lnotes" className="sm:col-span-2 xl:col-span-3">
        <Textarea id="lnotes" value={L.notes} rows={3} onChange={(e) => set('notes', e.target.value)} />
      </Field>
    </div>
  )
}

function RateTable({ L, li }: { L: PriceList; li: number }) {
  const d = useData()
  const update = useUpdate()
  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Vehicle class</TableHead>
              <TableHead>On list</TableHead>
              <TableHead className="text-right">Call-out AED</TableHead>
              <TableHead className="text-right">Incl. km</TableHead>
              <TableHead className="text-right">AED / km</TableHead>
              <TableHead className="text-right">Waiting / h</TableHead>
              <TableHead className="text-right">Market call-out</TableHead>
              <TableHead className="text-right">Market / km</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {CLASSES.map((c) => {
              const r = L.rates[c.id]
              const mk = d.market[c.id]
              const setR = (k: 'base' | 'incl' | 'km' | 'wait') => (v: number | '') => update((x) => void (x.lists[li].rates[c.id][k] = Number(v) || 0))
              return (
                <TableRow key={c.id} className={cn(!r.on && 'opacity-55')}>
                  <TableCell className="font-medium whitespace-nowrap">{c.name}</TableCell>
                  <TableCell>
                    <Switch checked={r.on} onCheckedChange={(v) => update((x) => void (x.lists[li].rates[c.id].on = v))} aria-label={`${c.name} on list`} />
                  </TableCell>
                  {(['base', 'incl', 'km', 'wait'] as const).map((k) => (
                    <TableCell key={k} className="text-right">
                      <NumInput aria-label={`${c.name} ${k}`} value={r[k]} min={0} step={k === 'km' ? 0.1 : 1} onCommit={setR(k)} className="ml-auto block h-9 w-24 text-right" />
                    </TableCell>
                  ))}
                  <TableCell className="text-muted-foreground text-right whitespace-nowrap tabular-nums">
                    {mk.b[0]}–{mk.b[1]}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-right whitespace-nowrap tabular-nums">
                    {mk.k[0]}–{mk.k[1]}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground text-sm">
        Rates are before the list adjustment ({L.adj ? `${L.adj > 0 ? '+' : ''}${L.adj}%` : 'none'}). Classes switched off fall back to standard rates in quotes.
      </p>
    </div>
  )
}
