import * as React from 'react'
import { Ban, Eye, FileCheck2, Inbox, Link2, Plus, RefreshCw, Send, ShieldCheck, Trash2, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Field, NumInput, SimpleSelect } from '@/components/field'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { TERMS } from '@/domain/catalog'
import { activeRows, addRow, agreedPrice, allAgreed, approve, consentOf, pendingFor, setPrice, submit, toPacket } from '@/domain/negotiation'
import { rowPrice } from '@/domain/planner'
import type { Deal, DealPacket, DealRow, RouteRow, RouteSheet, StudioData } from '@/domain/types'
import { aed, fmt } from '@/lib/format'
import { dealId } from '@/lib/packet'
import { cn } from '@/lib/utils'
import { today, uid, useData, useStudio, useUpdate } from '@/store/studio'
import { ClientPortal } from './ClientPortal'
import { costingSheet, rowCosting } from './costing'
import { handOver, packetFromText, receive, useDealsConfig } from './deal-io'
import { AgreementActions, ApproveDialog, DealCounts, DealMap, DealTable, HandOverDialog, RouteAdder, StepBanner, Timeline, emptyRoute, type Act, type RouteDraft } from './parts'

const STATUS: Record<Deal['status'], string> = { open: 'Open', agreed: 'Agreed', cancelled: 'Cancelled' }
const addYear = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(y + 1, m - 1, d - 1)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}

/** Mutations always start from the latest stored copy, so quick successive edits never undo each other. */
function useDealOps(id: string | null) {
  const update = useUpdate()
  const latest = () => structuredClone(useStudio.getState().data.deals.find((x) => x.id === id)!)
  const save = (x: Deal) => {
    x.updated = new Date().toISOString()
    update((d) => {
      const i = d.deals.findIndex((y) => y.id === x.id)
      if (i >= 0) d.deals[i] = x
    })
  }
  const act: Act = (fn) => {
    const x = latest()
    try {
      fn(x)
      save(x)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const run = async <T,>(fn: (x: Deal) => Promise<T>): Promise<T | undefined> => {
    const x = latest()
    try {
      const r = await fn(x)
      save(x)
      return r
    } catch (e) {
      toast.error((e as Error).message)
      return undefined
    }
  }
  return { act, run, save, latest }
}

/** Client-facing negotiations: invite, review each answer with costing, counter, approve, and close into an accepted price list. */
/**
 * With the pricing API the client's answers land on the server, not in a link someone pastes:
 * look for them every 30 s and when the tab comes back into view, for every list waiting on the client.
 */
/** Negotiations whose reply is being imported right now, across every mounted view. */
const importing = new Set<string>()
function useReplyWatch() {
  const cfg = useDealsConfig()
  const update = useUpdate()
  React.useEffect(() => {
    const api = cfg.api
    if (!api) return
    let busy = false
    let stopped = false
    const check = async () => {
      if (busy || stopped || document.visibilityState === 'hidden') return
      busy = true
      try {
        for (const { id } of useStudio.getState().data.deals.filter((x) => x.status === 'open' && x.turn === 'client')) {
          const p = await api.load(id).catch(() => null)
          // Compare with the copy as it is now, not before the request: another check (a second mount,
          // Check for reply) may have taken this reply in the meantime.
          const local = useStudio.getState().data.deals.find((x) => x.id === id)
          if (stopped || !p || !local || local.status !== 'open' || local.turn !== 'client') continue
          if (importing.has(id) || (p.turn === local.turn && p.round === local.round && p.status === local.status)) continue
          importing.add(id)
          try {
            await applyReply(local, p, update)
          } finally {
            importing.delete(id)
          }
        }
      } finally {
        busy = false
      }
    }
    void check()
    const t = setInterval(() => void check(), 30_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      stopped = true
      clearInterval(t)
      document.removeEventListener('visibilitychange', check)
    }
  }, [cfg.api, update])
}

export function DealsView() {
  const d = useData()
  useReplyWatch()
  const [sel, setSel] = React.useState<string | null>(d.deals[0]?.id ?? null)
  const [creating, setCreating] = React.useState(false)
  const [importing, setImporting] = React.useState(false)
  const deal = d.deals.find((x) => x.id === sel) ?? d.deals[0] ?? null

  return (
    <div className="grid gap-4 @5xl:grid-cols-[280px_1fr]">
      <aside className="grid content-start gap-2">
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => setCreating(true)}>
            <Plus /> New negotiation
          </Button>
          <Button variant="outline" onClick={() => setImporting(true)} title="Import a client reply (link or file)">
            <Inbox /> Reply
          </Button>
        </div>
        {d.deals.length === 0 && (
          <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
            Start a negotiation, send the link to the client, and they build or answer the price list in their browser. No Excel needed.
          </p>
        )}
        <ul className="grid gap-1" aria-label="Negotiations">
          {d.deals.map((x) => {
            const waiting = x.status === 'open' && x.turn === 'company'
            return (
              <li key={x.id}>
                <button
                  onClick={() => setSel(x.id)}
                  className={cn('hover:bg-muted grid w-full gap-0.5 rounded-md border px-3 py-2 text-left', deal?.id === x.id && 'border-primary bg-muted')}
                >
                  <span className="truncate text-sm font-medium">{x.title}</span>
                  <span className="text-muted-foreground flex items-center gap-2 text-[12px]">
                    {x.client.name} · round {x.round}
                    <Badge variant={waiting ? 'destructive' : x.status === 'agreed' ? 'default' : 'outline'} className="ml-auto">
                      {x.status !== 'open' ? STATUS[x.status] : waiting ? 'Your move' : 'With client'}
                    </Badge>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </aside>
      {deal ? <DealDetail key={deal.id} deal={deal} /> : <div />}
      {creating && <NewDeal onClose={() => setCreating(false)} onCreated={(id) => (setSel(id), setCreating(false))} />}
      {importing && <ImportReply onClose={() => setImporting(false)} onDone={(id) => (setSel(id), setImporting(false))} />}
    </div>
  )
}

/* ---------- New negotiation ---------- */

function proposedRows(d: StudioData, sh: RouteSheet) {
  return sh.rows.filter((r) => r.from && r.to).map((r) => ({ r, p: rowPrice(d, sh, r) }))
}

function NewDeal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const d = useData()
  const update = useUpdate()
  const first = d.clients[0]
  const [f, setF] = React.useState({
    client: first?.id ?? '',
    otherName: '',
    title: `${first?.name ?? 'Client'} recovery rates ${new Date().getFullYear() + 1}`,
    from: today(),
    to: addYear(today()),
    sheet: '',
    allowNew: true,
    contact: '',
    message: 'Please add every route you need, with your expected price per job if you have one. We will answer each route.',
  })
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }))
  const client = d.clients.find((c) => c.id === f.client)
  const sheet = d.sheets.find((s) => s.id === f.sheet)
  const seeded = sheet ? proposedRows(d, sheet) : []
  const create = () => {
    const now = new Date().toISOString()
    const deal: Deal = {
      v: 1, id: dealId(), title: f.title.trim() || 'Price list', company: { name: d.settings.company, trn: d.settings.trn, contact: f.contact.trim(), website: d.settings.website },
      client: { name: client?.name ?? (f.otherName.trim() || 'Client'), trn: client?.trn ?? '', addr: client?.addr ?? null },
      from: f.from, to: f.to, terms: { vat: d.settings.vat, payDays: client?.terms ?? 0, tollsAtCost: true, message: f.message.trim() },
      allowNew: f.allowNew || !seeded.length, turn: 'company', round: 0, status: 'open', rows: [], rounds: [], consents: [],
      clientId: client?.id ?? null, sheetId: sheet?.id ?? null, internalNotes: '', created: now, updated: now,
    }
    for (const { r, p } of seeded) {
      if (!p) continue
      addRow(deal, 'company', { from: r.from!, to: r.to!, cls: r.cls, svc: r.svc, jobs: r.jobs, price: p.proposed, notes: r.notes }, uid('dr'))
    }
    update((x) => void x.deals.unshift(deal))
    onCreated(deal.id)
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New price-list negotiation</DialogTitle>
          <DialogDescription>You get a link for the client. They pick routes on the map, add their prices and send the list back.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Client" htmlFor="nd-client">
            <SimpleSelect id="nd-client" value={f.client || 'other'}
              onChange={(v) => set({ client: v === 'other' ? '' : v, title: `${d.clients.find((c) => c.id === v)?.name ?? (f.otherName || 'Client')} recovery rates ${new Date().getFullYear() + 1}` })}
              options={[...d.clients.map((c) => ({ value: c.id, label: c.name })), { value: 'other', label: 'Another company…' }]} />
          </Field>
          {!client && (
            <Field label="Company name" htmlFor="nd-other">
              <Input id="nd-other" value={f.otherName} onChange={(e) => set({ otherName: e.target.value })} />
            </Field>
          )}
          <Field label="Title" htmlFor="nd-title">
            <Input id="nd-title" value={f.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Valid from" htmlFor="nd-from">
              <Input id="nd-from" type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
            </Field>
            <Field label="Valid to" htmlFor="nd-to">
              <Input id="nd-to" type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
            </Field>
          </div>
          <Field label="Start with routes from" htmlFor="nd-sheet" hint={sheet ? `${seeded.length} routes at your proposed prices; they also set the costing rules.` : 'Empty: the client builds the list.'}>
            <SimpleSelect id="nd-sheet" value={f.sheet || 'none'} onChange={(v) => set({ sheet: v === 'none' ? '' : v })}
              options={[{ value: 'none', label: 'Nothing (client builds the list)' }, ...d.sheets.map((s) => ({ value: s.id, label: s.name }))]} />
          </Field>
          <label className="flex items-center justify-between gap-3 text-sm">
            Client may add routes
            <Switch checked={f.allowNew || !seeded.length} disabled={!seeded.length} onCheckedChange={(v) => set({ allowNew: v })} />
          </label>
          <Field label="Your contact (shown to the client)" htmlFor="nd-contact">
            <Input id="nd-contact" value={f.contact} placeholder="Name, phone or email" onChange={(e) => set({ contact: e.target.value })} />
          </Field>
          <Field label="Message to the client" htmlFor="nd-msg">
            <Textarea id="nd-msg" rows={3} value={f.message} onChange={(e) => set({ message: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button onClick={create} disabled={!client && !f.otherName.trim()}>
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ---------- Import a reply ---------- */

async function packetFromFile(file: File): Promise<DealPacket> {
  return packetFromText(await file.text(), {})
}

function ImportReply({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const cfg = useDealsConfig()
  const update = useUpdate()
  const [text, setText] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const take = async (get: () => Promise<DealPacket>) => {
    setBusy(true)
    try {
      const p = await get()
      const local = useStudio.getState().data.deals.find((x) => x.id === p.id)
      if (!local) throw new Error('This reply is not for one of your negotiations')
      const id = await applyReply(local, p, update)
      if (id) onDone(id)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import a client reply</DialogTitle>
          <DialogDescription>Paste the link the client sent you, or open the file they attached.</DialogDescription>
        </DialogHeader>
        <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="https://…#deal=z.…" aria-label="Reply link" className="font-mono text-[11px]" />
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={!text.trim() || busy} onClick={() => take(() => packetFromText(text, cfg))}>
            Import link
          </Button>
          <Button variant="outline" asChild>
            <label>
              Open file
              <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => e.target.files?.[0] && take(() => packetFromFile(e.target.files![0]))} />
            </label>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Folds a client packet into the stored deal and reports what happened. */
async function applyReply(local: Deal, p: DealPacket, update: ReturnType<typeof useUpdate>): Promise<string | null> {
  const res = await receive(local, p)
  if (res.kind === 'stale') {
    toast.info('That link is older than what you already have')
    return local.id
  }
  if (res.kind === 'same') {
    toast.info('Nothing new in that reply')
    return local.id
  }
  update((d) => {
    const i = d.deals.findIndex((y) => y.id === local.id)
    if (i >= 0) d.deals[i] = res.deal
  })
  lastIssues.set(local.id, res.issues)
  if (res.issues.length) toast.warning(`Reply imported. ${res.issues.length} change(s) to your side were ignored.`)
  else toast.success(`Reply from ${res.deal.client.name} imported (round ${res.deal.round})`)
  return local.id
}
const lastIssues = new Map<string, string[]>()

/* ---------- One negotiation ---------- */

function DealDetail({ deal }: { deal: Deal }) {
  const d = useData()
  const update = useUpdate()
  const cfg = useDealsConfig()
  const { act, run, save } = useDealOps(deal.id)
  const [share, setShare] = React.useState<{ link: string; packet: DealPacket; subject: string } | null>(null)
  const [approving, setApproving] = React.useState(false)
  const [previewing, setPreviewing] = React.useState(false)
  const [adding, setAdding] = React.useState(false)
  const [draft, setDraft] = React.useState<RouteDraft>(() => emptyRoute(deal.client.addr))
  const [pick, setPick] = React.useState<'from' | 'to' | null>(null)
  const [selected, setSelected] = React.useState<string | null>(null)
  const [minMargin, setMinMargin] = React.useState(d.settings.target)
  const issues = lastIssues.get(deal.id) ?? []

  const sheet = costingSheet(d, deal)
  const costs = React.useMemo(() => new Map(deal.rows.map((r) => [r.id, rowCosting(d, sheet, r)])), [d, sheet, deal.rows])
  const costing = (r: DealRow) => costs.get(r.id) ?? null
  const mine = deal.status === 'open' && deal.turn === 'company'
  const pending = pendingFor(deal, 'company')
  const totals = activeRows(deal).reduce(
    (t, r) => {
      const c = costs.get(r.id)
      const price = agreedPrice(r) ?? r.company?.price ?? 0
      if (!c || !price) return t
      return { rev: t.rev + price * (r.jobs || 0), cost: t.cost + c.p.cost * (r.jobs || 0) }
    },
    { rev: 0, cost: 0 },
  )

  const send = async (x: DealPacket, subject: string) => {
    const packet = toPacket(x)
    setShare({ link: await handOver(packet, 'company', cfg), packet, subject })
  }
  const submitAndSend = async () => {
    const x = await run(async (y) => (await submit(y, 'company'), y))
    if (x) await send(x, `${x.title}: price list from ${x.company.name}`)
  }
  const bulk = () =>
    act((x) => {
      let a = 0
      let c = 0
      for (const r of pendingFor(x, 'company')) {
        const k = rowCosting(d, sheet, r)
        if (!k) continue
        if (r.client?.price != null && (k.atClient ?? -Infinity) >= minMargin) {
          setPrice(x, r.id, 'company', r.client.price, '')
          a++
        } else {
          setPrice(x, r.id, 'company', Math.max(k.suggest, r.client?.price ?? 0))
          c++
        }
      }
      toast.success(`${a} accepted, ${c} countered at the suggested price`)
    })
  const toSheet = () => {
    const id = uid('S')
    const rows: RouteRow[] = activeRows(deal).map((r, i) => ({
      id: uid('row') + i, ref: r.ref, fromText: r.from.name, toText: r.to.name, from: r.from, to: r.to, fromMatch: 'exact', toMatch: 'exact',
      cls: r.cls, svc: r.svc, kmOv: '', road: null, current: agreedPrice(r) ?? '', jobs: r.jobs, price: agreedPrice(r) ?? '', notes: r.notes,
    }))
    update((x) => {
      x.sheets.unshift({ ...structuredClone(sheet), id, name: `${deal.title} (agreed)`, client: deal.clientId, status: 'accepted', from: deal.from, to: deal.to, rows, created: today() })
      x.ui.sheet = id
      const dl = x.deals.find((y) => y.id === deal.id)
      if (dl) dl.sheetId = id
    })
    toast.success(deal.clientId ? 'Accepted price list created. Quotes for this client now use the agreed prices.' : 'Accepted price list created. Link a client to it to use it in quotes.')
  }
  const preview = React.useMemo(
    () =>
      previewing
        ? {
            packet: toPacket(deal),
            onReply: (p: DealPacket) => void applyReply(useStudio.getState().data.deals.find((x) => x.id === deal.id)!, p, update),
            onClose: () => setPreviewing(false),
          }
        : undefined,
    // A new packet only when the deal itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [previewing, deal],
  )
  const editTerms = (fn: (x: Deal) => void) => act((x) => (fn(x as Deal), (x.consents = [])))

  return (
    <div className="grid min-w-0 content-start gap-4">
      <header className="flex flex-wrap items-start gap-3">
        <div className="grid gap-0.5">
          <h2 className="text-lg font-semibold">{deal.title}</h2>
          <p className="text-muted-foreground text-sm">
            {deal.client.name} · valid {deal.from} to {deal.to} · round {deal.round} · costed with “{sheet.name}”
          </p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          {mine && !allAgreed(deal) && (
            <Button onClick={submitAndSend} disabled={pending.length > 0}>
              <Send /> {deal.round === 0 ? 'Send to client' : 'Send answers'}
            </Button>
          )}
          {mine && allAgreed(deal) && !consentOf(deal, 'company') && (
            <Button onClick={() => setApproving(true)}>
              <ShieldCheck /> {consentOf(deal, 'client') ? 'Countersign' : 'Approve list'}
            </Button>
          )}
          {mine && allAgreed(deal) && consentOf(deal, 'company') && (
            <Button onClick={submitAndSend}>
              <Send /> Send for client approval
            </Button>
          )}
          {deal.status === 'open' && deal.turn === 'client' && (
            <>
              <Button variant="outline" onClick={() => send(deal, `${deal.title}: price list from ${deal.company.name}`)}>
                <Link2 /> Client link
              </Button>
              <Button variant="outline" onClick={() => setPreviewing(true)}>
                <Eye /> Preview as client
              </Button>
              {cfg.api && (
                <Button
                  variant="outline"
                  onClick={async () => {
                    const p = await cfg.api!.load(deal.id).catch((e: Error) => (toast.error(e.message), null))
                    if (p) await applyReply(useStudio.getState().data.deals.find((x) => x.id === deal.id)!, p, update)
                  }}
                >
                  <RefreshCw /> Check for reply
                </Button>
              )}
            </>
          )}
          {deal.status === 'agreed' && (
            <>
              <Button variant="outline" onClick={() => send(deal, `${deal.title}: agreed price list`)}>
                <Link2 /> Final link for client
              </Button>
              <Button onClick={toSheet} disabled={!!d.sheets.find((s) => s.id === deal.sheetId && s.status === 'accepted')}>
                <FileCheck2 /> Create accepted price list
              </Button>
            </>
          )}
        </div>
      </header>

      {issues.length > 0 && (
        <Alert variant="destructive">
          <AlertTitle>The last reply tried to change your side; those changes were ignored</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      <StepBanner d={deal} me="company" />
      <DealCounts d={deal} me="company" />
      <p className="text-muted-foreground text-sm">
        At current prices: revenue {aed(totals.rev)} / month, cost {aed(totals.cost)}, profit {aed(totals.rev - totals.cost)}
        {totals.rev ? ` (${fmt(((totals.rev - totals.cost) / totals.rev) * 100, 1)}%)` : ''}. Costs use estimated road distance and the rules of the costing list.
      </p>

      {mine && pending.length > 0 && (
        <div className="bg-card flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
          <Wand2 className="size-4" /> Accept every client price with a margin of at least
          <NumInput aria-label="Minimum margin" className="h-7 w-16" value={minMargin} onCommit={(v) => setMinMargin(Number(v) || 0)} />% and counter the rest at the suggested price.
          <Button size="sm" onClick={bulk}>
            Apply to {pending.length} route{pending.length > 1 ? 's' : ''}
          </Button>
        </div>
      )}

      {mine && (
        <div className="grid gap-2">
          <Button variant="outline" className="justify-self-start" onClick={() => setAdding(!adding)}>
            <Plus /> {adding ? 'Hide route builder' : 'Add a route'}
          </Button>
          {adding && (
            <div className="grid gap-4 @5xl:grid-cols-[minmax(320px,380px)_1fr]">
              <RouteAdder d={deal} me="company" draft={draft} setDraft={setDraft} pick={pick} setPick={setPick} depots={d.depots}
                extras={[...(deal.client.addr ? [{ label: deal.client.name, loc: deal.client.addr }] : []), ...d.clients.filter((c) => c.addr && c.id !== deal.clientId).map((c) => ({ label: c.name, loc: c.addr! }))]}
                onAdd={(r) => act((x) => setSelected(addRow(x, 'company', r, uid('dr')).id))} />
              <DealMap d={deal} draft={draft} selected={selected} pick={pick} home={deal.client.addr} onSelect={setSelected}
                onPick={(w, l) => (setDraft((x) => ({ ...x, [w]: l })), setPick(w === 'from' && !draft.to ? 'to' : null))} />
            </div>
          )}
        </div>
      )}
      {!adding && deal.rows.length > 0 && <DealMap d={deal} draft={null} selected={selected} pick={null} home={deal.client.addr} onSelect={setSelected} onPick={() => {}} />}

      <DealTable d={deal} me="company" act={act} costing={costing} selected={selected} onSelect={setSelected} />

      <details className="bg-card rounded-lg border p-4">
        <summary className="cursor-pointer text-sm font-semibold">Terms and settings</summary>
        <fieldset disabled={!mine} className="mt-3 grid gap-3 @3xl:grid-cols-3">
          <Field label="Title" htmlFor="dd-title">
            <Input id="dd-title" value={deal.title} onChange={(e) => editTerms((x) => void (x.title = e.target.value))} />
          </Field>
          <Field label="Valid from" htmlFor="dd-from">
            <Input id="dd-from" type="date" value={deal.from} onChange={(e) => editTerms((x) => void (x.from = e.target.value))} />
          </Field>
          <Field label="Valid to" htmlFor="dd-to">
            <Input id="dd-to" type="date" value={deal.to} onChange={(e) => editTerms((x) => void (x.to = e.target.value))} />
          </Field>
          <Field label="Payment" htmlFor="dd-pay">
            <SimpleSelect id="dd-pay" disabled={!mine} value={String(deal.terms.payDays)} onChange={(v) => editTerms((x) => void (x.terms.payDays = Number(v)))}
              options={TERMS.map((t) => ({ value: String(t.v), label: t.label }))} />
          </Field>
          <Field label="VAT %" htmlFor="dd-vat">
            <NumInput id="dd-vat" value={deal.terms.vat} onCommit={(v) => editTerms((x) => void (x.terms.vat = Number(v) || 0))} />
          </Field>
          <Field label="Costing rules from" htmlFor="dd-sheet" hint="Cost, margin and the suggested price come from this list's fleet, bands and smart-pricing settings.">
            <SimpleSelect id="dd-sheet" value={deal.sheetId ?? 'none'} onChange={(v) => save({ ...structuredClone(deal), sheetId: v === 'none' ? null : v })}
              options={[{ value: 'none', label: 'Studio defaults' }, ...d.sheets.map((s) => ({ value: s.id, label: s.name }))]} />
          </Field>
          <label className="flex items-center justify-between gap-3 text-sm">
            Tolls charged at cost
            <Switch checked={deal.terms.tollsAtCost} disabled={!mine} onCheckedChange={(v) => editTerms((x) => void (x.terms.tollsAtCost = v))} />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm">
            Client may add routes
            <Switch checked={deal.allowNew} disabled={!mine} onCheckedChange={(v) => editTerms((x) => void (x.allowNew = v))} />
          </label>
          <Field label="Message to the client" htmlFor="dd-msg" className="@3xl:col-span-3">
            <Textarea id="dd-msg" rows={2} value={deal.terms.message} onChange={(e) => editTerms((x) => void (x.terms.message = e.target.value))} />
          </Field>
        </fieldset>
        <Field label="Internal notes (never sent)" htmlFor="dd-notes" className="mt-3">
          <Textarea id="dd-notes" rows={2} value={deal.internalNotes} onChange={(e) => save({ ...structuredClone(deal), internalNotes: e.target.value })} />
        </Field>
        <div className="mt-3 flex flex-wrap gap-2">
          {deal.status === 'open' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const x = structuredClone(deal)
                x.status = 'cancelled'
                save(x)
                void send(x, `${x.title}: negotiation cancelled`)
              }}
            >
              <Ban /> Cancel negotiation
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (confirm(`Delete “${deal.title}” from this studio? The client keeps their own copy.`)) update((x) => void (x.deals = x.deals.filter((y) => y.id !== deal.id)))
            }}
          >
            <Trash2 /> Delete
          </Button>
        </div>
      </details>

      <section aria-label="Agreement" className="grid gap-2">
        <h3 className="text-sm font-semibold">{deal.status === 'agreed' ? 'Agreement, ready to sign' : 'Draft agreement'}</h3>
        <AgreementActions d={deal} size="sm" />
      </section>
      <Timeline d={deal} me="company" />

      <ApproveDialog open={approving} onOpenChange={setApproving} d={deal} me="company" defaults={{ contact: deal.company.contact }}
        onApprove={async (who) => {
          const x = await run(async (y) => (await approve(y, 'company', who), await submit(y, 'company'), y))
          if (x) await send(x, x.status === 'agreed' ? `${x.title}: agreed price list` : `${x.title}: please approve the price list`)
        }} />
      {share && <HandOverDialog open onOpenChange={(o) => !o && setShare(null)} link={share.link} packet={share.packet} to={deal.client.name} subject={share.subject} />}
      {previewing && preview && (
        <Dialog open onOpenChange={(o) => !o && setPreviewing(false)}>
          <DialogContent showCloseButton={false} className="max-h-[92vh] overflow-y-auto p-0 sm:max-w-[min(1200px,96vw)]">
            <DialogTitle className="sr-only">Client view</DialogTitle>
            <div className="@container">
              <ClientPortal preview={preview} />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

