import { CheckCircle2, Copy, FileSpreadsheet, FileText, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CLASS_NAME, SERVICE, termsLabel } from '@/domain/catalog'
import { Fragment } from 'react'
import { pairLabel, sheetSummary } from '@/domain/planner'
import { aed, copyText, fmt, saveFile, signed } from '@/lib/format'
import { costingXlsx, proposalCsv, proposalRows, proposalXlsx, termsLines } from './sheet-io'
import { clientName, useSheet } from './use-sheet'

const dateLabel = (s: string) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

/** The client-facing proposed price list: preview, downloads, cover email, and status. */
export function Proposal() {
  const { d, sh, edit } = useSheet()
  if (!sh) return null
  const rows = proposalRows(d, sh)
  const sum = sheetSummary(d, sh)
  const client = d.clients.find((c) => c.id === sh.client)
  const withCurrent = rows.filter(({ p }) => p.current != null)
  const avg = withCurrent.length ? withCurrent.reduce((a, { p }) => a + (p.change ?? 0), 0) / withCurrent.length : 0

  const email = [
    `Dear ${client ? `${client.name} team` : 'team'},`,
    '',
    `Please find attached our proposed recovery price list for ${dateLabel(sh.from)} to ${dateLabel(sh.to)}, covering the ${rows.length} routes you shared with us.`,
    '',
    'Prices follow the official UAE diesel price, which has moved since the current list was agreed, plus our crew and fleet costs. Increases depend on distance:',
    ...termsLines(sh).map((l) => `• ${l}`),
    '',
    withCurrent.length ? `Across routes with a current price, the average change is ${signed(avg * 100, 1)}%.` : '',
    `All prices are in AED excluding ${d.settings.vat}% VAT; Salik and Darb tolls are passed through at cost. Payment terms: ${client ? termsLabel(client.terms) : 'as agreed'}.`,
    '',
    'Happy to walk through any route. Please confirm by reply so we can apply the new rates from the start date.',
    '',
    'Kind regards,',
    d.settings.company,
    d.settings.website,
  ]
    .filter((l, i, a) => !(l === '' && a[i - 1] === ''))
    .join('\n')

  const download = async (kind: 'xlsx' | 'csv' | 'costing') => {
    try {
      if (kind === 'csv') await saveFile(`${sh.name.replace(/[^\w-]+/g, '-').toLowerCase()}-proposed-prices.csv`, proposalCsv(d, sh))
      else {
        const f = kind === 'xlsx' ? await proposalXlsx(d, sh) : await costingXlsx(d, sh)
        await saveFile(f.name, f.blob)
      }
    } catch (e) {
      const code = (e as { code?: string })?.code
      if (code !== 'declined') toast.error('Could not save the file')
    }
  }

  return (
    <section aria-labelledby="pl-proposal" className="grid gap-4 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,320px)] @4xl:items-start">
      <article className="bg-card overflow-hidden rounded-lg border">
        <header className="flex flex-wrap items-start justify-between gap-4 px-5 pt-4 pb-3">
          <div>
            <p className="text-muted-foreground text-[12px] font-medium">Proposed price list</p>
            <h2 id="pl-proposal" className="text-xl font-semibold">
              {clientName(d, sh)}
            </h2>
            <p className="text-muted-foreground text-sm">
              Valid {dateLabel(sh.from)} to {dateLabel(sh.to)} · {client ? termsLabel(client.terms) : 'Cash on job'}
            </p>
          </div>
          <div className="text-muted-foreground text-right text-sm">
            <p className="text-foreground font-semibold">{d.settings.company}</p>
            <p>TRN {d.settings.trn}</p>
            {d.settings.website && <p>{d.settings.website}</p>}
          </div>
        </header>
        <div className="overflow-x-auto px-5">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="text-muted-foreground border-y text-left text-[12px]">
                <th className="py-2 pr-2">Ref</th>
                <th className="py-2 pr-2">From</th>
                <th className="py-2 pr-2">To</th>
                <th className="py-2 pr-2">Vehicle</th>
                <th className="py-2 pr-2 text-right">km</th>
                <th className="py-2 pr-2 text-right">Current</th>
                <th className="py-2 pr-2 text-right">Proposed</th>
                <th className="py-2 text-right">Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ r, p }, i) => (
                <Fragment key={r.id}>
                {i === 0 || pairLabel(rows[i - 1].p) !== pairLabel(p) ? (
                  <tr>
                    <th colSpan={8} className="bg-muted/50 px-1 py-1.5 text-left text-[12px] font-semibold">
                      {pairLabel(p)}
                    </th>
                  </tr>
                ) : null}
                <tr className="border-b">
                  <td className="py-1.5 pr-2 font-semibold">{r.ref}</td>
                  <td className="py-1.5 pr-2">{r.from!.name}</td>
                  <td className="py-1.5 pr-2">{r.to!.name}</td>
                  <td className="py-1.5 pr-2">
                    {CLASS_NAME[r.cls]}
                    {r.svc !== 'flat' ? <span className="text-muted-foreground"> · {SERVICE[r.svc].name}</span> : null}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{fmt(p.km)}</td>
                  <td className="py-1.5 pr-2 text-right text-muted-foreground tabular-nums">{p.current != null ? fmt(p.current) : '—'}</td>
                  <td className="py-1.5 pr-2 text-right font-bold tabular-nums">{fmt(p.proposed)}</td>
                  <td className="py-1.5 text-right tabular-nums">{p.change != null ? `${signed(p.change * 100, 1)}%` : 'new'}</td>
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <footer className="text-muted-foreground grid gap-1 px-5 pt-3 pb-4 text-[12px]">
          <p>
            AED per job, excluding {d.settings.vat}% VAT. Salik and Darb tolls at cost. Distances are road km from pickup to drop-off.
          </p>
          <p>Price changes: {termsLines(sh).join(' · ')}.</p>
          {sum.unresolved ? <p className="text-destructive">{sum.unresolved} route(s) left out until their pickup or drop-off is located.</p> : null}
        </footer>
      </article>

      <aside className="grid gap-4">
        <div className="bg-card grid gap-3 rounded-lg border p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">Send to the client</h3>
            <Badge variant={sh.status === 'accepted' ? 'default' : 'secondary'} className="capitalize">
              {sh.status}
            </Badge>
          </div>
          <div className="grid gap-2">
            <Button onClick={() => download('xlsx')} disabled={!rows.length}>
              <FileSpreadsheet /> Proposed price list (.xlsx)
            </Button>
            <Button variant="outline" onClick={() => download('csv')} disabled={!rows.length}>
              <FileText /> Same as CSV
            </Button>
            <Button
              variant="outline"
              onClick={async () => (await copyText(email)) ? toast.success('Cover email copied') : toast.error('Copy was blocked by the browser')}
            >
              <Copy /> Copy cover email
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2 border-t pt-3">
            <Button variant={sh.status === 'sent' ? 'default' : 'outline'} size="sm" onClick={() => edit((s) => void (s.status = s.status === 'sent' ? 'draft' : 'sent'))}>
              <Send /> {sh.status === 'sent' ? 'Sent' : 'Mark sent'}
            </Button>
            <Button
              variant={sh.status === 'accepted' ? 'default' : 'outline'}
              size="sm"
              disabled={!sh.client}
              onClick={() => {
                edit((s) => void (s.status = s.status === 'accepted' ? 'sent' : 'accepted'))
                if (sh.status !== 'accepted') toast.success(`Quotes for ${clientName(d, sh)} now use these route prices`)
              }}
            >
              <CheckCircle2 /> {sh.status === 'accepted' ? 'Accepted' : 'Mark accepted'}
            </Button>
          </div>
          <p className="text-muted-foreground text-[13px] leading-snug">
            {sh.status === 'accepted'
              ? `Live: a quote for ${clientName(d, sh)} within 3 km of a listed pickup and drop-off, same vehicle and service, uses the agreed route price.`
              : 'Once the client accepts, mark it here: their quotes will pick up the agreed route prices automatically.'}
          </p>
        </div>
        <div className="bg-card grid gap-2 rounded-lg border p-4">
          <h3 className="font-semibold">For us only</h3>
          <p className="text-muted-foreground text-[13px]">Full cost build-up per route: diesel, crew, wear, overhead, profit now and after.</p>
          <Button variant="outline" onClick={() => download('costing')} disabled={!rows.length}>
            <FileSpreadsheet /> Internal costing (.xlsx)
          </Button>
          <p className="text-[13px]">
            Monthly profit {aed(sum.profNow)} → <b className="text-good">{aed(sum.profNew)}</b>
          </p>
        </div>
      </aside>
    </section>
  )
}
