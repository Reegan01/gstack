import * as React from 'react'
import { ArrowRight, Check, Copy, Download, FileText, Mail, MessageCircle, Plus, Printer, ShieldCheck, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Field, NumInput, SimpleSelect } from '@/components/field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { CLASSES, CLASS_NAME, PLACES, SERVICE, SERVICES, emirateOf } from '@/domain/catalog'
import { pinLoc } from '@/domain/geo'
import { pairLabelOf } from '@/domain/gazetteer'
import { agree, allAgreed, consentOf, draftRound, duplicateOf, other, pendingFor, removeRow, restoreRow, rowState, setPrice, shortHash, type NewRoute } from '@/domain/negotiation'
import type { ClassId, Depot, DealPacket, DealRow, Loc, Party, ServiceId } from '@/domain/types'
import { aed, copyText, fmt, saveFile } from '@/lib/format'
import { cn } from '@/lib/utils'
import { PlaceSearch } from '@/maps/PlaceSearch'
import { RouteMap } from '@/maps/RouteMap'
import { agreementHtml, scheduleXlsx } from './agreement'
import type { RowCosting } from './costing'
import { packetFile } from './deal-io'

export const partyName = (d: DealPacket, p: Party) => (p === 'company' ? d.company.name : d.client.name)
const who = (d: DealPacket, me: Party, p: Party) => (p === me ? 'You' : partyName(d, p))
const pair = (r: DealRow) => {
  const a = emirateOf(r.from)
  const b = emirateOf(r.to)
  return a === b ? `Within ${a}` : `${a} → ${b}`
}

/* ---------- What to do now ---------- */

export function nextStep(d: DealPacket, me: Party): { title: string; body: string; tone: 'act' | 'wait' | 'done' | 'off' } {
  const them = partyName(d, other(me))
  if (d.status === 'cancelled') return { title: 'Negotiation cancelled', body: 'This price list is closed. Nothing more can be changed.', tone: 'off' }
  if (d.status === 'agreed') return { title: 'Agreed by both sides', body: 'Download the agreement, print two copies, sign and stamp them.', tone: 'done' }
  if (d.turn !== me) {
    const mine = consentOf(d, me)
    return { title: `Waiting for ${them}`, body: mine ? `You approved the list. ${them} still has to approve it.` : `Your answers were sent. ${them} will review each route and reply.`, tone: 'wait' }
  }
  if (allAgreed(d)) {
    return consentOf(d, other(me))
      ? { title: 'Give your final approval', body: `${them} approved every price. Approve to close the agreement.`, tone: 'act' }
      : { title: 'Every route is agreed', body: `Approve the final list, then send it to ${them} for their approval.`, tone: 'act' }
  }
  const n = pendingFor(d, me).length
  if (me === 'company' && d.round === 0)
    return { title: `Ready to send to ${them}`, body: d.rows.length ? `Check the ${d.rows.length} proposed prices, then send the link. ${them} can accept, counter or withdraw each route${d.allowNew ? ' and add their own' : ''}.` : `Send the link; ${them} builds the list on the map and sends it back.`, tone: 'act' }
  if (me === 'client' && d.allowNew && !d.rounds.some((r) => r.by === 'client'))
    return { title: 'Build your price list', body: `Add each route you need, with your price per job if you have one${n ? `, and answer the ${n} route${n > 1 ? 's' : ''} ${them} proposed` : ''}. Then send the list.`, tone: 'act' }
  if (n) return { title: `${n} route${n > 1 ? 's need' : ' needs'} your answer`, body: `For each one, accept the price from ${them}, propose your own, or withdraw the route. Then send your answers.`, tone: 'act' }
  return { title: 'Ready to send', body: `Every route is answered. Send your answers to ${them}.`, tone: 'act' }
}

export function StepBanner({ d, me }: { d: DealPacket; me: Party }) {
  const s = nextStep(d, me)
  return (
    <div role="status" className={cn('rounded-lg border px-4 py-3', s.tone === 'act' && 'border-primary bg-primary/5', s.tone === 'done' && 'border-good bg-good/5', s.tone === 'off' && 'bg-muted')}>
      <p className="font-semibold">{s.title}</p>
      <p className="text-muted-foreground text-sm">{s.body}</p>
    </div>
  )
}

/* ---------- Route status ---------- */

export function RowStatus({ d, r, me }: { d: DealPacket; r: DealRow; me: Party }) {
  const s = rowState(r)
  if (s === 'removed') return <Badge variant="secondary">Withdrawn by {who(d, me, r.removed!.by)}</Badge>
  if (s === 'agreed') return <Badge className="bg-good/15 text-good">Agreed</Badge>
  if (s === me) return <Badge variant="destructive">Your answer</Badge>
  if (d.turn === me && r.addedBy === me && !r[other(me)]) return <Badge variant="outline">Added</Badge>
  if (d.turn === me && r[me]?.round === draftRound(d)) return <Badge variant="outline">Answered</Badge>
  return <Badge variant="outline">Waiting for {who(d, me, s)}</Badge>
}

function PriceCell({ d, r, p }: { d: DealPacket; r: DealRow; p: Party }) {
  const pos = r[p]
  if (!pos) return <span className="text-muted-foreground">—</span>
  const fresh = pos.round === d.round || pos.round === draftRound(d)
  return (
    <div className="grid">
      <span className={cn('tabular-nums', fresh && 'font-semibold')}>{pos.price == null ? 'Quote please' : aed(pos.price)}</span>
      {pos.note && <span className="text-muted-foreground max-w-48 text-[11px] leading-tight">{pos.note}</span>}
    </div>
  )
}

function RemoveButton({ onRemove }: { onRemove: (reason: string) => void }) {
  const [open, setOpen] = React.useState(false)
  const [reason, setReason] = React.useState('')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Withdraw route">
          <Trash2 />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="grid w-64 gap-2">
        <Label htmlFor="rm-reason" className="text-sm">
          Withdraw this route?
        </Label>
        <Input id="rm-reason" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <p className="text-muted-foreground text-[12px]">A withdrawn route leaves the agreement for good.</p>
        <Button variant="destructive" size="sm" onClick={() => (onRemove(reason.trim()), setOpen(false), setReason(''))}>
          Withdraw
        </Button>
      </PopoverContent>
    </Popover>
  )
}

/** One line of answers: accept their price, type a counter price (with a note), or withdraw. */
function Answer({ d, r, me, act, suggest }: { d: DealPacket; r: DealRow; me: Party; act: Act; suggest?: number }) {
  const theirs = r[other(me)]?.price
  const mine = r[me]
  const s = rowState(r)
  if (s === 'removed')
    return r.removed!.by === me && r.removed!.round === draftRound(d) ? (
      <Button variant="ghost" size="sm" onClick={() => act((x) => restoreRow(x, r.id, me))}>
        <Undo2 /> Restore
      </Button>
    ) : null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {theirs != null && mine?.price !== theirs && (
        <Button size="sm" variant={s === me ? 'default' : 'outline'} onClick={() => act((x) => agree(x, r.id, me))}>
          <Check /> Accept {fmt(theirs)}
        </Button>
      )}
      <NumInput
        aria-label={`Your price for ${r.ref}`}
        className="h-7 w-24"
        min={0}
        allowEmpty
        placeholder={suggest ? String(suggest) : theirs != null ? 'Counter' : 'Price'}
        value={mine?.price ?? ''}
        onCommit={(v) => typeof v === 'number' && v > 0 && act((x) => setPrice(x, r.id, me, v))}
      />
      {suggest != null && suggest !== mine?.price && (
        <Button size="sm" variant="ghost" title="Use the suggested price" onClick={() => act((x) => setPrice(x, r.id, me, suggest))}>
          {fmt(suggest)}
        </Button>
      )}
      <NotePopover value={mine?.note ?? ''} disabled={!mine} onSave={(note) => act((x) => setPrice(x, r.id, me, x.rows.find((y) => y.id === r.id)![me]?.price ?? null, note))} />
      <RemoveButton onRemove={(reason) => act((x) => removeRow(x, r.id, me, reason))} />
    </div>
  )
}

function NotePopover({ value, onSave, disabled }: { value: string; onSave: (v: string) => void; disabled?: boolean }) {
  const [open, setOpen] = React.useState(false)
  const [v, setV] = React.useState(value)
  return (
    <Popover open={open} onOpenChange={(o) => (setOpen(o), o && setV(value))}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" disabled={disabled} title={disabled ? 'Set a price first' : 'Add a note to your price'} className={cn(value && 'text-primary')}>
          Note
        </Button>
      </PopoverTrigger>
      <PopoverContent className="grid w-72 gap-2">
        <Textarea rows={3} value={v} onChange={(e) => setV(e.target.value)} placeholder="e.g. includes night call-outs" aria-label="Note" />
        <Button size="sm" onClick={() => (onSave(v.trim()), setOpen(false))}>
          Save note
        </Button>
      </PopoverContent>
    </Popover>
  )
}

export type Act = (fn: (x: DealPacket) => void) => void

/** The routes with both sides' prices. The company view adds cost, margin and the suggested price. */
export function DealTable({
  d,
  me,
  act,
  costing,
  selected,
  onSelect,
  showRemoved = true,
}: {
  d: DealPacket
  me: Party
  act: Act
  costing?: (r: DealRow) => RowCosting | null
  selected?: string | null
  onSelect?: (id: string) => void
  showRemoved?: boolean
}) {
  const editable = d.status === 'open' && d.turn === me
  const rows = d.rows.filter((r) => showRemoved || !r.removed)
  if (!rows.length) return <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">No routes yet.</p>
  return (
    <>
    <ul className="grid gap-2 @3xl:hidden" aria-label="Routes">
      {rows.map((r) => {
        const c = costing?.(r) ?? null
        return (
          <li key={r.id} className={cn('bg-card grid gap-2 rounded-lg border p-3 text-[13px]', r.removed && 'text-muted-foreground', selected === r.id && 'border-primary')}
            onClick={(e) => onSelect && !(e.target as HTMLElement).closest('button,input,[role=dialog]') && onSelect(r.id)}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className={cn('font-medium', r.removed && 'line-through')}>
                  {r.ref} · {r.from.name} → {r.to.name}
                </div>
                <div className="text-muted-foreground text-[12px]">
                  {pair(r)} · {CLASS_NAME[r.cls]} · {SERVICE[r.svc].name}
                  {r.jobs ? ` · ${r.jobs} jobs/month` : ''}
                </div>
                {r.notes && <div className="text-muted-foreground text-[12px] italic">“{r.notes}”</div>}
                {r.removed?.reason && <div className="text-[12px]">Withdrawn: {r.removed.reason}</div>}
              </div>
              <RowStatus d={d} r={r} me={me} />
            </div>
            <dl className="grid grid-cols-2 gap-2">
              <div>
                <dt className="text-muted-foreground text-[11px]">{me === 'client' ? 'Your price' : 'Client price'}</dt>
                <dd><PriceCell d={d} r={r} p="client" /></dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-[11px]">{me === 'company' ? 'Your price' : `${d.company.name}`}</dt>
                <dd><PriceCell d={d} r={r} p="company" /></dd>
              </div>
              {c && (
                <div className="col-span-2 text-[12px]">
                  Cost {aed(c.p.cost)} · {fmt(c.p.km)} km{c.atClient != null ? ` · margin at client price ${fmt(c.atClient, 1)}%` : ''}
                </div>
              )}
            </dl>
            {editable && <Answer d={d} r={r} me={me} act={act} suggest={c?.suggest} />}
          </li>
        )
      })}
    </ul>
    <div className="hidden overflow-x-auto rounded-lg border @3xl:block">
      <table className="w-full text-[13px]">
        <thead className="bg-muted/50 text-muted-foreground text-left text-[12px]">
          <tr>
            <th className="px-3 py-2 font-medium">Ref</th>
            <th className="px-3 py-2 font-medium">Route</th>
            <th className="px-3 py-2 font-medium">{me === 'client' ? 'Your price' : 'Client price'}</th>
            <th className="px-3 py-2 font-medium">{me === 'company' ? 'Your price' : `${d.company.name} price`}</th>
            {costing && (
              <>
                <th className="px-3 py-2 text-right font-medium">Cost</th>
                <th className="px-3 py-2 text-right font-medium">Margin at client price</th>
              </>
            )}
            <th className="px-3 py-2 font-medium">Status</th>
            {editable && <th className="px-3 py-2 font-medium">Your answer</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const c = costing?.(r) ?? null
            return (
              <tr
                key={r.id}
                className={cn('border-t align-top', r.removed && 'text-muted-foreground', selected === r.id && 'bg-muted/60', onSelect && 'cursor-pointer')}
                onClick={(e) => onSelect && !(e.target as HTMLElement).closest('button,input,[role=dialog]') && onSelect(r.id)}
              >
                <td className="px-3 py-2 font-medium">{r.ref}</td>
                <td className="min-w-56 px-3 py-2">
                  <div className={cn(r.removed && 'line-through')}>
                    {r.from.name} <ArrowRight className="inline size-3" /> {r.to.name}
                  </div>
                  <div className="text-muted-foreground text-[12px]">
                    {pair(r)} · {CLASS_NAME[r.cls]} · {SERVICE[r.svc].name}
                    {r.jobs ? ` · ${r.jobs} jobs/month` : ''}
                    {c ? ` · ${fmt(c.p.km)} km` : ''}
                  </div>
                  {r.notes && <div className="text-muted-foreground text-[12px] italic">“{r.notes}”</div>}
                  {r.removed?.reason && <div className="text-[12px]">Withdrawn: {r.removed.reason}</div>}
                </td>
                <td className="px-3 py-2">
                  <PriceCell d={d} r={r} p="client" />
                </td>
                <td className="px-3 py-2">
                  <PriceCell d={d} r={r} p="company" />
                </td>
                {costing && (
                  <>
                    <td className="px-3 py-2 text-right tabular-nums">{c ? aed(c.p.cost) : '—'}</td>
                    <td className={cn('px-3 py-2 text-right tabular-nums', c?.atClient != null && (c.atClient < 0 ? 'text-destructive' : 'text-good'))}>
                      {c?.atClient != null ? `${fmt(c.atClient, 1)}%` : '—'}
                    </td>
                  </>
                )}
                <td className="px-3 py-2">
                  <RowStatus d={d} r={r} me={me} />
                </td>
                {editable && (
                  <td className="px-3 py-2">
                    <Answer d={d} r={r} me={me} act={act} suggest={c?.suggest} />
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
    </>
  )
}

/* ---------- Adding routes ---------- */

export interface RouteDraft {
  from: Loc | null
  to: Loc | null
  cls: ClassId
  svc: ServiceId
  jobs: number
  price: number | ''
  notes: string
}
export const emptyRoute = (from: Loc | null = null): RouteDraft => ({ from, to: null, cls: 'car', svc: 'flat', jobs: 5, price: '', notes: '' })

export function RouteAdder({
  d,
  me,
  draft,
  setDraft,
  pick,
  setPick,
  extras,
  depots,
  onAdd,
}: {
  d: DealPacket
  me: Party
  draft: RouteDraft
  setDraft: React.Dispatch<React.SetStateAction<RouteDraft>>
  pick: 'from' | 'to' | null
  setPick: (p: 'from' | 'to' | null) => void
  extras: { label: string; loc: Loc }[]
  depots: Depot[]
  onAdd: (r: NewRoute) => void
}) {
  const set = (patch: Partial<RouteDraft>) => setDraft((x) => ({ ...x, ...patch }))
  const dup = draft.from && draft.to ? duplicateOf(d, { from: draft.from, to: draft.to, cls: draft.cls, svc: draft.svc }) : null
  const ready = draft.from && draft.to && !dup && (me === 'client' || (typeof draft.price === 'number' && draft.price > 0))
  return (
    <section aria-labelledby="ra-title" className="bg-card grid gap-3 rounded-lg border p-4">
      <h2 id="ra-title" className="text-base font-semibold">
        Add a route
      </h2>
      <Field label="Pickup" htmlFor="ra-from">
        <PlaceSearch id="ra-from" badge="A" value={draft.from} depots={depots} extras={extras} placeholder="Search a place or click the map"
          onChange={(l) => set({ from: l })} picking={pick === 'from'} onPickOnMap={() => setPick(pick === 'from' ? null : 'from')} />
      </Field>
      <Field label="Drop-off" htmlFor="ra-to">
        <PlaceSearch id="ra-to" badge="B" value={draft.to} depots={depots} extras={extras} placeholder="Search a place or click the map"
          onChange={(l) => set({ to: l })} picking={pick === 'to'} onPickOnMap={() => setPick(pick === 'to' ? null : 'to')} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Vehicle" htmlFor="ra-cls">
          <SimpleSelect<ClassId> id="ra-cls" value={draft.cls} onChange={(v) => set({ cls: v })} options={CLASSES.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Service" htmlFor="ra-svc">
          <SimpleSelect<ServiceId> id="ra-svc" value={draft.svc} onChange={(v) => set({ svc: v })} options={SERVICES.filter((s) => s.tow).map((s) => ({ value: s.id, label: s.name }))} />
        </Field>
        <Field label="Jobs per month" htmlFor="ra-jobs" hint="Your estimate">
          <NumInput id="ra-jobs" value={draft.jobs} min={0} onCommit={(v) => set({ jobs: Math.max(0, Math.round(Number(v) || 0)) })} />
        </Field>
        <Field label={me === 'client' ? 'Your price per job' : 'Price per job'} htmlFor="ra-price" hint={me === 'client' ? 'AED excl. VAT. Leave blank to ask for a quote' : 'AED excl. VAT'}>
          <NumInput id="ra-price" value={draft.price} allowEmpty min={0} placeholder={me === 'client' ? 'Quote please' : ''} onCommit={(v) => set({ price: v })} />
        </Field>
      </div>
      <Field label="Notes" htmlFor="ra-notes">
        <Input id="ra-notes" value={draft.notes} placeholder="e.g. basement parking, night pickups" onChange={(e) => set({ notes: e.target.value })} />
      </Field>
      {dup && (
        <p role="alert" className="bg-muted rounded-md p-2.5 text-[13px]">
          <b>{dup.ref}</b> already covers {pairLabelOf(draft.from!, draft.to!)} for this vehicle and service. One price applies both ways; change the vehicle or service, or answer {dup.ref} instead.
        </p>
      )}
      <Button
        disabled={!ready}
        onClick={() => {
          onAdd({ from: draft.from!, to: draft.to!, cls: draft.cls, svc: draft.svc, jobs: draft.jobs, price: draft.price === '' ? null : draft.price, notes: draft.notes.trim() })
          setDraft((x) => ({ ...emptyRoute(x.from), cls: x.cls, svc: x.svc }))
          setPick('to')
        }}
      >
        <Plus /> Add route
      </Button>
    </section>
  )
}

/** Map of the route being added (click to set pickup and drop-off) or of the selected route, with the rest faint. */
export function DealMap({
  d,
  draft,
  selected,
  pick,
  onPick,
  onSelect,
  home,
}: {
  d: DealPacket
  draft: RouteDraft | null
  selected: string | null
  pick: 'from' | 'to' | null
  onPick: (which: 'from' | 'to', l: Loc) => void
  onSelect: (id: string) => void
  home: Loc | null
}) {
  const row = d.rows.find((r) => r.id === selected) ?? (draft?.from || draft?.to ? undefined : d.rows.find((r) => !r.removed))
  const a = draft?.from && draft?.to ? draft : row
  const center = draft?.from ?? draft?.to ?? home ?? PLACES.find((x) => x.id === 'downtown') ?? PLACES[0]
  const from = a?.from ?? center
  const to = a?.to ?? center
  const others = d.rows.filter((r) => !r.removed && r.id !== row?.id).map((r) => ({ id: r.id, from: r.from, to: r.to }))
  return (
    <section aria-label="Route map" className="bg-card overflow-hidden rounded-lg border">
      <p className="text-muted-foreground min-h-9 px-4 py-2 text-sm">
        {pick ? (
          <>Click the map to set the {pick === 'from' ? 'pickup' : 'drop-off'}.</>
        ) : a ? (
          <>
            <b className="text-foreground">{row && a === row ? row.ref : 'New route'}</b> · {from.name} → {to.name}
          </>
        ) : (
          'Search a place, or press the target button beside a field and click the map.'
        )}
      </p>
      <div className="h-[clamp(260px,38cqw,420px)]">
        <RouteMap
          from={from}
          to={to}
          depot={{ id: 'x', name: '', lat: from.lat, lng: from.lng }}
          tow={!!a}
          own={false}
          route={null}
          pick={pick}
          onPick={(pt, name) => pick && onPick(pick, pinLoc(pt, name))}
          zones={false}
          traffic={false}
          onToggle={() => {}}
          freeKm={0}
          others={others}
          onOther={onSelect}
        />
      </div>
    </section>
  )
}

/* ---------- Hand-over ---------- */

export function HandOverDialog({ open, onOpenChange, link, packet, to, subject }: { open: boolean; onOpenChange: (o: boolean) => void; link: string; packet: DealPacket | null; to: string; subject: string }) {
  const body = `${subject}\n\nOpen this link to review the price list:\n${link}`
  const long = link.length > 1800
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send to {to}</DialogTitle>
          <DialogDescription>
            {link.includes('#deal-id=')
              ? 'Saved. The link opens the latest version.'
              : 'The link holds the whole price list. Send it by any channel; nothing is stored on a server.'}
          </DialogDescription>
        </DialogHeader>
        <Textarea readOnly rows={4} value={link} aria-label="Link" className="font-mono text-[11px]" onFocus={(e) => e.currentTarget.select()} />
        {long && <p className="text-muted-foreground text-[12px]">This link is long ({fmt(link.length)} characters). Some email apps cut long links; copy it or send the file instead.</p>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={async () => ((await copyText(link)) ? toast.success('Link copied') : toast.error('Copy failed; select the text and copy it'))}>
            <Copy /> Copy link
          </Button>
          <Button variant="outline" asChild>
            <a href={`https://wa.me/?text=${encodeURIComponent(body)}`} target="_blank" rel="noopener noreferrer">
              <MessageCircle /> WhatsApp
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>
              <Mail /> Email
            </a>
          </Button>
          {packet && (
            <Button variant="outline" onClick={() => void saveFile(packetFile(packet).filename, packetFile(packet).data)}>
              <Download /> File
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/* ---------- Approval ---------- */

export function ApproveDialog({
  open,
  onOpenChange,
  d,
  me,
  defaults,
  onApprove,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  d: DealPacket
  me: Party
  defaults?: { name?: string; role?: string; contact?: string }
  onApprove: (who: { name: string; role: string; contact: string }) => Promise<void>
}) {
  const [f, setF] = React.useState({ name: defaults?.name ?? '', role: defaults?.role ?? '', contact: defaults?.contact ?? '' })
  const [ok, setOk] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const n = d.rows.filter((r) => !r.removed).length
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Approve the final price list</DialogTitle>
          <DialogDescription>
            You approve {n} route{n === 1 ? '' : 's'} at the agreed prices for {partyName(d, me)}, valid {d.from} to {d.to}.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Your full name" htmlFor="ap-name">
            <Input id="ap-name" value={f.name} autoComplete="name" onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Position" htmlFor="ap-role">
            <Input id="ap-role" value={f.role} autoComplete="organization-title" placeholder="e.g. Fleet manager" onChange={(e) => setF({ ...f, role: e.target.value })} />
          </Field>
          <Field label="Email or phone" htmlFor="ap-contact">
            <Input id="ap-contact" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} />
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={ok} onCheckedChange={(v) => setOk(v === true)} className="mt-0.5" />
            <span>I am authorised to approve these prices for {partyName(d, me)}. A signed and stamped copy will follow.</span>
          </label>
        </div>
        <DialogFooter>
          <Button
            disabled={!ok || !f.name.trim() || !f.role.trim() || busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onApprove(f)
                onOpenChange(false)
              } finally {
                setBusy(false)
              }
            }}
          >
            <ShieldCheck /> Approve
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ---------- Record ---------- */

export function Timeline({ d, me }: { d: DealPacket; me: Party }) {
  if (!d.rounds.length && !d.consents.length) return null
  return (
    <section aria-labelledby="tl-title" className="grid gap-2">
      <h2 id="tl-title" className="text-sm font-semibold">
        History
      </h2>
      <ol className="text-muted-foreground grid gap-1 text-[13px]">
        {d.rounds.map((r) => (
          <li key={r.n}>
            <span className="text-foreground">Round {r.n}</span> · {who(d, me, r.by)} · {new Date(r.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
            {[r.added && `${r.added} added`, r.agreed && `${r.agreed} agreed`, r.countered && `${r.countered} countered`, r.removed && `${r.removed} withdrawn`].filter(Boolean).join(', ') || (r.n === 1 ? 'invitation sent' : 'approval sent')}
          </li>
        ))}
        {d.consents.map((c) => (
          <li key={c.party} className="text-foreground">
            <ShieldCheck className="text-good inline size-3.5" /> Approved by {c.name} ({c.role}, {partyName(d, c.party)}) · fingerprint {shortHash(c.hash)}
          </li>
        ))}
      </ol>
    </section>
  )
}

export function AgreementActions({ d, size = 'default' }: { d: DealPacket; size?: 'default' | 'sm' }) {
  const name = d.title.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'agreement'
  const print = async () => {
    const html = await agreementHtml(d)
    const f = document.createElement('iframe')
    Object.assign(f.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
    f.srcdoc = html
    document.body.append(f)
    f.onload = () => {
      try {
        f.contentWindow?.print()
      } catch {
        toast.error('Printing is blocked here; download the agreement and print it')
      }
      setTimeout(() => f.remove(), 60_000)
    }
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Button size={size} onClick={() => void print()}>
        <Printer /> Print agreement
      </Button>
      <Button size={size} variant="outline" onClick={async () => void saveFile(`${name}-agreement.html`, new Blob([await agreementHtml(d)], { type: 'text/html' }))}>
        <FileText /> Agreement (HTML)
      </Button>
      <Button size={size} variant="outline" onClick={async () => void saveFile(`${name}-schedule.xlsx`, await scheduleXlsx(d))}>
        <Download /> Schedule (Excel)
      </Button>
    </div>
  )
}

/** Totals strip: routes by state and the monthly value at agreed prices. */
export function DealCounts({ d, me }: { d: DealPacket; me: Party }) {
  const act = d.rows.filter((r) => !r.removed)
  const agreed = act.filter((r) => rowState(r) === 'agreed')
  const value = agreed.reduce((s, r) => s + r.company!.price! * (r.jobs || 0), 0)
  const items: [string, string][] = [
    ['Routes', fmt(act.length)],
    ['Agreed', fmt(agreed.length)],
    ['Waiting for you', fmt(d.turn === me && d.status === 'open' ? pendingFor(d, me).length : 0)],
    ['Agreed value / month', aed(value)],
  ]
  return (
    <dl className="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
      {items.map(([k, v]) => (
        <div key={k} className="bg-card rounded-lg border px-3 py-2">
          <dt className="text-muted-foreground text-[12px]">{k}</dt>
          <dd className="font-semibold tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
