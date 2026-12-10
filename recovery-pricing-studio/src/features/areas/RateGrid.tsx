import * as React from 'react'
import { Ban, ChevronsDown, Copy, Ruler, Undo2, Wand2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { EMIRATES } from '@/domain/catalog'
import { NODE, NODES } from '@/domain/gazetteer'
import {
  acceptSuggestions, adjust, applyBands, clearRows, copyPickup, effective, indexReply, markOff, pasteColumn, progress, rowKey, setGroup, setPrice, setPrices, typoFlags,
  type Band, type Effective, type RateReply, type RateRequest, type RateRow,
} from '@/domain/rate-request'
import { cn } from '@/lib/utils'

const ORDER = new Map(NODES.map((n, i) => [n.id, i]))
const num = (t: string) => {
  const n = Number(t.replace(/aed|dhs?|,|\s/gi, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}
const isOff = (t: string) => /^(x|-|–|no|n\/a|na)$/i.test(t.trim())

export interface RateGridProps {
  req: RateRequest
  reply: RateReply
  onChange: (next: RateReply) => void
  readOnly?: boolean
}

type Show = 'all' | 'empty' | 'answered' | 'flagged'

/**
 * The fill-in sheet. Rows are pre-filled and grouped emirate → city → area, so a provider can answer
 * a whole city in one go, mark a whole emirate "not served", fill by distance bands, take the
 * suggestions, paste a column, or select rows and change them together. Every bulk step can be undone.
 */
export function RateGrid({ req, reply, onChange, readOnly }: RateGridProps) {
  const [pickup, setPickup] = React.useState(req.pickups[0])
  const [sel, setSel] = React.useState<Set<string>>(new Set())
  const [show, setShow] = React.useState<Show>('all')
  const [q, setQ] = React.useState('')
  const [history, setHistory] = React.useState<RateReply[]>([])
  const lastClick = React.useRef<number | null>(null)
  const box = React.useRef<HTMLDivElement>(null)

  const apply = (next: RateReply) => {
    if (readOnly) return
    setHistory((h) => [...h.slice(-29), reply])
    onChange(next)
  }
  const undo = () => {
    const prev = history.at(-1)
    if (!prev) return
    setHistory((h) => h.slice(0, -1))
    onChange(prev)
  }

  const ix = React.useMemo(() => indexReply(reply), [reply])
  const flags = React.useMemo(() => typoFlags(req, reply), [req, reply])
  const prog = React.useMemo(() => progress(req, reply), [req, reply])
  const mine = React.useMemo(() => req.rows.filter((r) => r.from === pickup), [req.rows, pickup])
  const t = q.trim().toLowerCase()
  const visible = React.useMemo(
    () =>
      mine
        .filter((r) => !t || `${NODE[r.to]?.name} ${NODE[NODE[r.to]?.parent ?? '']?.name ?? ''}`.toLowerCase().includes(t))
        .filter((r) => {
          const e = effective(ix, r, req.showSuggest)
          return show === 'all' || (show === 'empty' ? !e.answered : show === 'answered' ? e.answered : flags.has(rowKey(r)))
        })
        .sort((a, b) => EMIRATES.indexOf(NODE[a.to].emirate) - EMIRATES.indexOf(NODE[b.to].emirate) || (ORDER.get(region(a)) ?? 0) - (ORDER.get(region(b)) ?? 0) || a.km - b.km),
    [mine, t, show, ix, flags, req.showSuggest],
  )
  const selected = visible.filter((r) => sel.has(rowKey(r)))

  const toggle = (r: RateRow, i: number, on: boolean, shift: boolean) => {
    const next = new Set(sel)
    const range = shift && lastClick.current != null ? visible.slice(Math.min(i, lastClick.current), Math.max(i, lastClick.current) + 1) : [r]
    for (const x of range) on ? next.add(rowKey(x)) : next.delete(rowKey(x))
    lastClick.current = i
    setSel(next)
  }
  const selectAll = (rows: RateRow[], on: boolean) => {
    const next = new Set(sel)
    for (const r of rows) on ? next.add(rowKey(r)) : next.delete(rowKey(r))
    setSel(next)
  }
  const focusRow = (i: number) => box.current?.querySelector<HTMLInputElement>(`[data-rate-input="${i}"]`)?.focus()
  const nextEmpty = () => {
    const i = visible.findIndex((r) => !effective(ix, r, req.showSuggest).answered)
    if (i < 0) return toast.success('Every row on screen is answered')
    focusRow(i)
  }

  // Group rows emirate → region for headers.
  const tree: { emirate: string; regions: { id: string; rows: { r: RateRow; i: number }[] }[] }[] = []
  visible.forEach((r, i) => {
    const em = NODE[r.to].emirate
    let e = tree.at(-1)
    if (e?.emirate !== em) tree.push((e = { emirate: em, regions: [] }))
    const rg = region(r)
    let g = e.regions.at(-1)
    if (g?.id !== rg) e.regions.push((g = { id: rg, rows: [] }))
    g.rows.push({ r, i })
  })

  return (
    <div className="grid gap-3" ref={box}>
      <div className="bg-card sticky top-0 z-10 grid gap-2 rounded-lg border p-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span>
            <b className="tabular-nums">{prog.priced}</b> priced · <b className="tabular-nums">{prog.off}</b> not served · <b className="tabular-nums">{prog.left}</b> left
          </span>
          <div className="bg-muted h-2 min-w-32 flex-1 overflow-hidden rounded-full" role="progressbar" aria-label="Answered" aria-valuenow={prog.priced + prog.off} aria-valuemax={prog.total}>
            <div className="bg-primary h-full" style={{ width: `${((prog.priced + prog.off) / Math.max(1, prog.total)) * 100}%` }} />
          </div>
          <Button size="sm" variant="outline" onClick={nextEmpty}>
            <ChevronsDown /> Next empty
          </Button>
          {!readOnly && (
            <Button size="sm" variant="ghost" disabled={!history.length} onClick={undo}>
              <Undo2 /> Undo
            </Button>
          )}
        </div>
        {req.pickups.length > 1 && (
          <div className="flex flex-wrap items-center gap-1 text-sm" role="tablist" aria-label="Pickup">
            <span className="text-muted-foreground mr-1">From</span>
            {req.pickups.map((p) => (
              <Button key={p} size="sm" role="tab" aria-selected={p === pickup} variant={p === pickup ? 'default' : 'outline'} onClick={() => (setPickup(p), setSel(new Set()))}>
                {NODE[p]?.name ?? p}
              </Button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Find an area" placeholder="Find an area" value={q} onChange={(e) => setQ(e.target.value)} className="h-8 w-44" />
          <div className="flex gap-1" role="group" aria-label="Show">
            {(['all', 'empty', 'answered', 'flagged'] as Show[]).map((s) => (
              <Button key={s} size="sm" variant={show === s ? 'secondary' : 'ghost'} aria-pressed={show === s} onClick={() => setShow(s)}>
                {s === 'all' ? 'All' : s === 'empty' ? 'Empty' : s === 'answered' ? 'Answered' : `Check (${[...flags.keys()].filter((k) => k.startsWith(`${pickup}|`)).length})`}
              </Button>
            ))}
          </div>
        </div>
        {selected.length > 0 && !readOnly && <SelectionBar rows={selected} reply={reply} apply={apply} clear={() => setSel(new Set())} />}
      </div>

      {!readOnly && <QuickFill req={req} reply={reply} pickup={pickup} rows={mine} apply={apply} />}

      <div className="grid gap-2">
        {tree.map((e) => {
          const emRows = e.regions.flatMap((g) => g.rows.map((x) => x.r))
          return (
            <details key={e.emirate} open className="bg-card rounded-lg border">
              <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2">
                <span className="font-semibold">{e.emirate}</span>
                <span className="text-muted-foreground text-[12px]">{emRows.length} destinations</span>
                {!readOnly && <GroupControls from={pickup} to={`em:${e.emirate}`} label={`all of ${e.emirate}`} rows={emRows} ix={ix} reply={reply} apply={apply} sel={sel} selectAll={selectAll} />}
              </summary>
              {e.regions.map((g) => (
                <div key={g.id} className="border-t">
                  <div className="bg-muted/40 flex flex-wrap items-center gap-2 px-3 py-1.5 text-[13px]">
                    <span className="font-medium">{NODE[g.id]?.name ?? g.id}</span>
                    {!readOnly && g.id !== `em:${e.emirate}` && <GroupControls from={pickup} to={g.id} label={`all of ${NODE[g.id]?.name}`} rows={g.rows.map((x) => x.r)} ix={ix} reply={reply} apply={apply} sel={sel} selectAll={selectAll} />}
                  </div>
                  <ul>
                    {g.rows.map(({ r, i }) => (
                      <Row
                        key={rowKey(r)} r={r} i={i} e={effective(ix, r, req.showSuggest)} flag={flags.get(rowKey(r))} checked={sel.has(rowKey(r))} readOnly={readOnly}
                        onCheck={(on, shift) => toggle(r, i, on, shift)}
                        onPrice={(p) => apply(setPrice(reply, r, p))}
                        onOff={(off) => apply(off ? markOff(reply, [r]) : clearRows(reply, [r]))}
                        onPaste={(text) => {
                          const res = pasteColumn(reply, visible.slice(i), text)
                          apply(res.reply)
                          toast.success(`${res.used} rows filled from the pasted list`)
                        }}
                        onNext={() => focusRow(i + 1)}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </details>
          )
        })}
        {!visible.length && <p className="text-muted-foreground p-4 text-sm">Nothing to show with this filter.</p>}
      </div>
    </div>
  )
}

/** The city/region a row's destination belongs to (or the destination itself when it is one). */
function region(r: RateRow) {
  const n = NODE[r.to]
  return n?.level === 'area' ? (n.parent ?? r.to) : r.to
}

function Row({ r, i, e, flag, checked, readOnly, onCheck, onPrice, onOff, onPaste, onNext }: {
  r: RateRow; i: number; e: Effective; flag?: string; checked: boolean; readOnly?: boolean
  onCheck: (on: boolean, shift: boolean) => void; onPrice: (p: number | null) => void; onOff: (off: boolean) => void; onPaste: (t: string) => void; onNext: () => void
}) {
  const own = e.how === 'own'
  const shown = e.off ? '' : own && e.price != null ? String(e.price) : ''
  const placeholder = e.off ? 'Not served' : e.how === 'group' || e.how === 'current' || e.how === 'suggest' ? String(e.price ?? '') : '—'
  const commit = (el: HTMLInputElement) => {
    const v = el.value.trim()
    if (v === shown) return
    if (isOff(v)) return onOff(true)
    onPrice(v ? num(v) : null)
  }
  const shift = React.useRef(false)
  return (
    <li className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-1.5 first:border-t-0', checked && 'bg-primary/5', e.off && 'text-muted-foreground')}>
      {!readOnly && (
        <span onPointerDown={(ev) => (shift.current = ev.shiftKey)}>
          <Checkbox aria-label={`Select ${NODE[r.to]?.name}`} checked={checked} onCheckedChange={(v) => onCheck(v === true, shift.current)} />
        </span>
      )}
      <span className="min-w-36 flex-1">
        <span className={cn(e.off && 'line-through')}>{NODE[r.to]?.name ?? r.to}</span>
        <span className="text-muted-foreground ml-2 text-[12px] tabular-nums">{r.km} km</span>
        {flag && <span className="block text-[12px] text-amber-700 dark:text-amber-400">{flag}</span>}
      </span>
      <span className="text-muted-foreground w-24 text-right text-[11px]">
        {e.how === 'group' ? (e.off ? 'whole area: no' : `${e.group?.to.startsWith('em:') ? 'emirate' : 'city'} price`) : e.how === 'current' ? 'current price' : e.how === 'suggest' ? 'suggested' : own && e.src && e.src !== 'own' ? `from ${e.src}` : ''}
      </span>
      <Input
        key={`${shown}|${placeholder}`}
        data-rate-input={i}
        aria-label={`Price to ${NODE[r.to]?.name}`}
        inputMode="decimal"
        enterKeyHint="next"
        defaultValue={shown}
        placeholder={placeholder}
        readOnly={readOnly || e.off}
        className={cn('h-9 w-28 text-right tabular-nums', !own && 'placeholder:text-foreground/45')}
        onBlur={(ev) => commit(ev.currentTarget)}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault()
            commit(ev.currentTarget)
            onNext()
          }
        }}
        onPaste={(ev) => {
          const text = ev.clipboardData.getData('text')
          if (/[\n\t]/.test(text.trim())) {
            ev.preventDefault()
            onPaste(text)
          }
        }}
      />
      {!readOnly && (
        <Button size="icon-sm" variant={e.off && own ? 'secondary' : 'ghost'} aria-pressed={e.off && own} aria-label={e.off && own ? `Serve ${NODE[r.to]?.name} again` : `Not served: ${NODE[r.to]?.name}`} title={e.off && own ? 'We do serve it' : "We don't go there"} onClick={() => onOff(!(e.off && own))}>
          <Ban />
        </Button>
      )}
    </li>
  )
}

function GroupControls({ from, to, label, rows, ix, reply, apply, sel, selectAll }: {
  from: string; to: string; label: string; rows: RateRow[]; ix: ReturnType<typeof indexReply>; reply: RateReply; apply: (r: RateReply) => void
  sel: Set<string>; selectAll: (rows: RateRow[], on: boolean) => void
}) {
  const g = ix.groups.get(`${from}|${to}`)
  const all = rows.length > 0 && rows.every((r) => sel.has(rowKey(r)))
  // Inside <summary>: keep clicks and keys on these controls from opening/closing the section.
  const stop = (ev: React.SyntheticEvent) => ev.stopPropagation()
  return (
    <span className="ml-auto flex items-center gap-2" onClick={(ev) => (ev.stopPropagation(), ev.preventDefault())} onKeyDown={stop} onKeyUp={(ev) => (ev.stopPropagation(), ev.key === ' ' && ev.preventDefault())}>
      <label className="text-muted-foreground flex items-center gap-1 text-[12px]">
        <Checkbox aria-label={`Select ${label}`} checked={all} onCheckedChange={(v) => selectAll(rows, v === true)} /> select
      </label>
      <Input
        key={`${g?.price ?? ''}|${g?.off}`}
        aria-label={`One price for ${label}`}
        inputMode="decimal"
        placeholder={g?.off ? 'Not served' : 'One price'}
        defaultValue={g && !g.off && g.price != null ? String(g.price) : ''}
        className="h-8 w-28 text-right"
        onBlur={(ev) => {
          const v = ev.currentTarget.value.trim()
          const cur = g && !g.off && g.price != null ? String(g.price) : ''
          if (v === cur) return
          apply(setGroup(reply, from, to, isOff(v) ? { price: null, off: true } : v ? { price: num(v), off: false } : null))
        }}
        onKeyDown={(ev) => ev.key === 'Enter' && ev.currentTarget.blur()}
      />
      <Button size="sm" variant={g?.off ? 'secondary' : 'ghost'} aria-pressed={!!g?.off} onClick={() => apply(setGroup(reply, from, to, g?.off ? null : { price: null, off: true }))} title={`We don't serve ${label}`}>
        <Ban /> {g?.off ? 'Not served' : 'None'}
      </Button>
    </span>
  )
}

function SelectionBar({ rows, reply, apply, clear }: { rows: RateRow[]; reply: RateReply; apply: (r: RateReply) => void; clear: () => void }) {
  const [price, setPrice] = React.useState('')
  const [delta, setDelta] = React.useState('')
  const deltaApply = () => {
    const v = delta.trim()
    const pct = v.endsWith('%')
    const n = Number(v.replace('%', ''))
    if (!Number.isFinite(n) || !n) return
    apply(adjust(reply, rows, pct ? { pct: n } : { aed: n }))
    setDelta('')
  }
  return (
    <div className="bg-primary/5 flex flex-wrap items-center gap-2 rounded-md border px-2 py-1.5 text-sm" role="region" aria-label="Selected rows">
      <b>{rows.length} selected</b>
      <form className="flex items-center gap-1" onSubmit={(e) => (e.preventDefault(), num(price) && (apply(setPrices(reply, rows, num(price)!)), setPrice('')))}>
        <Input aria-label="Price for selected" inputMode="decimal" placeholder="Price" value={price} onChange={(e) => setPrice(e.target.value)} className="h-8 w-20" />
        <Button size="sm" type="submit" disabled={!num(price)}>Set</Button>
      </form>
      <form className="flex items-center gap-1" onSubmit={(e) => (e.preventDefault(), deltaApply())}>
        <Input aria-label="Change selected by" placeholder="+20 or -10%" value={delta} onChange={(e) => setDelta(e.target.value)} className="h-8 w-24" />
        <Button size="sm" type="submit" variant="outline" disabled={!delta.trim()}>Change</Button>
      </form>
      <Button size="sm" variant="outline" onClick={() => apply(markOff(reply, rows))}>
        <Ban /> Not served
      </Button>
      <Button size="sm" variant="ghost" onClick={() => apply(clearRows(reply, rows))}>Clear answers</Button>
      <Button size="icon-sm" variant="ghost" aria-label="Deselect" onClick={clear}>
        <X />
      </Button>
    </div>
  )
}

const DEFAULT_BANDS: Band[] = [
  { upTo: 10, price: 80 },
  { upTo: 25, price: 110 },
  { upTo: 50, price: 160 },
  { upTo: 100, price: 260 },
]

function QuickFill({ req, reply, pickup, rows, apply }: { req: RateRequest; reply: RateReply; pickup: string; rows: RateRow[]; apply: (r: RateReply) => void }) {
  const [pct, setPct] = React.useState('0')
  const [bands, setBands] = React.useState<Band[]>(DEFAULT_BANDS)
  const [perKm, setPerKm] = React.useState('2.5')
  const [src, setSrc] = React.useState(req.pickups.find((p) => p !== pickup) ?? '')
  const [plus, setPlus] = React.useState('0')
  const ix = indexReply(reply)
  const empty = rows.filter((r) => !effective(ix, r).answered)
  const suggestable = empty.filter((r) => r.suggest != null).length
  return (
    <details className="bg-card rounded-lg border">
      <summary className="cursor-pointer px-3 py-2 font-semibold">Quick fill ({empty.length} empty from {NODE[pickup]?.name})</summary>
      <div className="grid gap-4 border-t p-3 text-sm @3xl:grid-cols-3">
        {req.showSuggest && (
          <section className="grid content-start gap-2" aria-label="Use suggestions">
            <h3 className="flex items-center gap-1.5 font-medium"><Wand2 className="size-4" /> Use the suggested prices</h3>
            <p className="text-muted-foreground text-[12px]">Worked out from your other prices. Adjust all of them by a percentage first if you like.</p>
            <div className="flex items-center gap-2">
              <Input aria-label="Adjust suggestions by percent" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} className="h-8 w-16 text-right" />%
              <Button size="sm" disabled={!suggestable} onClick={() => apply(acceptSuggestions(reply, rows, Number(pct) || 0))}>
                Fill {suggestable} empty rows
              </Button>
            </div>
          </section>
        )}
        <section className="grid content-start gap-2" aria-label="Distance bands">
          <h3 className="flex items-center gap-1.5 font-medium"><Ruler className="size-4" /> Price by distance</h3>
          <div className="grid grid-cols-[auto_auto] items-center gap-x-2 gap-y-1">
            {bands.map((b, i) => (
              <React.Fragment key={i}>
                <label className="text-muted-foreground flex items-center gap-1 text-[12px]">
                  up to
                  <Input aria-label={`Band ${i + 1} km`} inputMode="numeric" value={b.upTo || ''} onChange={(e) => setBands(bands.map((x, j) => (j === i ? { ...x, upTo: Number(e.target.value) || 0 } : x)))} className="h-7 w-14 text-right" /> km
                </label>
                <Input aria-label={`Band ${i + 1} price`} inputMode="decimal" value={b.price || ''} onChange={(e) => setBands(bands.map((x, j) => (j === i ? { ...x, price: Number(e.target.value) || 0 } : x)))} className="h-7 w-20 text-right" />
              </React.Fragment>
            ))}
            <span className="text-muted-foreground text-[12px]">then per extra km</span>
            <Input aria-label="Per extra km" inputMode="decimal" value={perKm} onChange={(e) => setPerKm(e.target.value)} className="h-7 w-20 text-right" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!empty.length} onClick={() => apply(applyBands(reply, rows, bands, Number(perKm) || null, true))}>Fill {empty.length} empty</Button>
            <Button size="sm" variant="outline" onClick={() => apply(applyBands(reply, rows, bands, Number(perKm) || null, false))}>Replace all {rows.length}</Button>
          </div>
        </section>
        {req.pickups.length > 1 && (
          <section className="grid content-start gap-2" aria-label="Copy pickup">
            <h3 className="flex items-center gap-1.5 font-medium"><Copy className="size-4" /> Same as another pickup</h3>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Copy from pickup" value={src} onChange={(e) => setSrc(e.target.value)} className="border-input bg-background h-8 rounded-md border px-2">
                {req.pickups.filter((p) => p !== pickup).map((p) => (
                  <option key={p} value={p}>{NODE[p]?.name ?? p}</option>
                ))}
              </select>
              plus
              <Input aria-label="Plus AED" inputMode="decimal" value={plus} onChange={(e) => setPlus(e.target.value)} className="h-8 w-16 text-right" /> AED
            </div>
            <Button size="sm" disabled={!src} onClick={() => apply(copyPickup(req, reply, src, pickup, Number(plus) || 0))}>Fill empty rows</Button>
          </section>
        )}
        <p className="text-muted-foreground text-[12px] @3xl:col-span-3">
          Tip: copy a column of prices from Excel or WhatsApp and paste it into the first price box; it fills downwards. Type “x” for not served.
        </p>
      </div>
    </details>
  )
}
