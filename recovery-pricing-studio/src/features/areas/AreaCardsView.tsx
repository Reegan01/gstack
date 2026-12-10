import * as React from 'react'
import { Download, FileUp, Plus, Trash2, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Field, NumInput, SimpleSelect } from '@/components/field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { cardPrice, coverage, describeRule, fitModel, parseRateTable, parseRateText, upsertRule, type CoverRow, type CoverStatus, type ParseResult } from '@/domain/area-rates'
import { CLASSES, EMIRATES, type Emirate } from '@/domain/catalog'
import { AREAS, NODE, REGION_NODES, nodeLabel } from '@/domain/gazetteer'
import type { AreaCard, ClassId } from '@/domain/types'
import { aed, fmt, saveFile } from '@/lib/format'
import { cn } from '@/lib/utils'
import { readTable } from '@/features/planner/sheet-io'
import { uid, today, useData, useUpdate } from '@/store/studio'
import { cardXlsx, missingCsv, missingXlsx } from './card-io'
import { NodePicker } from './NodePicker'
import { RateRequests } from './RateRequests'

const STATUS: Record<CoverStatus, { label: string; cls: string }> = {
  exact: { label: 'Own price', cls: 'border-transparent bg-good/15 text-good' },
  broader: { label: 'Broader rule', cls: 'border-transparent bg-secondary text-secondary-foreground' },
  estimate: { label: 'Estimate', cls: 'border-dashed border-border' },
  open: { label: 'No price', cls: 'border-transparent bg-destructive/10 text-destructive' },
  off: { label: 'Not served', cls: 'border-transparent bg-muted text-muted-foreground line-through' },
}

function useCardOps(id: string | undefined) {
  const update = useUpdate()
  return (fn: (c: AreaCard, d: ReturnType<typeof useData>) => void) =>
    update((d) => {
      const c = d.cards.find((x) => x.id === id)
      if (c) fn(c, d)
    })
}

/**
 * Area rate cards: price lists keyed by the offline UAE place tree. Paste a provider's list as they
 * sent it, fix anything the reader wasn't sure of, then see exactly which areas it misses.
 */
export function AreaCardsView() {
  const d = useData()
  const update = useUpdate()
  const [sel, setSel] = React.useState<string | undefined>(d.cards[0]?.id)
  const card = d.cards.find((c) => c.id === sel) ?? d.cards[0]
  const create = () => {
    const id = uid('A')
    update((x) => void x.cards.unshift({ id, name: 'New rate card', provider: '', base: null, symmetric: true, classes: ['car', 'suv'], rules: [], created: today() }))
    setSel(id)
  }
  return (
    <div className="grid gap-4 @5xl:grid-cols-[260px_1fr]">
      <aside className="grid content-start gap-2">
        <Button onClick={create}>
          <Plus /> New rate card
        </Button>
        <ul className="grid gap-1" aria-label="Rate cards">
          {d.cards.map((c) => (
            <li key={c.id}>
              <button onClick={() => setSel(c.id)} className={cn('hover:bg-muted grid w-full gap-0.5 rounded-md border px-3 py-2 text-left', card?.id === c.id && 'border-primary bg-muted')}>
                <span className="truncate text-sm font-medium">{c.name}</span>
                <span className="text-muted-foreground text-[12px]">
                  {c.rules.length} prices{c.base ? ` · from ${NODE[c.base]?.name}` : ''}
                  {c.provider ? ` · ${d.providers.find((p) => p.id === c.provider)?.name ?? ''}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground text-[12px] leading-snug">
          Every price is between two places of a fixed UAE place list ({AREAS.length} areas in {REGION_NODES.length} cities and regions), so a route can't be entered twice and gaps can be counted.
        </p>
      </aside>
      {card ? <CardDetail key={card.id} card={card} onDeleted={() => setSel(undefined)} /> : <p className="text-muted-foreground">No rate cards yet.</p>}
    </div>
  )
}

function CardDetail({ card, onDeleted }: { card: AreaCard; onDeleted: () => void }) {
  const d = useData()
  const update = useUpdate()
  const edit = useCardOps(card.id)
  const model = React.useMemo(() => fitModel(card, d.settings.road), [card, d.settings.road])
  const linkProvider = (pid: string) =>
    update((x) => {
      for (const p of x.providers) if (p.card === card.id) p.card = null
      const c = x.cards.find((y) => y.id === card.id)!
      c.provider = pid
      const p = x.providers.find((y) => y.id === pid)
      if (p) {
        p.card = card.id
        if (!c.base && p.base) c.base = AREAS.reduce((a, b) => (Math.hypot(b.lat - p.base!.lat, b.lng - p.base!.lng) < Math.hypot(a.lat - p.base!.lat, a.lng - p.base!.lng) ? b : a)).id
      }
    })
  return (
    <div className="grid min-w-0 content-start gap-4">
      <section aria-label="Card settings" className="bg-card grid gap-3 rounded-lg border p-4 @3xl:grid-cols-4">
        <Field label="Name" htmlFor="ac-name" className="@3xl:col-span-2">
          <Input id="ac-name" value={card.name} onChange={(e) => edit((c) => void (c.name = e.target.value))} />
        </Field>
        <Field label="Cost for provider" htmlFor="ac-prov" hint="Their jobs and subcontracted price lists are costed from this card.">
          <SimpleSelect id="ac-prov" value={card.provider || 'none'} onChange={(v) => linkProvider(v === 'none' ? '' : v)}
            options={[{ value: 'none', label: 'Not linked' }, ...d.providers.map((p) => ({ value: p.id, label: p.name }))]} />
        </Field>
        <Field label="Trucks start from" hint="For lists like “from Al Quoz to …”.">
          <NodePicker aria-label="Base" value={card.base} levels={['area']} placeholder="No base" onChange={(id) => edit((c) => void (c.base = id))} />
        </Field>
        <label className="flex items-center justify-between gap-3 text-sm @3xl:col-span-2">
          Same price both directions (A → B = B → A)
          <Switch checked={card.symmetric} onCheckedChange={(v) => edit((c) => void (c.symmetric = v))} />
        </label>
        <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm @3xl:col-span-2">
          <legend className="text-muted-foreground mb-1 text-[13px] font-semibold">Vehicle classes (others use the zone list)</legend>
          {CLASSES.map((c) => (
            <label key={c.id} className="flex items-center gap-1.5">
              <Checkbox checked={card.classes.includes(c.id)} onCheckedChange={(v) => edit((x) => void (x.classes = v ? [...x.classes, c.id] : x.classes.filter((k) => k !== c.id)))} />
              {c.short}
            </label>
          ))}
        </fieldset>
      </section>

      <ImportPrices card={card} />
      <RateRequests card={card} />
      <Coverage card={card} />
      <Rules card={card} />

      <section aria-label="Price model" className="bg-card grid gap-2 rounded-lg border p-4 text-sm">
        <h2 className="text-base font-semibold">Estimate for pairs without a price</h2>
        {model ? (
          <>
            <p>
              Fitted to this card's {model.n} prices: AED {fmt(model.a)} + {fmt(model.b, 2)} per loaded km
              {model.usesBase ? ` + ${fmt(model.c, 2)} per empty km from ${NODE[card.base!].name}` : ''}. It explains {fmt(model.r2 * 100)}% of the price differences; typical error ±{fmt(model.mape)}%.
            </p>
            <p className="text-muted-foreground text-[13px]">Estimates are shown as estimates everywhere and cost jobs only until the provider gives a real price.</p>
          </>
        ) : (
          <p className="text-muted-foreground">Needs at least 3 prices between areas or cities.</p>
        )}
        <Tester card={card} />
      </section>

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={async () => { const f = await cardXlsx(card); void saveFile(f.name, f.blob) }}>
          <Download /> Card (Excel)
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (!confirm(`Delete “${card.name}”?`)) return
            update((x) => {
              x.cards = x.cards.filter((c) => c.id !== card.id)
              for (const p of x.providers) if (p.card === card.id) p.card = null
            })
            onDeleted()
          }}
        >
          <Trash2 /> Delete card
        </Button>
      </div>
    </div>
  )
}

/* ---------- Import ---------- */

interface Draft {
  key: string
  raw: string
  from: string | null
  to: string | null
  price: number
  note: string
  flag: string
  on: boolean
}

function toDrafts(r: ParseResult): Draft[] {
  return r.rows.map((x, i) => {
    const flags = [
      x.from.how === 'partial' && `pickup read from “${x.fromText}”`,
      x.to.how === 'partial' && `drop-off read from “${x.toText}”`,
      x.from.assumed,
      x.to.assumed,
    ].filter(Boolean) as string[]
    return {
      key: `${i}`, raw: x.raw, from: x.from.node, to: x.to.node, price: x.price,
      note: [x.from.note, x.to.note].filter(Boolean).join('; '), flag: flags.join(' · '), on: !!(x.from.node && x.to.node),
    }
  })
}

function ImportPrices({ card }: { card: AreaCard }) {
  const edit = useCardOps(card.id)
  const [text, setText] = React.useState('')
  const [drafts, setDrafts] = React.useState<Draft[] | null>(null)
  const [unread, setUnread] = React.useState<string[]>([])
  const read = (r: ParseResult) => {
    if (r.base?.node && !card.base) {
      edit((c) => void (c.base = r.base!.node))
      toast.info(`Base set to ${NODE[r.base.node].name} from the list`)
    }
    setDrafts(toDrafts(r))
    setUnread(r.unread)
    if (!r.rows.length) toast.error('No prices found. Each line needs a place and a price.')
  }
  const set = (key: string, patch: Partial<Draft>) => setDrafts((ds) => ds!.map((x) => (x.key === key ? { ...x, ...patch, on: patch.on ?? (patch.from || patch.to ? true : x.on) } : x)))
  const apply = () => {
    const take = drafts!.filter((x) => x.on && x.from && x.to)
    const changes: string[] = []
    let added = 0
    edit((c) => {
      for (const x of take) {
        const r = upsertRule(c, { id: uid('ar'), from: x.from!, to: x.to!, price: x.price, text: x.raw, note: x.note })
        if (r.replaced != null) changes.push(`${describeRule({ from: x.from!, to: x.to! }, c.symmetric)}: ${r.replaced} → ${x.price}`)
        else if (!r.existed) added++
      }
    })
    const same = take.length - changes.length - added
    toast.success(`Card updated: ${added} new, ${changes.length} changed${same > 0 ? `, ${same} unchanged` : ''}`)
    if (changes.length) toast.info(`Changed prices: ${changes.slice(0, 6).join(' · ')}${changes.length > 6 ? ` and ${changes.length - 6} more` : ''}`, { duration: 10000 })
    setDrafts(null)
    setText('')
  }
  const sameKey = new Map<string, number>()
  for (const x of drafts ?? []) if (x.on && x.from && x.to) {
    const k = card.symmetric && x.from > x.to ? `${x.to}|${x.from}` : `${x.from}|${x.to}`
    sameKey.set(k, (sameKey.get(k) ?? 0) + 1)
  }
  return (
    <section aria-labelledby="ai-title" className="bg-card grid gap-3 rounded-lg border p-4">
      <h2 id="ai-title" className="text-base font-semibold">
        Add prices from a list
      </h2>
      <p className="text-muted-foreground text-[13px]">
        Paste the list as the provider sent it (PDF text, email, WhatsApp) or open an Excel / CSV file. Lines like “Al Barsha Al Quoz 100” and “Ras Al Khor 150” (same pickup as above) are read; spellings like “DIP 1 & 2”, “JVC (Jumeirah Village Circle)” or “Al Qudra / Al Qudra Lake” resolve to one area.
      </p>
      <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Al Barsha  Al Quoz  100\nRas Al Khor  150\nSharjah  220'} aria-label="Price list text" className="font-mono text-[12px]" />
      <div className="flex flex-wrap gap-2">
        <Button disabled={!text.trim()} onClick={() => read(parseRateText(text))}>
          Read list
        </Button>
        <Button variant="outline" asChild>
          <label>
            <FileUp /> Open file
            <input
              type="file"
              accept=".csv,.txt,.xlsx"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f) return
                try {
                  read(/\.txt$/i.test(f.name) ? parseRateText(await f.text()) : parseRateTable(await readTable(f), card.base))
                } catch (err) {
                  toast.error((err as Error).message)
                }
              }}
            />
          </label>
        </Button>
      </div>
      {drafts && (
        <div className="grid gap-2">
          <p className="text-sm">
            {drafts.length} prices read · {drafts.filter((x) => x.flag).length} to check · {drafts.filter((x) => !x.from || !x.to).length} need a place
            {unread.length ? ` · ${unread.length} lines not read` : ''}
          </p>
          <div className="max-h-[480px] overflow-auto rounded-md border">
            <table className="w-full text-[13px]">
              <thead className="bg-muted/50 text-muted-foreground sticky top-0 text-left text-[12px]">
                <tr>
                  <th className="px-2 py-1.5 font-medium">Use</th>
                  <th className="px-2 py-1.5 font-medium">As written</th>
                  <th className="px-2 py-1.5 font-medium">From</th>
                  <th className="px-2 py-1.5 font-medium">To</th>
                  <th className="px-2 py-1.5 text-right font-medium">AED</th>
                </tr>
              </thead>
              <tbody>
                {drafts.map((x) => {
                  const k = x.from && x.to ? (card.symmetric && x.from > x.to ? `${x.to}|${x.from}` : `${x.from}|${x.to}`) : ''
                  const twice = k && (sameKey.get(k) ?? 0) > 1
                  return (
                    <tr key={x.key} className={cn('border-t align-top', !x.on && 'text-muted-foreground')}>
                      <td className="px-2 py-1.5">
                        <Checkbox aria-label="Use this price" checked={x.on} disabled={!x.from || !x.to} onCheckedChange={(v) => set(x.key, { on: v === true })} />
                      </td>
                      <td className="max-w-64 px-2 py-1.5">
                        <div className="truncate font-mono text-[12px]">{x.raw}</div>
                        {x.flag && <div className="text-[11px] text-amber-700 dark:text-amber-400">{x.flag}</div>}
                        {x.note && <div className="text-muted-foreground text-[11px]">Note: {x.note}</div>}
                        {twice && <div className="text-destructive text-[11px]">Same pair appears more than once; the last one is kept</div>}
                      </td>
                      <td className="px-2 py-1.5">
                        <NodePicker aria-label="From" value={x.from} invalid={!x.from} onChange={(id) => set(x.key, { from: id })} className="w-44" />
                      </td>
                      <td className="px-2 py-1.5">
                        <NodePicker aria-label="To" value={x.to} invalid={!x.to} onChange={(id) => set(x.key, { to: id })} className="w-44" />
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{fmt(x.price)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {unread.length > 0 && (
            <details className="text-[13px]">
              <summary className="cursor-pointer">Lines not read ({unread.length})</summary>
              <ul className="text-muted-foreground mt-1 list-disc pl-5 font-mono text-[12px]">
                {unread.map((u, i) => (
                  <li key={i}>{u}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="flex gap-2">
            <Button onClick={apply} disabled={!drafts.some((x) => x.on && x.from && x.to)}>
              Add {drafts.filter((x) => x.on && x.from && x.to).length} prices to the card
            </Button>
            <Button variant="ghost" onClick={() => setDrafts(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

/* ---------- Coverage ---------- */

function Coverage({ card }: { card: AreaCard }) {
  const d = useData()
  const edit = useCardOps(card.id)
  const [picked, setPick] = React.useState<string | null>(null)
  const pick = picked === 'base' && !card.base ? 'card' : (picked ?? (card.base ? 'base' : 'card'))
  const [ems, setEms] = React.useState<Emirate[]>(['Dubai'])
  const [level, setLevel] = React.useState<'area' | 'region'>('area')
  const [show, setShow] = React.useState<'gaps' | 'all'>('gaps')
  const froms = React.useMemo(() => {
    if (pick === 'base') return card.base ? [card.base] : []
    if (pick === 'card') return [...new Set(card.rules.map((r) => r.from).filter((f) => NODE[f]?.level === 'area'))]
    return AREAS.filter((a) => a.emirate === pick).map((a) => a.id)
  }, [pick, card])
  const tos = React.useMemo(() => (level === 'area' ? AREAS : REGION_NODES).filter((n) => ems.includes(n.emirate)).map((n) => n.id), [level, ems])
  const rows = React.useMemo(() => coverage(card, froms, tos, d.settings.road), [card, froms, tos, d.settings.road])
  const count = (s: CoverStatus) => rows.filter((r) => r.status === s).length
  const gaps = rows.filter((r) => r.status !== 'exact' && r.status !== 'off')
  const shown = (show === 'gaps' ? gaps : rows).slice(0, 300)
  const acceptEstimates = () => {
    const est = rows.filter((r) => r.status === 'estimate' && r.price)
    edit((c) => {
      for (const r of est) upsertRule(c, { id: uid('ar'), from: r.from, to: r.to, price: r.price!, text: 'Estimate accepted', note: 'estimate' })
    })
    toast.success(`${est.length} estimates added as prices (marked “estimate”)`)
  }
  return (
    <section aria-labelledby="cv-title" className="bg-card grid gap-3 rounded-lg border p-4">
      <h2 id="cv-title" className="text-base font-semibold">
        Coverage: which trips have a price
      </h2>
      <div className="grid gap-3 @3xl:grid-cols-3">
        <Field label="Pickups" htmlFor="cv-from">
          <SimpleSelect id="cv-from" value={pick} onChange={setPick}
            options={[
              ...(card.base ? [{ value: 'base', label: `From the base (${NODE[card.base].name})` }] : []),
              { value: 'card', label: 'Every pickup on this card' },
              ...EMIRATES.map((e) => ({ value: e, label: `Every area of ${e}` })),
            ]} />
        </Field>
        <Field label="Drop-offs in">
          <div className="flex flex-wrap gap-1">
            {EMIRATES.map((e) => (
              <Button key={e} size="sm" variant={ems.includes(e) ? 'default' : 'outline'} aria-pressed={ems.includes(e)} onClick={() => setEms(ems.includes(e) ? ems.filter((x) => x !== e) : [...ems, e])}>
                {e}
              </Button>
            ))}
          </div>
        </Field>
        <Field label="Drop-off detail" htmlFor="cv-level">
          <SimpleSelect id="cv-level" value={level} onChange={setLevel} options={[{ value: 'area', label: 'Each area' }, { value: 'region', label: 'Each city / region' }]} />
        </Field>
      </div>
      <dl className="grid grid-cols-2 gap-2 @3xl:grid-cols-5">
        {(['exact', 'broader', 'estimate', 'open', 'off'] as CoverStatus[]).map((s) => (
          <div key={s} className="rounded-md border px-3 py-2">
            <dt className="text-muted-foreground text-[12px]">{STATUS[s].label}</dt>
            <dd className="font-semibold tabular-nums">
              {count(s)} <span className="text-muted-foreground text-[12px] font-normal">of {rows.length}</span>
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <SimpleSelect aria-label="Show" className="w-60" value={show} onChange={setShow} options={[{ value: 'gaps', label: 'Pairs without own price' }, { value: 'all', label: 'All pairs' }]} />
        <Button size="sm" disabled={!gaps.length} onClick={async () => { const f = await missingXlsx(card, gaps, d.settings.company); void saveFile(f.name, f.blob) }}>
          <Download /> Ask provider for {gaps.length} prices (Excel)
        </Button>
        <Button size="sm" variant="outline" disabled={!gaps.length} onClick={() => { const f = missingCsv(card, gaps); void saveFile(f.name, f.text) }}>
          CSV
        </Button>
        <Button size="sm" variant="outline" disabled={!count('estimate')} onClick={acceptEstimates}>
          <Wand2 /> Use the {count('estimate')} estimates as prices
        </Button>
      </div>
      {shown.length > 0 && (
        <div className="max-h-[420px] overflow-auto rounded-md border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/50 text-muted-foreground sticky top-0 text-left text-[12px]">
              <tr>
                <th className="px-2 py-1.5 font-medium">From</th>
                <th className="px-2 py-1.5 font-medium">To</th>
                <th className="px-2 py-1.5 text-right font-medium">km</th>
                <th className="px-2 py-1.5 text-right font-medium">AED</th>
                <th className="px-2 py-1.5 font-medium">How</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r: CoverRow) => (
                <tr key={`${r.from}|${r.to}`} className="border-t">
                  <td className="px-2 py-1">{NODE[r.from].name}</td>
                  <td className="px-2 py-1">{nodeLabel(r.to)}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{fmt(r.km)}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{r.price == null ? '—' : r.status === 'estimate' ? `≈ ${fmt(r.price)}` : fmt(r.price)}</td>
                  <td className="px-2 py-1">
                    <Badge variant="outline" className={STATUS[r.status].cls}>{STATUS[r.status].label}</Badge>
                    {r.status === 'broader' && r.rule && <span className="text-muted-foreground ml-1 text-[12px]">{describeRule(r.rule, card.symmetric)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(show === 'gaps' ? gaps : rows).length > 300 && <p className="text-muted-foreground text-[12px]">First 300 shown; the export has all of them.</p>}
    </section>
  )
}

/* ---------- Rules ---------- */

function Rules({ card }: { card: AreaCard }) {
  const edit = useCardOps(card.id)
  const [q, setQ] = React.useState('')
  const [adding, setAdding] = React.useState<{ from: string | null; to: string | null; price: number | '' }>({ from: card.base, to: null, price: '' })
  const t = q.trim().toLowerCase()
  const rules = card.rules
    .filter((r) => !t || `${NODE[r.from]?.name} ${NODE[r.to]?.name} ${r.text}`.toLowerCase().includes(t))
    .sort((a, b) => NODE[a.from].name.localeCompare(NODE[b.from].name) || a.price - b.price)
  return (
    <section aria-labelledby="ru-title" className="bg-card grid gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="ru-title" className="text-base font-semibold">
          Prices on this card ({card.rules.length})
        </h2>
        <Input aria-label="Filter prices" placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} className="ml-auto h-8 w-48" />
      </div>
      <div className="flex flex-wrap items-end gap-2 text-sm">
        <Field label="From">
          <NodePicker aria-label="New price from" value={adding.from} onChange={(id) => setAdding({ ...adding, from: id })} className="w-48" />
        </Field>
        <Field label="To">
          <NodePicker aria-label="New price to" value={adding.to} onChange={(id) => setAdding({ ...adding, to: id })} className="w-48" />
        </Field>
        <Field label="AED" htmlFor="ru-price">
          <NumInput id="ru-price" className="h-8 w-24" allowEmpty value={adding.price} onCommit={(v) => setAdding({ ...adding, price: v })} />
        </Field>
        <Button
          size="sm"
          disabled={!adding.from || !adding.to || !adding.price}
          onClick={() => {
            let old: number | null = null
            edit((c) => void (old = upsertRule(c, { id: uid('ar'), from: adding.from!, to: adding.to!, price: Number(adding.price), text: 'Entered', note: '' }).replaced))
            toast.success(old != null ? `Price changed from ${old}` : 'Price added')
            setAdding({ ...adding, to: null, price: '' })
          }}
        >
          <Plus /> Add or replace
        </Button>
      </div>
      <p className="text-muted-foreground text-[12px]">
        Use a city or emirate for broad prices (“Al Quoz → Sharjah city”, “Within Abu Dhabi city”); a price between two areas overrides them. The same pair can only have one price.
      </p>
      <div className="max-h-[480px] overflow-auto rounded-md border">
        <table className="w-full text-[13px]">
          <thead className="bg-muted/50 text-muted-foreground sticky top-0 text-left text-[12px]">
            <tr>
              <th className="px-2 py-1.5 font-medium">From</th>
              <th className="px-2 py-1.5 font-medium">To</th>
              <th className="px-2 py-1.5 text-right font-medium">AED</th>
              <th className="px-2 py-1.5 font-medium">As written</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="px-2 py-1">{nodeLabel(r.from, NODE[r.from].level === 'area')}</td>
                <td className="px-2 py-1">
                  {NODE[r.to].level === 'area' ? NODE[r.to].name : <b>{NODE[r.to].name}</b>}
                  {NODE[r.to].level !== 'area' && <span className="text-muted-foreground text-[11px]"> · every area</span>}
                </td>
                <td className="px-2 py-1 text-right">
                  <NumInput aria-label="Price" className="ml-auto h-7 w-20 text-right" value={r.price} onCommit={(v) => typeof v === 'number' && v > 0 && edit((c) => void (c.rules.find((x) => x.id === r.id)!.price = v))} />
                </td>
                <td className="text-muted-foreground max-w-72 truncate px-2 py-1 text-[12px]" title={r.text}>
                  {r.text}
                  {r.note ? ` · ${r.note}` : ''}
                </td>
                <td className="px-1 py-1">
                  <Button variant="ghost" size="icon-sm" aria-label="Delete price" onClick={() => edit((c) => void (c.rules = c.rules.filter((x) => x.id !== r.id)))}>
                    <Trash2 />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Tester({ card }: { card: AreaCard }) {
  const d = useData()
  const [from, setFrom] = React.useState<string | null>('jvc')
  const [to, setTo] = React.useState<string | null>('shj-industrial')
  const [cls, setCls] = React.useState<ClassId>('car')
  const res = from && to ? cardPrice(card, from, to, d.settings.road, cls) : null
  return (
    <div className="flex flex-wrap items-end gap-2 border-t pt-3">
      <Field label="Check a trip: from">
        <NodePicker aria-label="Check from" value={from} levels={['area']} onChange={setFrom} className="w-48" />
      </Field>
      <Field label="to">
        <NodePicker aria-label="Check to" value={to} levels={['area']} onChange={setTo} className="w-48" />
      </Field>
      <Field label="Vehicle" htmlFor="ts-cls">
        <SimpleSelect id="ts-cls" className="w-36" value={cls} onChange={setCls} options={CLASSES.map((c) => ({ value: c.id, label: c.short }))} />
      </Field>
      <p className="pb-1.5 text-sm">
        {!from || !to
          ? ''
          : res
            ? (
              <>
                <b>{aed(res.price)}</b> · {STATUS[res.how].label.toLowerCase()}
                {res.rule && res.how === 'broader' ? ` (${describeRule(res.rule, card.symmetric)})` : ''}
              </>
            )
            : card.classes.includes(cls)
              ? 'No price and too few prices to estimate'
              : 'Class not on this card: the provider’s zone list applies'}
      </p>
    </div>
  )
}
