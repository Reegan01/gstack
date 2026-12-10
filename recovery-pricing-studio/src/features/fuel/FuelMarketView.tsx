import * as React from 'react'
import { ClipboardCopy, Download, Plus, RotateCcw, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Field, NumInput, SimpleSelect } from '@/components/field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { CLASSES, SERVICES } from '@/domain/catalog'
import { fuelAdj } from '@/domain/pricing'
import type { ClassId, FuelMonth, Settings, StudioData } from '@/domain/types'
import { copyText, fmt, monthLabel, saveFile } from '@/lib/format'
import { cn } from '@/lib/utils'
import { getMapsKey, keyFromEnv, setMapsKey, useMaps } from '@/maps/maps'
import { uid, useData, useStudio, useUpdate } from '@/store/studio'

/** Keep settings.diesel in step with the month chosen for pricing. */
function syncDiesel(x: StudioData) {
  x.fuel.sort((a, b) => b.m.localeCompare(a.m))
  const f = x.fuel.find((m) => m.m === x.settings.fuelMonth) ?? x.fuel[0]
  if (f) {
    x.settings.fuelMonth = f.m
    x.settings.diesel = f.d
  }
}

export function FuelMarketView() {
  return (
    <div className="grid gap-5">
      <div className="grid gap-5 @6xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <FuelPrices />
        <ClauseMonitor />
      </div>
      <div className="grid gap-5 @6xl:grid-cols-2">
        <FleetCosts />
        <MarketRefs />
      </div>
      <SettingsCard />
    </div>
  )
}

function FuelPrices() {
  const d = useData()
  const update = useUpdate()
  const months = [...d.fuel].sort((a, b) => b.m.localeCompare(a.m))
  const cur = months.find((m) => m.m === d.settings.fuelMonth) ?? months[0]
  const prev = months[months.indexOf(cur) + 1]
  const ch = prev ? ((cur.d - prev.d) / prev.d) * 100 : 0
  const max = Math.max(...months.map((m) => m.d), 1)
  const setF = (i: number, k: keyof FuelMonth, v: FuelMonth[keyof FuelMonth]) =>
    update((x) => {
      const target = x.fuel.find((m) => m.m === months[i].m)!
      ;(target as unknown as Record<string, unknown>)[k] = v
      if (k === 'm' && x.settings.fuelMonth === months[i].m) x.settings.fuelMonth = v as string
      syncDiesel(x)
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-2xl leading-tight font-semibold">
          Diesel AED {cur.d.toFixed(2)}/L in {monthLabel(cur.m)}
          {prev ? (
            <span className={cn('ml-2 text-xl', ch < 0 ? 'text-good' : 'text-destructive')}>
              {ch < 0 ? '↓' : '↑'} {fmt(Math.abs(ch), 1)}% vs {monthLabel(prev.m)}
            </span>
          ) : null}
        </CardTitle>
        <CardDescription>
          UAE retail prices are set monthly by the Fuel Price Committee and apply in every emirate. Every own-fleet cost and fuel clause uses the month selected here.
        </CardDescription>
        <CardAction className="w-44">
          <SimpleSelect
            aria-label="Price with month"
            value={cur.m}
            onChange={(v) =>
              update((x) => {
                x.settings.fuelMonth = v
                syncDiesel(x)
              })
            }
            options={months.map((m) => ({ value: m.m, label: `Price with ${monthLabel(m.m)}` }))}
          />
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-5">
        <div className="grid gap-1.5" aria-label="Diesel by month">
          {months.slice(0, 12).map((m) => (
            <div key={m.m} className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.5rem] items-center gap-3 text-sm">
              <span className="text-muted-foreground">{monthLabel(m.m)}</span>
              <span className="bg-muted h-5 rounded">
                <span className={cn('block h-full rounded', m.m === cur.m ? 'bg-brand' : 'bg-foreground/25')} style={{ width: `${(m.d / max) * 100}%` }} />
              </span>
              <span className="text-right font-semibold tabular-nums">{m.d.toFixed(2)}</span>
            </div>
          ))}
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Super 98</TableHead>
                <TableHead className="text-right">Special 95</TableHead>
                <TableHead className="text-right">E-Plus 91</TableHead>
                <TableHead className="text-right">Diesel</TableHead>
                <TableHead>Source</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {months.map((m, i) => (
                <TableRow key={m.m + i}>
                  <TableCell>
                    <Input aria-label="Month" type="month" value={m.m} className="h-9 w-40" onChange={(e) => e.target.value && setF(i, 'm', e.target.value)} />
                  </TableCell>
                  {(['s98', 's95', 'e91', 'd'] as const).map((k) => (
                    <TableCell key={k}>
                      <NumInput
                        aria-label={k}
                        value={m[k] ?? ''}
                        allowEmpty={k !== 'd'}
                        step={0.01}
                        min={0}
                        className="ml-auto block h-9 w-20 text-right"
                        onCommit={(v) => setF(i, k, v === '' ? null : v)}
                      />
                    </TableCell>
                  ))}
                  <TableCell>
                    <Input aria-label="Source" value={m.src} className="h-9 min-w-56" onChange={(e) => setF(i, 'src', e.target.value)} />
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${monthLabel(m.m)}`}
                      disabled={months.length < 2}
                      onClick={() =>
                        update((x) => {
                          x.fuel = x.fuel.filter((f) => f.m !== m.m)
                          syncDiesel(x)
                        })
                      }
                    >
                      <Trash2 />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted-foreground text-[13px]">
            Dec and Nov 2026 rates as announced by the UAE Fuel Price Committee (E-Plus for Nov not captured). Add next month's prices on the last day of each month.
          </p>
          <Button
            variant="outline"
            onClick={() =>
              update((x) => {
                const [y, mo] = months[0].m.split('-').map(Number)
                const next = `${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, '0')}`
                x.fuel.push({ ...months[0], m: next, src: 'Enter official announcement' })
                x.settings.fuelMonth = next
                syncDiesel(x)
              })
            }
          >
            <Plus /> Add next month
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function ClauseMonitor() {
  const d = useData()
  const rows = d.lists.filter((l) => l.bd)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-semibold">Fuel clause monitor</CardTitle>
        <CardDescription>Lists with a fuel clause move when diesel leaves their agreed band. Provider buy rates move too, so check both sides.</CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Price list</TableHead>
              <TableHead className="text-right">Base</TableHead>
              <TableHead className="text-right">Change</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Price move</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((l) => {
              const fa = fuelAdj(d, l)
              return (
                <TableRow key={l.id}>
                  <TableCell className="font-medium">
                    {l.name}
                    <span className="text-muted-foreground block text-xs">{l.kind === 'provider' ? 'buy side' : 'sell side'} · band ±{l.clause}%</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{l.bd!.toFixed(2)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {fa.ch > 0 ? '+' : ''}
                    {fmt(fa.ch * 100, 1)}%
                  </TableCell>
                  <TableCell>{fa.on ? <Badge>Triggered</Badge> : <Badge variant="secondary">Within band</Badge>}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{fa.on ? `${fa.ch > 0 ? '+' : ''}${fmt(fa.ch * l.share, 1)}%` : '—'}</TableCell>
                </TableRow>
              )
            })}
            {!rows.length && (
              <TableRow>
                <TableCell colSpan={5} className="text-muted-foreground py-6 text-center">
                  No list has a fuel clause. Set a base diesel price under a list's Terms.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

function FleetCosts() {
  const d = useData()
  const update = useUpdate()
  const s = d.settings
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-semibold">Own-fleet cost model</CardTitle>
        <CardDescription>What a job costs us with our own truck and crew. Cost per loaded km assumes an empty return leg of the same length.</CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Truck for</TableHead>
              <TableHead className="text-right">L/100 km</TableHead>
              <TableHead className="text-right">Wear / km</TableHead>
              <TableHead className="text-right">Crew / h</TableHead>
              <TableHead className="text-right">Overhead / job</TableHead>
              <TableHead className="text-right">Cost / loaded km</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {CLASSES.map((c) => {
              const f = d.fleet[c.id]
              const perKm = 2 * ((f.lpk / 100) * s.diesel + f.wear) + (2 * f.hr) / s.speed
              const set = (k: keyof typeof f) => (v: number | '') => update((x) => void (x.fleet[c.id as ClassId][k] = Number(v) || 0))
              return (
                <TableRow key={c.id}>
                  <TableCell className="font-medium whitespace-nowrap">{c.name}</TableCell>
                  {(['lpk', 'wear', 'hr', 'oh'] as const).map((k) => (
                    <TableCell key={k}>
                      <NumInput aria-label={`${c.name} ${k}`} value={f[k]} step={k === 'wear' ? 0.05 : 1} className="ml-auto block h-9 w-20 text-right" onCommit={set(k)} />
                    </TableCell>
                  ))}
                  <TableCell className="text-right font-semibold tabular-nums">{fmt(perKm, 2)}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

function MarketRefs() {
  const d = useData()
  const update = useUpdate()
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-semibold">Market reference</CardTitle>
        <CardDescription>Typical UAE asking prices used for the market check and matrix colours. Sample ranges: replace them with your own competitor survey.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tow class</TableHead>
              <TableHead className="text-right">Call-out low</TableHead>
              <TableHead className="text-right">Call-out high</TableHead>
              <TableHead className="text-right">Per km low</TableHead>
              <TableHead className="text-right">Per km high</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {CLASSES.map((c) => {
              const m = d.market[c.id]
              return (
                <TableRow key={c.id}>
                  <TableCell className="font-medium whitespace-nowrap">{c.name}</TableCell>
                  {([['b', 0], ['b', 1], ['k', 0], ['k', 1]] as const).map(([k, i]) => (
                    <TableCell key={k + i}>
                      <NumInput
                        aria-label={`${c.name} ${k}${i}`}
                        value={m[k][i]}
                        step={k === 'k' ? 0.1 : 10}
                        className="ml-auto block h-9 w-20 text-right"
                        onCommit={(v) => update((x) => void (x.market[c.id][k][i] = Number(v) || 0))}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Roadside service</TableHead>
              <TableHead className="text-right">Low</TableHead>
              <TableHead className="text-right">High</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {SERVICES.filter((s) => !s.tow).map((s) => {
              const r = d.svcMarket[s.id] ?? [0, 0]
              return (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  {[0, 1].map((i) => (
                    <TableCell key={i}>
                      <NumInput
                        aria-label={`${s.name} ${i ? 'high' : 'low'}`}
                        value={r[i]}
                        step={10}
                        className="ml-auto block h-9 w-20 text-right"
                        onCommit={(v) =>
                          update((x) => {
                            const cur = x.svcMarket[s.id] ?? [0, 0]
                            cur[i] = Number(v) || 0
                            x.svcMarket[s.id] = cur
                          })
                        }
                      />
                    </TableCell>
                  ))}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

const SETTINGS: { k: keyof Settings; label: string; step?: number; hint?: string }[] = [
  { k: 'vat', label: 'VAT %' },
  { k: 'road', label: 'Road factor', step: 0.05, hint: 'Straight line × this when Google is off' },
  { k: 'night', label: 'Night surcharge %' },
  { k: 'weekend', label: 'Weekend / holiday %' },
  { k: 'urgent', label: 'Priority surcharge %' },
  { k: 'toll', label: 'AED per toll gate', hint: 'Salik 4–6 by time of day; Darb 4 at peak' },
  { k: 'free', label: 'Roadside free radius, km' },
  { k: 'target', label: 'Target margin %' },
  { k: 'speed', label: 'Average truck speed km/h' },
  { k: 'handling', label: 'Hook-up & handling, h', step: 0.25 },
  { k: 'validity', label: 'Quote validity, hours' },
]

function SettingsCard() {
  const d = useData()
  const update = useUpdate()
  const maps = useMaps()
  const [key, setKey] = React.useState(getMapsKey)
  const s = d.settings
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-semibold">Settings</CardTitle>
        <CardDescription>Company details, pricing defaults, yards, Google Maps and data backup.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        <div className="grid gap-4 @xl:grid-cols-2 @5xl:grid-cols-4">
          <Field label="Company name on quotes" htmlFor="co" className="@xl:col-span-2">
            <Input id="co" value={s.company} onChange={(e) => update((x) => void (x.settings.company = e.target.value))} />
          </Field>
          <Field label="Website" htmlFor="site" hint="Shown on quotes, proposals, rate cards and agreements.">
            <Input id="site" value={s.website ?? ''} onChange={(e) => update((x) => void (x.settings.website = e.target.value.trim()))} />
          </Field>
          <Field label="Company VAT TRN" htmlFor="trn">
            <Input id="trn" value={s.trn} inputMode="numeric" maxLength={15} onChange={(e) => update((x) => void (x.settings.trn = e.target.value))} />
          </Field>
          {SETTINGS.map((f) => (
            <Field key={f.k} label={f.label} htmlFor={`s-${f.k}`} hint={f.hint}>
              <NumInput id={`s-${f.k}`} value={s[f.k] as number} step={f.step ?? 1} min={0} onCommit={(v) => update((x) => void ((x.settings[f.k] as number) = Number(v) || 0))} />
            </Field>
          ))}
        </div>

        <div className="grid gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Dispatch yards</h3>
            <Button variant="outline" size="sm" onClick={() => update((x) => void x.depots.push({ id: uid('d'), name: 'New yard', lat: 25.2, lng: 55.3 }))}>
              <Plus /> Add yard
            </Button>
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Yard</TableHead>
                  <TableHead className="text-right">Latitude</TableHead>
                  <TableHead className="text-right">Longitude</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.depots.map((y, i) => (
                  <TableRow key={y.id}>
                    <TableCell>
                      <Input aria-label="Yard name" value={y.name} className="h-9 min-w-48" onChange={(e) => update((x) => void (x.depots[i].name = e.target.value))} />
                    </TableCell>
                    {(['lat', 'lng'] as const).map((k) => (
                      <TableCell key={k}>
                        <NumInput aria-label={k} value={y[k]} step={0.001} className="ml-auto block h-9 w-28 text-right" onCommit={(v) => update((x) => void (x.depots[i][k] = Number(v) || 0))} />
                      </TableCell>
                    ))}
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${y.name}`}
                        disabled={d.depots.length < 2}
                        onClick={() =>
                          update((x) => {
                            x.depots.splice(i, 1)
                            if (x.job.depot === y.id) x.job.depot = 'auto'
                          })
                        }
                      >
                        <Trash2 />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="grid gap-3 @5xl:grid-cols-2">
          <div className="grid content-start gap-2">
            <h3 className="text-base font-semibold">
              Google Maps{' '}
              <Badge variant={maps.state === 'ready' ? 'default' : maps.state === 'failed' ? 'destructive' : 'secondary'} className="ml-1 align-middle font-sans">
                {maps.state === 'ready' ? 'Live' : maps.state === 'failed' ? 'Failed to load' : maps.state === 'loading' ? 'Loading' : 'Off'}
              </Badge>
            </h3>
            <p className="text-muted-foreground text-sm">
              Enable Maps JavaScript, Places (New), Routes and Geocoding APIs on a browser key restricted to your site's address. A key passed by the host app or set as VITE_GOOGLE_MAPS_API_KEY takes priority.
            </p>
            <div className="flex gap-2">
              <Input aria-label="Google Maps API key" value={key} disabled={keyFromEnv() || maps.hostKey} placeholder="AIza…" onChange={(e) => setKey(e.target.value.trim())} className="font-mono" />
              <Button
                disabled={keyFromEnv() || maps.hostKey}
                onClick={() => {
                  setMapsKey(key)
                  location.reload()
                }}
              >
                Save & reload
              </Button>
            </div>
          </div>
          <DataTools />
        </div>
      </CardContent>
    </Card>
  )
}

function DataTools() {
  const d = useData()
  const replace = useStudio((s) => s.replace)
  const reset = useStudio((s) => s.reset)
  const [json, setJson] = React.useState('')
  const dump = () => JSON.stringify(d, null, 2)
  return (
    <div className="grid content-start gap-2">
      <h3 className="text-base font-semibold">Data</h3>
      <p className="text-muted-foreground text-sm">Everything is saved in this browser. Export a backup before clearing browser data or to move to another computer.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={async () => ((await saveFile('pricing-studio-backup.json', dump())) ? toast.success('Backup saved') : toast.error('Download declined'))}>
          <Download /> Download backup
        </Button>
        <Button variant="outline" onClick={async () => ((await copyText(dump())) ? toast.success('Backup copied') : toast.error('Copy blocked'))}>
          <ClipboardCopy /> Copy backup
        </Button>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline">
              <Upload /> Restore
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Restore a backup</DialogTitle>
              <DialogDescription>Paste the backup JSON. It replaces all lists, parties, quotes and settings in this browser.</DialogDescription>
            </DialogHeader>
            <Textarea rows={8} value={json} onChange={(e) => setJson(e.target.value)} className="font-mono text-xs" aria-label="Backup JSON" />
            <Input type="file" accept="application/json,.json" aria-label="Backup file" onChange={async (e) => setJson((await e.target.files?.[0]?.text()) ?? '')} />
            <DialogFooter>
              <Button
                onClick={() => {
                  try {
                    const parsed = JSON.parse(json) as StudioData
                    if (parsed.v !== 1 || !Array.isArray(parsed.lists) || !parsed.settings) throw new Error('Not a studio backup')
                    replace(parsed)
                    toast.success('Backup restored')
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : 'Invalid backup')
                  }
                }}
              >
                Restore
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="ghost" className="text-destructive">
              <RotateCcw /> Reset sample data
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Reset to sample data?</DialogTitle>
              <DialogDescription>Your lists, parties, quotes and settings in this browser are replaced with the examples. Download a backup first if you need them.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="destructive"
                onClick={() => {
                  reset()
                  toast('Sample data restored')
                }}
              >
                Reset
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}
