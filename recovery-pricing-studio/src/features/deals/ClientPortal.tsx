import * as React from 'react'
import { Eye, Send, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { termsLabel } from '@/domain/catalog'
import { addRow, allAgreed, approve, consentOf, merge, pendingFor, submit, toPacket } from '@/domain/negotiation'
import type { DealPacket, Loc } from '@/domain/types'
import { decodePacket } from '@/lib/packet'
import { uid } from '@/store/studio'
import { handOver, loadClientCopy, saveClientCopy, useDealsConfig } from './deal-io'
import { AgreementActions, ApproveDialog, DealCounts, DealMap, DealTable, HandOverDialog, RouteAdder, StepBanner, Timeline, emptyRoute, type Act, type RouteDraft } from './parts'

export interface ClientPortalProps {
  /** Packet code from a #deal= link */
  code?: string
  /** Deal id from a #deal-id= link (needs the deal API) */
  id?: string
  /** Preview: the company acting as the client inside the studio. Replies go straight back, nothing is stored. */
  preview?: { packet: DealPacket; onReply: (p: DealPacket) => void; onClose: () => void }
}

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; deal: DealPacket; issues: string[]; note: string }

/** Load the packet from the link and fold it into the client's own saved copy. */
function useClientDeal({ code, id, preview }: ClientPortalProps) {
  const cfg = useDealsConfig()
  const [load, setLoad] = React.useState<Load>({ state: 'loading' })
  React.useEffect(() => {
    let live = true
    ;(async () => {
      const incoming = preview ? structuredClone(preview.packet) : code ? await decodePacket(code) : id && cfg.api ? await cfg.api.load(id) : null
      if (!incoming) throw new Error(id ? 'This negotiation was not found, or the server is not reachable.' : 'This link is incomplete.')
      if (preview) return { deal: incoming, issues: [], note: '' }
      const local = loadClientCopy(incoming.id)
      if (!local) return { deal: incoming, issues: [], note: '' }
      const m = await merge(local, incoming, 'client')
      if (m.kind === 'stale') return { deal: local, issues: [], note: 'You opened an older link. Your newer copy saved on this device is shown.' }
      return { deal: m.deal, issues: m.issues, note: m.kind === 'same' && local.turn === 'client' ? 'Your unsent changes, saved on this device, are shown.' : '' }
    })().then(
      (r) => live && setLoad({ state: 'ready', ...r }),
      (e: Error) => live && setLoad({ state: 'error', message: e.message }),
    )
    return () => void (live = false)
  }, [code, id, preview, cfg.api])
  return [load, setLoad] as const
}

export function ClientPortal(props: ClientPortalProps) {
  const [load, setLoad] = useClientDeal(props)
  if (load.state === 'loading') return <p className="text-muted-foreground p-6">Opening the price list…</p>
  if (load.state === 'error')
    return (
      <Alert variant="destructive" className="m-4 max-w-xl">
        <AlertTitle>This price list cannot be opened</AlertTitle>
        <AlertDescription>{load.message} Ask the sender for a new link.</AlertDescription>
      </Alert>
    )
  return <Portal key={`${load.deal.id}:${load.deal.round}:${load.deal.status}:${load.deal.consents.length}`} {...props} initial={load.deal} issues={load.issues} note={load.note} onReset={() => setLoad({ state: 'loading' })} />
}

function Portal({ preview, initial, issues, note }: ClientPortalProps & { initial: DealPacket; issues: string[]; note: string; onReset: () => void }) {
  const cfg = useDealsConfig()
  const [d, setD] = React.useState(initial)
  const ref = React.useRef(d)
  const commit = (x: DealPacket) => {
    ref.current = x
    setD(x)
    if (!preview) saveClientCopy(x)
  }
  const act: Act = (fn) => {
    const x = structuredClone(ref.current)
    try {
      fn(x)
      commit(x)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const [draft, setDraft] = React.useState<RouteDraft>(() => emptyRoute(initial.client.addr))
  const [pick, setPick] = React.useState<'from' | 'to' | null>(null)
  const [selected, setSelected] = React.useState<string | null>(null)
  const [share, setShare] = React.useState<{ link: string; packet: DealPacket } | null>(null)
  const [approving, setApproving] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  const mine = d.status === 'open' && d.turn === 'client'
  const canAdd = mine && d.allowNew
  const extras = React.useMemo(() => {
    const seen = new Map<string, { label: string; loc: Loc }>()
    if (d.client.addr) seen.set('home', { label: `${d.client.name} (your address)`, loc: d.client.addr })
    for (const r of d.rows) for (const l of [r.from, r.to]) if (!seen.has(l.name) && seen.size < 12) seen.set(l.name, { label: 'Used on this list', loc: l })
    return [...seen.values()]
  }, [d])

  /** Close the round and hand the packet back. */
  const send = async (x: DealPacket) => {
    const packet = toPacket(x)
    if (preview) {
      preview.onReply(packet)
      toast.success(`Sent to ${x.company.name}`)
      return
    }
    const link = await handOver(packet, 'client', cfg)
    // With the server the answers are already with the company: no link to pass on.
    if (cfg.api) toast.success(`Sent to ${x.company.name}`)
    else setShare({ link, packet })
  }
  const run = async (fn: (x: DealPacket) => Promise<unknown>) => {
    setBusy(true)
    const x = structuredClone(ref.current)
    try {
      await fn(x)
      commit(x)
      await send(x)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const left = pendingFor(d, 'client').length
  return (
    <div className="mx-auto grid max-w-6xl gap-4 p-4">
      {preview && (
        <div className="bg-muted flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm">
          <Eye className="size-4" /> Preview: this is what {d.client.name} sees. Answers you send here go straight back to your negotiation.
          <Button size="sm" variant="outline" className="ml-auto" onClick={preview.onClose}>
            Close preview
          </Button>
        </div>
      )}
      <header className="grid gap-1">
        <p className="text-muted-foreground text-sm">{d.company.name}{d.company.website ? ` · ${d.company.website}` : ''}{d.company.contact ? ` · ${d.company.contact}` : ''}</p>
        <h1 className="text-xl font-semibold">{d.title}</h1>
        <p className="text-muted-foreground text-sm">
          For {d.client.name} · valid {d.from} to {d.to} · AED per job excl. {d.terms.vat}% VAT · {termsLabel(d.terms.payDays)}
          {d.terms.tollsAtCost ? ' · tolls at cost' : ''}
        </p>
        {d.terms.message && <p className="mt-1 max-w-3xl text-sm whitespace-pre-line">{d.terms.message}</p>}
      </header>
      {note && <p className="text-muted-foreground text-sm">{note}</p>}
      {issues.length > 0 && (
        <Alert variant="destructive">
          <AlertTitle>Some changes in this link were ignored</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      <StepBanner d={d} me="client" />
      <DealCounts d={d} me="client" />

      {canAdd ? (
        <div className="grid gap-4 @5xl:grid-cols-[minmax(320px,380px)_1fr]">
          <RouteAdder d={d} me="client" draft={draft} setDraft={setDraft} pick={pick} setPick={setPick} extras={extras} depots={[]}
            onAdd={(r) => act((x) => (setSelected(addRow(x, 'client', r, uid('dr')).id), undefined))} />
          <DealMap d={d} draft={draft} selected={selected} pick={pick} home={d.client.addr} onSelect={setSelected}
            onPick={(w, l) => (setDraft((x) => ({ ...x, [w]: l })), setPick(w === 'from' && !draft.to ? 'to' : null))} />
        </div>
      ) : (
        d.rows.length > 0 && <DealMap d={d} draft={null} selected={selected} pick={null} home={d.client.addr} onSelect={setSelected} onPick={() => {}} />
      )}

      <DealTable d={d} me="client" act={act} selected={selected} onSelect={setSelected} />

      {(mine || (d.status === 'open' && !preview)) && (
      <div className="bg-background sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t py-3">
        {mine && !allAgreed(d) && (
          <Button disabled={busy || left > 0 || !d.rows.some((r) => !r.removed)} onClick={() => run((x) => submit(x, 'client'))}>
            <Send /> Send to {d.company.name}
          </Button>
        )}
        {mine && allAgreed(d) && !consentOf(d, 'client') && (
          <Button disabled={busy} onClick={() => setApproving(true)}>
            <ShieldCheck /> Approve final list
          </Button>
        )}
        {mine && allAgreed(d) && consentOf(d, 'client') && (
          <Button disabled={busy} onClick={() => run((x) => submit(x, 'client'))}>
            <Send /> Send approval to {d.company.name}
          </Button>
        )}
        {!mine && d.status === 'open' && !preview && !cfg.api && (
          <Button variant="outline" onClick={async () => setShare({ link: await handOver(toPacket(d), 'client', cfg), packet: toPacket(d) })}>
            <Send /> Show reply link again
          </Button>
        )}
        {mine && left > 0 && <span className="text-muted-foreground text-sm">{left} route{left > 1 ? 's' : ''} still need an answer.</span>}
        {!preview && mine && <span className="text-muted-foreground ml-auto text-[12px]">Saved on this device as you work.</span>}
      </div>
      )}

      {(d.status === 'agreed' || d.rows.some((r) => !r.removed && r.client?.price != null && r.client.price === r.company?.price)) && (
        <section aria-label="Agreement" className="grid gap-2">
          <h2 className="text-sm font-semibold">{d.status === 'agreed' ? 'Agreement' : 'Draft agreement'}</h2>
          <AgreementActions d={d} size="sm" />
        </section>
      )}
      <Timeline d={d} me="client" />

      <ApproveDialog open={approving} onOpenChange={setApproving} d={d} me="client"
        onApprove={async (who) => run(async (x) => (await approve(x, 'client', who), await submit(x, 'client')))} />
      {share && <HandOverDialog open onOpenChange={(o) => !o && setShare(null)} link={share.link} packet={share.packet} to={d.company.name} subject={`${d.title}: reply from ${d.client.name}`} />}
    </div>
  )
}
