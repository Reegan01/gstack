import { ChevronDown, Plus, Trash2, X } from 'lucide-react'
import { NumInput, SimpleSelect } from '@/components/field'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TERMS, ZONES } from '@/domain/catalog'
import { stdList } from '@/domain/pricing'
import type { Loc, ZoneId } from '@/domain/types'
import { PlaceSearch } from '@/maps/PlaceSearch'
import { aed, fmt } from '@/lib/format'
import { cn } from '@/lib/utils'
import { uid, useData, useUpdate } from '@/store/studio'

export function PartiesView() {
  const d = useData()
  return (
    <Tabs defaultValue="clients" className="gap-4">
      <TabsList className="flex-wrap">
        <TabsTrigger value="clients">Corporate clients ({d.clients.length})</TabsTrigger>
        <TabsTrigger value="providers">Service providers ({d.providers.length})</TabsTrigger>
        <TabsTrigger value="refs">Referral partners ({d.refs.length})</TabsTrigger>
      </TabsList>
      <TabsContent value="clients">
        <Clients />
      </TabsContent>
      <TabsContent value="providers">
        <Providers />
      </TabsContent>
      <TabsContent value="refs">
        <Referrals />
      </TabsContent>
    </Tabs>
  )
}

const del = (label: string, onClick: () => void) => (
  <Button variant="ghost" size="icon" aria-label={`Remove ${label}`} title="Remove" onClick={onClick}>
    <Trash2 />
  </Button>
)

function Clients() {
  const d = useData()
  const update = useUpdate()
  const lists = d.lists.filter((l) => l.kind !== 'provider').map((l) => ({ value: l.id, label: l.name }))
  const exposure = d.clients.reduce((a, c) => a + c.out, 0)
  const limit = d.clients.reduce((a, c) => a + c.limit, 0)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-semibold">Corporate clients on credit</CardTitle>
        <CardDescription>
          {aed(exposure)} outstanding against {aed(limit)} of credit lines. Quotes warn before a job takes a client over their limit.
        </CardDescription>
        <CardAction>
          <Button
            onClick={() =>
              update((x) =>
                void x.clients.push({ id: uid('c'), name: 'New client', trn: '', list: stdList(x).id, disc: 0, terms: 30, limit: 20000, out: 0, contact: '', addr: null }),
              )
            }
          >
            <Plus /> Add client
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Client</TableHead>
              <TableHead>Company address</TableHead>
              <TableHead>VAT TRN</TableHead>
              <TableHead>Price list</TableHead>
              <TableHead className="text-right">Extra disc. %</TableHead>
              <TableHead>Terms</TableHead>
              <TableHead className="text-right">Credit limit</TableHead>
              <TableHead className="text-right">Outstanding</TableHead>
              <TableHead className="text-right">Available</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.clients.map((c, i) => {
              const avail = c.limit - c.out
              const onStd = d.lists.find((l) => l.id === c.list)?.kind === 'std'
              return (
                <TableRow key={c.id}>
                  <TableCell>
                    <Input aria-label="Client name" value={c.name} className="h-9 min-w-48" onChange={(e) => update((x) => void (x.clients[i].name = e.target.value))} />
                  </TableCell>
                  <TableCell className="w-56 max-w-56">
                    <Address id={`addr-${c.id}`} value={c.addr ?? null} onChange={(l) => update((x) => void (x.clients[i].addr = l))} />
                  </TableCell>
                  <TableCell>
                    <Input aria-label="VAT TRN" value={c.trn} inputMode="numeric" maxLength={15} className="h-9 w-40 tabular-nums" onChange={(e) => update((x) => void (x.clients[i].trn = e.target.value))} />
                  </TableCell>
                  <TableCell className="min-w-52">
                    <SimpleSelect aria-label="Price list" value={c.list} className="h-9" onChange={(v) => update((x) => void (x.clients[i].list = v))} options={lists} />
                  </TableCell>
                  <TableCell>
                    <NumInput
                      aria-label="Extra discount"
                      value={c.disc}
                      disabled={!onStd}
                      title={onStd ? '' : 'Discount is built into their own list'}
                      className="ml-auto block h-9 w-20 text-right"
                      onCommit={(v) => update((x) => void (x.clients[i].disc = Number(v) || 0))}
                    />
                  </TableCell>
                  <TableCell className="min-w-40">
                    <SimpleSelect aria-label="Payment terms" value={String(c.terms)} className="h-9" onChange={(v) => update((x) => void (x.clients[i].terms = Number(v)))} options={TERMS.map((t) => ({ value: String(t.v), label: t.label }))} />
                  </TableCell>
                  <TableCell>
                    <NumInput aria-label="Credit limit" value={c.limit} step={1000} className="ml-auto block h-9 w-28 text-right" onCommit={(v) => update((x) => void (x.clients[i].limit = Number(v) || 0))} />
                  </TableCell>
                  <TableCell>
                    <NumInput aria-label="Outstanding" value={c.out} step={100} className="ml-auto block h-9 w-28 text-right" onCommit={(v) => update((x) => void (x.clients[i].out = Number(v) || 0))} />
                  </TableCell>
                  <TableCell className={cn('text-right font-semibold whitespace-nowrap tabular-nums', avail < c.limit * 0.15 && 'text-destructive')}>{fmt(avail)}</TableCell>
                  <TableCell>
                    <Input aria-label="Contact" value={c.contact} className="h-9 min-w-44" onChange={(e) => update((x) => void (x.clients[i].contact = e.target.value))} />
                  </TableCell>
                  <TableCell>{del(c.name, () => update((x) => {
                    x.clients.splice(i, 1)
                    if (x.job.bill === c.id) x.job.bill = 'retail'
                  }))}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

/** Company address picker: any UAE place, landmark, coordinates or Google result; shows its emirate. */
function Address({ id, value, onChange }: { id: string; value: Loc | null; onChange: (l: Loc | null) => void }) {
  const d = useData()
  return (
    <div className="flex items-center gap-1">
      <div className="min-w-0 flex-1 rounded-md border">
        <PlaceSearch id={id} badge="A" compact value={value} placeholder="Add address" depots={d.depots} onChange={(l) => onChange({ ...l, id: undefined })} />
      </div>
      {value ? (
        <Button variant="ghost" size="icon" className="size-7" aria-label="Clear address" onClick={() => onChange(null)}>
          <X />
        </Button>
      ) : null}
    </div>
  )
}

function ZonePicker({ value, onChange }: { value: ZoneId[]; onChange: (z: ZoneId[]) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 min-w-36 justify-between">
          {value.length ? value.join(', ') : 'No zones'} <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {ZONES.map((z) => (
          <DropdownMenuCheckboxItem
            key={z.id}
            checked={value.includes(z.id)}
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(on) => onChange(on ? [...value, z.id] : value.filter((v) => v !== z.id))}
          >
            {z.id} · {z.name}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Providers() {
  const d = useData()
  const update = useUpdate()
  const lists = d.lists.filter((l) => l.kind === 'provider').map((l) => ({ value: l.id, label: l.name }))
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-semibold">Service providers</CardTitle>
        <CardDescription>Subcontracted recovery firms. Their buy-rate list sets our cost when a job is assigned to them; coverage zones flag mis-assignments.</CardDescription>
        <CardAction>
          <Button
            onClick={() =>
              update((x) => void x.providers.push({ id: uid('p'), name: 'New provider', zones: [], list: lists[0]?.value ?? stdList(x).id, resp: 45, rating: 4, contact: '', base: null }))
            }
          >
            <Plus /> Add provider
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Provider</TableHead>
              <TableHead>Truck base</TableHead>
              <TableHead>Coverage</TableHead>
              <TableHead>Buy rates (area prices, then zone list)</TableHead>
              <TableHead className="text-right">Response min</TableHead>
              <TableHead className="text-right">Rating</TableHead>
              <TableHead className="text-right">Jobs won</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.providers.map((p, i) => {
              const jobs = d.quotes.filter((q) => q.job.fleet === p.id && q.status === 'Won').length
              return (
                <TableRow key={p.id}>
                  <TableCell>
                    <Input aria-label="Provider name" value={p.name} className="h-9 min-w-48" onChange={(e) => update((x) => void (x.providers[i].name = e.target.value))} />
                  </TableCell>
                  <TableCell className="w-56 max-w-56">
                    <Address id={`base-${p.id}`} value={p.base ?? null} onChange={(l) => update((x) => void (x.providers[i].base = l))} />
                  </TableCell>
                  <TableCell>
                    <ZonePicker value={p.zones} onChange={(z) => update((x) => void (x.providers[i].zones = z))} />
                  </TableCell>
                  <TableCell className="min-w-52">
                    <div className="grid gap-1">
                      <SimpleSelect aria-label="Area prices" value={p.card ?? 'none'} className="h-9" options={[{ value: 'none', label: 'No area prices' }, ...d.cards.map((c) => ({ value: c.id, label: c.name }))]}
                        onChange={(v) => update((x) => {
                          const id = v === 'none' ? null : v
                          for (const c of x.cards) if (c.provider === p.id && c.id !== id) c.provider = ''
                          for (const o of x.providers) if (id && o.card === id) o.card = null
                          x.providers[i].card = id
                          const c = x.cards.find((y) => y.id === id)
                          if (c) c.provider = p.id
                        })} />
                      <SimpleSelect aria-label="Buy rates" value={p.list} className="h-9" onChange={(v) => update((x) => void (x.providers[i].list = v))} options={lists.length ? lists : [{ value: p.list, label: 'Standard rates' }]} />
                    </div>
                  </TableCell>
                  <TableCell>
                    <NumInput aria-label="Response minutes" value={p.resp} className="ml-auto block h-9 w-20 text-right" onCommit={(v) => update((x) => void (x.providers[i].resp = Number(v) || 0))} />
                  </TableCell>
                  <TableCell>
                    <NumInput aria-label="Rating" value={p.rating} step={0.1} min={0} max={5} className="ml-auto block h-9 w-20 text-right" onCommit={(v) => update((x) => void (x.providers[i].rating = Number(v) || 0))} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{jobs}</TableCell>
                  <TableCell>
                    <Input aria-label="Contact" value={p.contact} className="h-9 min-w-36" onChange={(e) => update((x) => void (x.providers[i].contact = e.target.value))} />
                  </TableCell>
                  <TableCell>{del(p.name, () => update((x) => {
                    x.providers.splice(i, 1)
                    if (x.job.fleet === p.id) x.job.fleet = 'own'
                  }))}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

function Referrals() {
  const d = useData()
  const update = useUpdate()
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-semibold">Referral partners</CardTitle>
        <CardDescription>Garages, brokers and rental desks that send jobs. Commission is deducted in every quote's margin and totalled here from won jobs.</CardDescription>
        <CardAction>
          <Button onClick={() => update((x) => void x.refs.push({ id: uid('r'), name: 'New partner', type: 'Garage', model: 'pct', rate: 10, contact: '' }))}>
            <Plus /> Add partner
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Partner</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Commission</TableHead>
              <TableHead className="text-right">Rate</TableHead>
              <TableHead className="text-right">Jobs won</TableHead>
              <TableHead className="text-right">Owed AED</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.refs.map((r, i) => {
              const won = d.quotes.filter((q) => q.job.ref === r.id && q.status === 'Won')
              return (
                <TableRow key={r.id}>
                  <TableCell>
                    <Input aria-label="Partner name" value={r.name} className="h-9 min-w-52" onChange={(e) => update((x) => void (x.refs[i].name = e.target.value))} />
                  </TableCell>
                  <TableCell className="min-w-40">
                    <SimpleSelect
                      aria-label="Partner type"
                      value={r.type}
                      className="h-9"
                      onChange={(v) => update((x) => void (x.refs[i].type = v))}
                      options={['Garage', 'Insurance broker', 'Car rental', 'Dealer', 'Fleet manager', 'Other'].map((v) => ({ value: v, label: v }))}
                    />
                  </TableCell>
                  <TableCell className="min-w-40">
                    <SimpleSelect
                      aria-label="Commission model"
                      value={r.model}
                      className="h-9"
                      onChange={(v) => update((x) => void (x.refs[i].model = v))}
                      options={[
                        { value: 'pct', label: '% of price' },
                        { value: 'fixed', label: 'Fixed AED per job' },
                      ]}
                    />
                  </TableCell>
                  <TableCell>
                    <NumInput aria-label="Commission rate" value={r.rate} step={0.5} className="ml-auto block h-9 w-20 text-right" onCommit={(v) => update((x) => void (x.refs[i].rate = Number(v) || 0))} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{won.length}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{fmt(won.reduce((a, q) => a + q.comm, 0), 2)}</TableCell>
                  <TableCell>
                    <Input aria-label="Contact" value={r.contact} className="h-9 min-w-36" onChange={(e) => update((x) => void (x.refs[i].contact = e.target.value))} />
                  </TableCell>
                  <TableCell>{del(r.name, () => update((x) => {
                    x.refs.splice(i, 1)
                    if (x.job.ref === r.id) x.job.ref = 'none'
                  }))}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
