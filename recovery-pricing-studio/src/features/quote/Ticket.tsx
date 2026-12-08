import { ClipboardCopy, FileText, MessageCircle, Navigation, Save } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { CLASS_NAME, SERVICE, termsLabel } from '@/domain/catalog'
import { quoteRef, quoteText, type QuoteResult } from '@/domain/pricing'
import type { RoadRoute } from '@/domain/types'
import { aed, copyText, fmt, gmapsDir } from '@/lib/format'
import { StaticRouteImage } from '@/maps/RouteMap'
import { makeSaved, today, useData, useUpdate } from '@/store/studio'

const money = (n: number) => fmt(n, 2)

export function Ticket({ q, route }: { q: QuoteResult; route: RoadRoute | null }) {
  const d = useData()
  const update = useUpdate()
  const j = d.job
  const sv = SERVICE[j.svc]
  const ref = quoteRef(d)
  const text = quoteText(d, j, q, ref)
  const trip = gmapsDir(q.c.depot, sv.tow ? q.c.to : q.c.from, sv.tow ? [q.c.from] : undefined)

  const save = () => {
    update((x) => {
      x.quotes.unshift(makeSaved(x, x.job, today(), route))
      x.seq++
    })
    toast.success(`Saved ${ref}`)
  }

  return (
    <section aria-label="Quote" className="bg-card overflow-hidden rounded-xl border-2 border-foreground">
      <header className="bg-brand text-brand-foreground flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-3 pb-2.5">
        <h2 className="font-heading text-[26px] leading-none font-bold">Quote {ref}</h2>
        <span className="text-sm font-semibold">{q.price.basis}</span>
      </header>
      <div className="chevron h-1.5" aria-hidden />
      <div className="px-4 pt-2">
        <p className="text-muted-foreground mb-1 text-sm">
          {sv.name} · {CLASS_NAME[j.cls]}
          {j.plate ? ` · ${j.plate}` : ''}
        </p>
        <table className="w-full text-[15px]">
          <tbody>
            {q.price.lines.map(([label, v], i) => (
              <tr key={i} className="border-b border-dashed">
                <td className="py-1.5 pr-3">{label}</td>
                <td className={`py-1.5 text-right whitespace-nowrap tabular-nums ${v < 0 ? 'text-good' : ''}`}>{money(v)}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="pt-2">Price before VAT</td>
              <td className="pt-2 text-right tabular-nums">{money(q.price.net)}</td>
            </tr>
            <tr className="text-muted-foreground">
              <td className="py-0.5">
                Tolls at cost{' '}
                {q.c.tollSource === 'google' ? '(Google estimate)' : `(${q.c.gates} gate${q.c.gates === 1 ? '' : 's'} × ${d.settings.toll})`}
              </td>
              <td className="py-0.5 text-right tabular-nums">{money(q.price.tolls)}</td>
            </tr>
            <tr className="text-muted-foreground">
              <td className="py-0.5">VAT {d.settings.vat}%</td>
              <td className="py-0.5 text-right tabular-nums">{money(q.price.vat)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex items-end justify-between gap-3 border-t-2 border-foreground px-4 py-3">
        <div className="grid">
          <span className="text-muted-foreground text-sm font-semibold">Total to {q.client ? q.client.name : 'customer'}</span>
          <span className="text-muted-foreground text-xs">{q.client ? termsLabel(q.list.terms || q.client.terms) : 'Cash or card on completion'}</span>
        </div>
        <b className="font-heading text-[clamp(34px,4vw,46px)] leading-none font-bold whitespace-nowrap tabular-nums">{aed(q.price.total, 2)}</b>
      </div>
      {(q.price.note || q.credit?.over) && (
        <div className="grid gap-2 px-4 pb-2">
          {q.price.note && (
            <Alert>
              <AlertDescription>{q.price.note}</AlertDescription>
            </Alert>
          )}
          {q.credit?.over && (
            <Alert variant="destructive">
              <AlertDescription>
                Over credit limit: {q.client!.name} would owe {aed(q.credit.after)} against a {aed(q.credit.limit)} limit. Collect payment or get approval.
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2 px-4 pt-1 pb-4">
        <Button onClick={save} className="h-10">
          <Save /> Save quote
        </Button>
        <Button
          variant="outline"
          className="h-10"
          onClick={async () => ((await copyText(text)) ? toast.success('Quote copied') : toast.error('Copy blocked by the browser'))}
        >
          <ClipboardCopy /> Copy
        </Button>
        <Button variant="outline" className="h-10" asChild>
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
            <MessageCircle /> WhatsApp
          </a>
        </Button>
        <Button variant="outline" className="h-10" asChild>
          <a href={trip} target="_blank" rel="noopener noreferrer">
            <Navigation /> Google Maps
          </a>
        </Button>
        <JobSheet q={q} route={route} quoteNo={ref} text={text} />
      </div>
    </section>
  )
}

function JobSheet({ q, route, quoteNo, text }: { q: QuoteResult; route: RoadRoute | null; quoteNo: string; text: string }) {
  const d = useData()
  const j = d.job
  const sv = SERVICE[j.svc]
  const rows: [string, string][] = [
    ['Service', `${sv.name} · ${CLASS_NAME[j.cls]}`],
    ['Vehicle', j.plate || '—'],
    [sv.tow ? 'Pickup' : 'Location', `${j.from.name} (${j.from.zone})`],
    ...(sv.tow ? ([['Drop-off', `${j.to.name} (${j.to.zone})`]] as [string, string][]) : []),
    ['Dispatch', q.cost.provider ? q.cost.provider.name : `${q.c.depot.name}, own crew`],
    ['Distance', sv.tow ? `${fmt(q.c.km)} km loaded + ${fmt(q.c.dead)} km empty run` : `${fmt(q.c.dead)} km from yard`],
    ['Bill to', q.client ? `${q.client.name} · TRN ${q.client.trn}` : 'Walk-in customer'],
    ['Total', `${aed(q.price.total, 2)} incl. VAT and tolls`],
  ]
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-10">
          <FileText /> Job sheet
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-heading text-2xl">
            {d.settings.company} · Job sheet {quoteNo}
          </DialogTitle>
        </DialogHeader>
        <StaticRouteImage from={q.c.from} to={q.c.to} depot={q.c.depot} tow={sv.tow} route={route} />
        <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[15px]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground text-sm">
          Customer signature on collection and delivery. Photos of all four sides before loading. VAT TRN {d.settings.trn}.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={async () => ((await copyText(`${text}\n\n${rows.map((r) => r.join(': ')).join('\n')}`)) ? toast.success('Job sheet copied') : toast.error('Copy blocked'))}>
            <ClipboardCopy /> Copy job sheet
          </Button>
          <Badge variant="secondary" className="self-center">
            Valid {d.settings.validity} h
          </Badge>
        </div>
      </DialogContent>
    </Dialog>
  )
}
