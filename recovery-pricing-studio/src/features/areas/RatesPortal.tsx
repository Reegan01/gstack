import * as React from 'react'
import { CheckCircle2, Loader2, Send } from 'lucide-react'
import { toast } from 'sonner'
import { ShareLinkDialog } from '@/components/share-link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { emptyReply, progress, type RateReply, type RateRequest, type RequestStatus } from '@/domain/rate-request'
import { decodeJson, encodeJson, ratesReplyLink } from '@/lib/packet'
import { siteUrl } from '@/lib/brand'
import type { publicRates } from '@/api/rates'
import { RateGrid } from './RateGrid'

type PublicRates = ReturnType<typeof publicRates>
const draftKey = (id: string) => `iatc-rates:${id}`
const readDraft = (id: string): RateReply | null => {
  try {
    const t = localStorage.getItem(draftKey(id))
    return t ? (JSON.parse(t) as RateReply) : null
  } catch {
    return null
  }
}
const writeDraft = (id: string, r: RateReply) => {
  try {
    localStorage.setItem(draftKey(id), JSON.stringify(r))
  } catch {
    // storage blocked: the answers are still on screen and travel in the reply link
  }
}

/**
 * The provider's page: open the link, fill the pre-filled sheet, send. With the pricing server the
 * answers save as they go and the link always opens the latest; without it the answers stay in this
 * browser and travel back to IATC in a reply link.
 */
export function RatesPortal({ code, id, api }: { code?: string; id?: string; api: PublicRates | null }) {
  const [req, setReq] = React.useState<RateRequest | null>(null)
  const [reply, setReply] = React.useState<RateReply>(emptyReply())
  const [status, setStatus] = React.useState<RequestStatus>('open')
  const [error, setError] = React.useState('')
  const [saving, setSaving] = React.useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  const [share, setShare] = React.useState('')
  const dirty = React.useRef(false)

  React.useEffect(() => {
    let live = true
    ;(async () => {
      try {
        if (code) {
          const r = await decodeJson<RateRequest>(code)
          if (r?.v !== 1 || !Array.isArray(r.rows)) throw new Error('This is not a price sheet')
          if (!live) return
          setReq(r)
          setReply(readDraft(r.id) ?? emptyReply())
        } else if (id) {
          if (!api) throw new Error('This link needs the IATC pricing server, which is not configured on this page')
          const s = await api.load(id)
          if (!s) throw new Error('This price sheet was not found or was withdrawn by IATC')
          if (!live) return
          setReq(s.request)
          setReply(s.reply ?? readDraft(s.request.id) ?? emptyReply())
          setStatus(s.status)
        }
      } catch (e) {
        if (live) setError((e as Error).message)
      }
    })()
    return () => void (live = false)
  }, [code, id, api])

  const closed = status === 'accepted' || status === 'cancelled'

  // Keep answers safe as they go: in this browser always, on the server when there is one.
  React.useEffect(() => {
    if (!req || !dirty.current) return
    writeDraft(req.id, reply)
    if (!api || !id || closed) return
    setSaving('saving')
    const t = setTimeout(async () => {
      try {
        const r = await api.save(id, reply, false)
        setStatus(r.status)
        setSaving('saved')
      } catch (e) {
        setSaving('failed')
        toast.error((e as Error).message)
      }
    }, 1200)
    return () => clearTimeout(t)
  }, [reply, req, api, id, closed])

  const change = (r: RateReply) => {
    dirty.current = true
    setReply(r)
  }

  const send = async () => {
    if (!req) return
    const p = progress(req, reply)
    if (p.left > 0 && !confirm(`${p.left} destinations have no answer yet. Send anyway? IATC will ask again only for those.`)) return
    if (api && id) {
      try {
        const r = await api.save(id, reply, true)
        setStatus(r.status)
        setReply(r.reply)
        toast.success(`Sent to ${req.company.name}. You can still change prices until they accept them.`)
      } catch (e) {
        toast.error((e as Error).message)
      }
      return
    }
    const sent = { ...reply, submitted: new Date().toISOString() }
    setReply(sent)
    writeDraft(req.id, sent)
    setShare(ratesReplyLink(location.href, await encodeJson({ id: req.id, reply: sent })))
  }

  if (error) return <p className="text-destructive p-6" role="alert">{error}</p>
  if (!req)
    return (
      <p className="text-muted-foreground flex items-center gap-2 p-6" role="status">
        <Loader2 className="size-4 animate-spin" /> Opening the price sheet…
      </p>
    )
  const p = progress(req, reply)
  return (
    <div className="mx-auto grid max-w-4xl gap-4 p-4">
      <header className="grid gap-1">
        <p className="text-muted-foreground text-sm">
          {req.company.name}
          {req.company.website && (
            <>
              {' · '}
              <a className="underline" href={siteUrl(req.company.website)} target="_blank" rel="noopener noreferrer">
                {req.company.website}
              </a>
            </>
          )}
          {req.company.contact ? ` · ${req.company.contact}` : ''}
        </p>
        <h1 className="text-xl font-semibold">{req.title}</h1>
        <p className="text-sm">For {req.provider.name}: your price per job for each trip, in AED excluding VAT. Same price both directions{req.symmetric ? '' : ' unless stated'}.</p>
        {req.message && <p className="bg-muted/50 rounded-md p-3 text-sm whitespace-pre-line">{req.message}</p>}
      </header>

      {status === 'submitted' && (
        <p className="bg-good/10 text-good flex items-center gap-2 rounded-md p-3 text-sm" role="status">
          <CheckCircle2 className="size-4" /> Sent to {req.company.name}. You can still change prices; they save automatically until {req.company.name} accepts them.
        </p>
      )}
      {closed && (
        <p className="bg-muted rounded-md p-3 text-sm" role="status">
          {status === 'accepted' ? `${req.company.name} has accepted these prices. Thank you.` : `${req.company.name} withdrew this sheet.`}
        </p>
      )}

      <RateGrid req={req} reply={reply} onChange={change} readOnly={closed} />

      <section className="bg-card grid gap-3 rounded-lg border p-4" aria-label="Send">
        <div className="grid gap-3 @2xl:grid-cols-2">
          <label className="grid gap-1 text-sm">
            Your name
            <Input value={reply.name} disabled={closed} onChange={(e) => change({ ...reply, name: e.target.value })} autoComplete="name" />
          </label>
          <label className="grid gap-1 text-sm">
            Note for {req.company.name} (optional)
            <Textarea rows={2} value={reply.note} disabled={closed} onChange={(e) => change({ ...reply, note: e.target.value })} />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={send} disabled={closed || p.priced + p.off === 0}>
            <Send /> {status === 'submitted' ? 'Send changes' : `Send to ${req.company.name}`}
          </Button>
          <span className="text-muted-foreground text-sm">
            {p.priced} priced · {p.off} not served · {p.left} left
            {saving === 'saving' ? ' · saving…' : saving === 'saved' ? ' · saved' : saving === 'failed' ? ' · not saved, kept in this browser' : ''}
          </span>
        </div>
      </section>
      {share && (
        <ShareLinkDialog
          open onOpenChange={(o) => !o && setShare('')} link={share} title={`Send your prices to ${req.company.name}`} subject={`${req.title}: prices from ${req.provider.name}`}
          intro="My prices are in this link:" description="Your prices are inside this link. Send it back on WhatsApp or email; nothing is stored on a server."
        />
      )}
    </div>
  )
}
