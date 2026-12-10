import * as React from 'react'
import { ClipboardPaste, Link2, PencilLine, RefreshCw, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Field } from '@/components/field'
import { ShareLinkDialog } from '@/components/share-link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/api/context'
import { staffRates, type RateSheet, type RateSummary } from '@/api/rates'
import { EMIRATES, type Emirate } from '@/domain/catalog'
import { AREAS, NODE, REGION_NODES } from '@/domain/gazetteer'
import { applyReview, buildRequest, emptyReply, progress, reviewReply, type RateReply, type RateRequest, type RequestStatus, type ReviewRow } from '@/domain/rate-request'
import type { AreaCard } from '@/domain/types'
import { useDealsConfig } from '@/features/deals/deal-io'
import { decodeJson, encodeJson, dealId, ratesFromText, ratesIdLink, ratesLink } from '@/lib/packet'
import { cn } from '@/lib/utils'
import { today, uid, useData, useUpdate } from '@/store/studio'
import { NodePicker } from './NodePicker'
import { RateGrid } from './RateGrid'

const STATUS: Record<RequestStatus, string> = { open: 'Waiting', submitted: 'Answered', accepted: 'Accepted', cancelled: 'Withdrawn' }
const here = () => (typeof location === 'undefined' ? '' : location.href)

/** Sheets for this card, from the server or (without one) kept on the card itself. */
function useSheets(card: AreaCard) {
  const { client } = useApi()
  const update = useUpdate()
  const api = React.useMemo(() => (client ? staffRates(client) : null), [client])
  const [remote, setRemote] = React.useState<RateSummary[]>([])
  const [loading, setLoading] = React.useState(false)
  const refresh = React.useCallback(async () => {
    if (!api) return
    setLoading(true)
    try {
      setRemote(await api.list(card.id))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [api, card.id])
  React.useEffect(() => {
    void refresh()
    if (!api) return
    const t = setInterval(() => void refresh(), 30_000)
    return () => clearInterval(t)
  }, [refresh, api])

  const local: RateSummary[] = (card.requests ?? []).map((x) => ({
    id: x.request.id, provider: x.request.provider.name, title: x.request.title, status: x.status, rows: x.request.rows.length,
    answers: (x.reply?.answers.length ?? 0) + (x.reply?.groups.length ?? 0), created: x.request.created, updated: x.updated, submitted: x.reply?.submitted ?? null,
  }))
  const setLocal = (id: string, patch: Partial<NonNullable<AreaCard['requests']>[number]>) =>
    update((d) => {
      const c = d.cards.find((x) => x.id === card.id)
      const r = c?.requests?.find((x) => x.request.id === id)
      if (r) Object.assign(r, patch, { updated: new Date().toISOString() })
    })

  return {
    mode: api ? ('api' as const) : ('link' as const),
    list: api ? remote : local,
    loading,
    refresh,
    async create(req: RateRequest) {
      if (api) {
        await api.create(req)
        await refresh()
      } else
        update((d) => {
          const c = d.cards.find((x) => x.id === card.id)
          if (c) c.requests = [{ request: req, reply: null, status: 'open', updated: new Date().toISOString() }, ...(c.requests ?? [])]
        })
    },
    async get(id: string): Promise<RateSheet | null> {
      if (api) return api.get(id)
      const x = card.requests?.find((r) => r.request.id === id)
      return x ? { request: x.request, reply: x.reply, status: x.status } : null
    },
    async setStatus(id: string, status: RequestStatus) {
      if (api) {
        await api.setStatus(id, status)
        await refresh()
      } else setLocal(id, { status })
    },
    /** Link mode: the provider's reply link pasted by IATC. */
    receive(id: string, reply: RateReply) {
      if (!card.requests?.some((r) => r.request.id === id)) throw new Error('This reply is for a sheet that is not on this rate card')
      setLocal(id, { reply, status: 'submitted' })
    },
  }
}

export function RateRequests({ card }: { card: AreaCard }) {
  const d = useData()
  const sheets = useSheets(card)
  const cfg = useDealsConfig()
  const [compose, setCompose] = React.useState<'send' | 'fill' | null>(null)
  const [filling, setFilling] = React.useState<RateRequest | null>(null)
  const [share, setShare] = React.useState<{ link: string; req: Pick<RateRequest, 'title' | 'provider'> } | null>(null)
  const [review, setReview] = React.useState<RateSheet | null>(null)
  const [pasted, setPasted] = React.useState('')
  const provider = d.providers.find((p) => p.id === card.provider)
  const base = cfg.portalUrl ?? here()

  const linkFor = async (req: RateRequest) => (sheets.mode === 'api' ? ratesIdLink(base, req.id) : ratesLink(base, await encodeJson(req)))
  const created = async (req: RateRequest) => {
    try {
      await sheets.create(req)
      setShare({ link: await linkFor(req), req })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const openShare = async (id: string) => {
    const s = await sheets.get(id)
    if (s) setShare({ link: await linkFor(s.request), req: s.request })
  }
  const receive = async () => {
    try {
      const { reply } = ratesFromText(pasted)
      if (!reply) throw new Error('Paste the whole link the provider sent back')
      const x = await decodeJson<{ id: string; reply: RateReply }>(reply)
      sheets.receive(x.id, x.reply)
      setPasted('')
      toast.success('Answers received. Review them to put the prices on the card.')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <section aria-labelledby="rr-title" className="bg-card grid gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="rr-title" className="text-base font-semibold">
          Price sheets for {provider?.name ?? 'the provider'}
        </h2>
        {sheets.mode === 'api' && (
          <Button size="icon-sm" variant="ghost" aria-label="Refresh sheets" onClick={() => void sheets.refresh()} disabled={sheets.loading}>
            <RefreshCw className={cn(sheets.loading && 'animate-spin')} />
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-[13px]">
        Send the provider one link with every trip already listed and a suggested price on each. They answer whole cities in one go, mark what they don't serve, and send it back. Nothing reaches the card until you review it.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setCompose('send')} disabled={!card.base && !card.rules.length}>
          <Send /> Ask {provider?.name ?? 'the provider'} for prices
        </Button>
        <Button variant="outline" onClick={() => setCompose('fill')}>
          <PencilLine /> Fill in here (on a call)
        </Button>
      </div>
      {!card.base && !card.rules.length && <p className="text-muted-foreground text-[12px]">Set where their trucks start, or add a few prices first.</p>}

      {sheets.list.length > 0 && (
        <ul className="grid gap-1" aria-label="Sent sheets">
          {sheets.list.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-sm">
              <span className="min-w-40 flex-1">
                <span className="font-medium">{s.title}</span>
                <span className="text-muted-foreground block text-[12px]">
                  {s.rows} trips · {s.answers} answers · sent {s.created.slice(0, 10)}
                  {s.submitted ? ` · answered ${s.submitted.slice(0, 10)}` : ''}
                </span>
              </span>
              <Badge variant={s.status === 'submitted' ? 'default' : 'outline'}>{STATUS[s.status]}</Badge>
              {(s.status === 'open' || s.status === 'submitted') && (
                <Button size="sm" variant="ghost" onClick={() => void openShare(s.id)}>
                  <Link2 /> Link
                </Button>
              )}
              {s.answers > 0 && s.status !== 'accepted' && s.status !== 'cancelled' && (
                <Button size="sm" onClick={async () => setReview(await sheets.get(s.id))}>
                  Review answers
                </Button>
              )}
              {(s.status === 'open' || s.status === 'submitted') && (
                <Button size="sm" variant="ghost" onClick={() => confirm('Withdraw this sheet? The link stops working.') && void sheets.setStatus(s.id, 'cancelled')}>
                  Withdraw
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sheets.mode === 'link' && (card.requests?.length ?? 0) > 0 && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => (e.preventDefault(), void receive())}>
          <Input aria-label="Reply link from the provider" placeholder="Paste the link the provider sent back" value={pasted} onChange={(e) => setPasted(e.target.value)} className="min-w-64 flex-1" />
          <Button type="submit" variant="outline" disabled={!pasted.trim()}>
            <ClipboardPaste /> Read answers
          </Button>
        </form>
      )}

      {compose && (
        <ComposeDialog
          card={card} mode={compose} onClose={() => setCompose(null)}
          onDone={(req) => {
            setCompose(null)
            if (compose === 'send') void created(req)
            else setFilling(req)
          }}
        />
      )}
      {filling && <FillDialog card={card} req={filling} onClose={() => setFilling(null)} />}
      {review && (
        <ReviewDialog
          card={card} sheet={review} onClose={() => setReview(null)}
          onAccepted={async () => {
            await sheets.setStatus(review.request.id, 'accepted')
            setReview(null)
          }}
        />
      )}
      {share && (
        <ShareLinkDialog
          open onOpenChange={(o) => !o && setShare(null)} link={share.link} title={`Send to ${share.req.provider.name}`} subject={share.req.title}
          intro="Please fill in your prices here (every trip is already listed):"
          description={sheets.mode === 'api' ? 'Saved. The link opens the latest version; their answers save as they type.' : 'The link holds the whole sheet. They send their answers back as a link you paste here.'}
        />
      )}
    </section>
  )
}

function ComposeDialog({ card, mode, onClose, onDone }: { card: AreaCard; mode: 'send' | 'fill'; onClose: () => void; onDone: (r: RateRequest) => void }) {
  const d = useData()
  const provider = d.providers.find((p) => p.id === card.provider)
  const [pickups, setPickups] = React.useState<string[]>(card.base ? [card.base] : [...new Set(card.rules.map((r) => r.from).filter((f) => NODE[f]?.level === 'area'))].slice(0, 1))
  const [ems, setEms] = React.useState<Emirate[]>([...EMIRATES])
  const [level, setLevel] = React.useState<'area' | 'region'>('area')
  const [onlyGaps, setOnlyGaps] = React.useState(card.rules.length > 0)
  const [showSuggest, setShowSuggest] = React.useState(true)
  const [title, setTitle] = React.useState(`${d.settings.company} recovery rates ${new Date().getFullYear() + 1}`)
  const [message, setMessage] = React.useState('Every trip from your base is listed with a suggested price. Change what is wrong, give one price for a whole city if that is how you work, and mark the places you don\'t go. Then press Send.')
  const tos = (level === 'area' ? AREAS : REGION_NODES).filter((n) => ems.includes(n.emirate)).map((n) => n.id)
  const req = React.useMemo(
    () =>
      pickups.length
        ? buildRequest(card, {
            id: dealId(), pickups, tos, onlyGaps, showSuggest, message, title, created: today(), road: d.settings.road,
            company: { name: d.settings.company, website: d.settings.website ?? '', contact: '' },
            provider: { id: provider?.id ?? '', name: provider?.name ?? card.name },
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [card, pickups, tos.join(), onlyGaps, showSuggest, message, title, d.settings, provider],
  )
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{mode === 'send' ? `Ask ${provider?.name ?? 'the provider'} for prices` : 'Fill in prices here'}</DialogTitle>
          <DialogDescription>Choose the trips. Every one is pre-filled, so they only fix what's wrong.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Pickups (where their trucks start)">
            <div className="flex flex-wrap items-center gap-2">
              {pickups.map((p) => (
                <Badge key={p} variant="secondary" className="gap-1">
                  {NODE[p]?.name}
                  <button type="button" aria-label={`Remove ${NODE[p]?.name}`} onClick={() => setPickups(pickups.filter((x) => x !== p))}>×</button>
                </Badge>
              ))}
              <NodePicker aria-label="Add pickup" value={null} levels={['area']} placeholder="Add pickup" onChange={(id) => id && !pickups.includes(id) && setPickups([...pickups, id])} className="w-44" />
            </div>
          </Field>
          <Field label="Destinations in">
            <div className="flex flex-wrap gap-1">
              {EMIRATES.map((e) => (
                <Button key={e} type="button" size="sm" variant={ems.includes(e) ? 'default' : 'outline'} aria-pressed={ems.includes(e)} onClick={() => setEms(ems.includes(e) ? ems.filter((x) => x !== e) : [...ems, e])}>
                  {e}
                </Button>
              ))}
            </div>
          </Field>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <label className="flex items-center gap-2">
              <Switch checked={level === 'area'} onCheckedChange={(v) => setLevel(v ? 'area' : 'region')} /> Each area (off: one row per city)
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={onlyGaps} onCheckedChange={setOnlyGaps} /> Only trips without their price yet
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={showSuggest} onCheckedChange={setShowSuggest} /> Show suggested prices
            </label>
          </div>
          {mode === 'send' && (
            <>
              <Field label="Title" htmlFor="rq-title">
                <Input id="rq-title" value={title} onChange={(e) => setTitle(e.target.value)} />
              </Field>
              <Field label="Message" htmlFor="rq-msg">
                <Textarea id="rq-msg" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} />
              </Field>
            </>
          )}
          <p className="text-sm">
            {req ? <><b>{req.rows.length}</b> trips{showSuggest ? `, ${req.rows.filter((r) => r.suggest != null).length} with a suggested price` : ''}.</> : 'Add at least one pickup.'}
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!req?.rows.length} onClick={() => req && onDone(req)}>
            {mode === 'send' ? 'Create link' : 'Open the sheet'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function FillDialog({ card, req, onClose }: { card: AreaCard; req: RateRequest; onClose: () => void }) {
  const update = useUpdate()
  const [reply, setReply] = React.useState<RateReply>(emptyReply())
  const p = progress(req, reply)
  const save = () => {
    let res = { added: 0, changed: 0 }
    update((d) => {
      const c = d.cards.find((x) => x.id === card.id)
      if (c) res = applyReview(c, reviewReply(c, req, reply), `Entered by IATC (call, ${today()})`, () => uid('ar'))
    })
    toast.success(`Card updated: ${res.added} new, ${res.changed} changed`)
    onClose()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && (p.priced + p.off === 0 || confirm('Close without saving these prices?')) && onClose()}>
      <DialogContent className="max-h-[94svh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Prices for {req.provider.name}</DialogTitle>
          <DialogDescription>Type as they tell you. One price for a whole city, distance bands and "not served" save the most time.</DialogDescription>
        </DialogHeader>
        <RateGrid req={req} reply={reply} onChange={setReply} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={p.priced + p.off === 0}>Save to the card</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const KIND: Record<ReviewRow['kind'], string> = { new: 'New', changed: 'Changed', same: 'Same', off: 'Not served' }

function ReviewDialog({ card, sheet, onClose, onAccepted }: { card: AreaCard; sheet: RateSheet; onClose: () => void; onAccepted: () => Promise<void> }) {
  const update = useUpdate()
  const rows = React.useMemo(() => reviewReply(card, sheet.request, sheet.reply ?? emptyReply()), [card, sheet])
  const key = (r: ReviewRow) => `${r.from}|${r.to}`
  const [take, setTake] = React.useState(() => new Set(rows.filter((r) => r.kind !== 'same').map(key)))
  const chosen = rows.filter((r) => take.has(key(r)))
  const count = (k: ReviewRow['kind']) => chosen.filter((r) => r.kind === k).length
  const accept = async () => {
    let res = { added: 0, changed: 0 }
    update((d) => {
      const c = d.cards.find((x) => x.id === card.id)
      if (c) res = applyReview(c, chosen, `${sheet.request.provider.name}${sheet.reply?.name ? ` (${sheet.reply.name})` : ''}, price sheet ${today()}`, () => uid('ar'))
    })
    try {
      await onAccepted()
      toast.success(`Card updated: ${res.added} new, ${res.changed} changed`)
    } catch (e) {
      toast.error(`Prices are on the card, but the sheet could not be closed: ${(e as Error).message}`)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Answers from {sheet.request.provider.name}</DialogTitle>
          <DialogDescription>
            {count('new')} new · {count('changed')} changed · {count('off')} not served
            {sheet.reply?.note ? ` · Note: “${sheet.reply.note}”` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[56svh] overflow-auto rounded-md border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/50 text-muted-foreground sticky top-0 text-left text-[12px]">
              <tr>
                <th className="px-2 py-1.5"><Checkbox aria-label="Take all" checked={take.size === rows.length} onCheckedChange={(v) => setTake(new Set(v ? rows.map(key) : []))} /></th>
                <th className="px-2 py-1.5 font-medium">From</th>
                <th className="px-2 py-1.5 font-medium">To</th>
                <th className="px-2 py-1.5 text-right font-medium">Now</th>
                <th className="px-2 py-1.5 text-right font-medium">Answer</th>
                <th className="px-2 py-1.5 font-medium" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={key(r)} className={cn('border-t', !take.has(key(r)) && 'text-muted-foreground')}>
                  <td className="px-2 py-1">
                    <Checkbox aria-label={`Take ${NODE[r.to]?.name}`} checked={take.has(key(r))} onCheckedChange={(v) => { const n = new Set(take); if (v) n.add(key(r)); else n.delete(key(r)); setTake(n) }} />
                  </td>
                  <td className="px-2 py-1">{NODE[r.from]?.name}</td>
                  <td className="px-2 py-1">{r.group ? <b>All of {NODE[r.to]?.name}</b> : NODE[r.to]?.name}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{r.old ? (r.old.off ? 'not served' : r.old.price) : '—'}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{r.off ? 'not served' : r.price}</td>
                  <td className="px-2 py-1">
                    <Badge variant="outline">{KIND[r.kind]}</Badge>
                    {r.src !== 'own' && r.src !== 'group' && <span className="text-muted-foreground ml-1 text-[11px]">{r.src}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Later</Button>
          <Button onClick={() => void accept()} disabled={!chosen.length}>Put {chosen.length} prices on the card</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
