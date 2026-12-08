import { ClipboardCopy, Download, FileSpreadsheet } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { CLASSES, CLASS_NAME, ZONES, termsLabel } from '@/domain/catalog'
import { cellPrice, fuelAdj, rateCardCsv, rateCardText } from '@/domain/pricing'
import type { PriceList } from '@/domain/types'
import { copyText, fmt, saveFile } from '@/lib/format'
import { useData } from '@/store/studio'

/** Printed-sheet preview of a list, as the client or provider receives it. */
export function RateCard({ L }: { L: PriceList }) {
  const d = useData()
  const s = d.settings
  const cls = L.rates[d.ui.mxClass]?.on ? d.ui.mxClass : (CLASSES.find((c) => L.rates[c.id]?.on)?.id ?? 'car')
  const party =
    L.kind === 'client' ? d.clients.find((c) => c.id === L.party) : L.kind === 'provider' ? d.providers.find((p) => p.id === L.party) : undefined
  const fa = fuelAdj(d, L)
  const k = 1 + L.adj / 100
  const slug = L.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <Button onClick={async () => ((await copyText(rateCardText(d, L, cls))) ? toast.success('Rate card copied as text') : toast.error('Copy blocked'))}>
          <ClipboardCopy /> Copy as text
        </Button>
        <Button variant="outline" onClick={async () => ((await copyText(rateCardCsv(d, L))) ? toast.success('CSV copied') : toast.error('Copy blocked'))}>
          <FileSpreadsheet /> Copy CSV
        </Button>
        <Button variant="outline" onClick={async () => ((await saveFile(`${slug}.csv`, rateCardCsv(d, L))) ? toast.success('CSV saved') : toast.error('Download declined'))}>
          <Download /> Download CSV
        </Button>
      </div>

      <article className="overflow-hidden rounded-md bg-white text-neutral-900 shadow-[0_1px_0_var(--border),0_12px_32px_rgb(0_0_0/0.12)]">
        <div className="chevron h-2" aria-hidden />
        <div className="grid gap-5 p-[clamp(16px,3vw,32px)]">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-neutral-500">{s.company} · TRN {s.trn}</p>
              <h3 className="font-heading text-[32px] leading-tight font-bold">{L.kind === 'provider' ? 'Agreed buy rates' : 'Recovery rate card'}</h3>
              <p className="text-[15px]">
                {L.kind === 'provider' ? 'Provider' : 'Prepared for'}: <b>{party?.name ?? 'All walk-in customers'}</b>
              </p>
            </div>
            <dl className="grid grid-cols-[auto_auto] gap-x-4 text-sm">
              <dt className="text-neutral-500">Valid</dt>
              <dd className="font-semibold">
                {L.from} to {L.to}
              </dd>
              <dt className="text-neutral-500">Payment</dt>
              <dd className="font-semibold">{termsLabel(L.terms)}</dd>
              <dt className="text-neutral-500">Currency</dt>
              <dd className="font-semibold">AED, excl. {s.vat}% VAT</dd>
            </dl>
          </header>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[14px]">
              <thead>
                <tr className="border-b-2 border-neutral-900 text-left">
                  <th className="py-1.5 pr-3">Vehicle class</th>
                  <th className="py-1.5 pr-3 text-right">Call-out</th>
                  <th className="py-1.5 pr-3 text-right">Incl. km</th>
                  <th className="py-1.5 pr-3 text-right">Per extra km</th>
                  <th className="py-1.5 text-right">Waiting / h</th>
                </tr>
              </thead>
              <tbody>
                {CLASSES.filter((c) => L.rates[c.id]?.on).map((c) => {
                  const r = L.rates[c.id]
                  return (
                    <tr key={c.id} className="border-b border-neutral-200">
                      <td className="py-1.5 pr-3">{c.name}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{fmt(r.base * k)}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{r.incl}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{fmt(r.km * k, 2)}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmt(r.wait * k)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {L.basis === 'zone' && (
            <div className="grid gap-2">
              <h4 className="font-heading text-xl font-bold">Zone-to-zone prices · {CLASS_NAME[cls]}</h4>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b-2 border-neutral-900">
                      <th className="py-1 pr-2 text-left">From \ To</th>
                      {ZONES.map((z) => (
                        <th key={z.id} className="px-1 py-1 text-right">
                          {z.id}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ZONES.map((a) => (
                      <tr key={a.id} className="border-b border-neutral-200">
                        <th className="py-1 pr-2 text-left">{a.id}</th>
                        {ZONES.map((b) => {
                          const cp = cellPrice(d, L, cls, a.id, b.id)
                          return (
                            <td key={b.id} className={`px-1 py-1 text-right tabular-nums ${cp.overridden ? 'font-bold' : ''} ${a.id === b.id ? 'bg-[#fff4cc]' : ''}`}>
                              {fmt(cp.value)}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[13px] text-neutral-500">{ZONES.map((z) => `${z.id} ${z.name}`).join(' · ')}</p>
            </div>
          )}

          <ul className="grid list-disc gap-1 pl-5 text-[14px]">
            <li>
              Night 22:00–06:00 +{s.night}%, weekend and public holidays +{s.weekend}%, priority response +{s.urgent}%.
            </li>
            <li>Salik and Darb tolls charged at cost. Waiting starts 30 minutes after arrival.</li>
            {L.bd ? (
              <li>
                Fuel clause: prices assume diesel at AED {L.bd.toFixed(2)}/L and move with {L.share}% of the change when the official price moves more than {L.clause}%.
                {fa.on ? ` Current adjustment ${fa.ch > 0 ? '+' : ''}${fmt(fa.ch * L.share, 1)}%.` : ''}
              </li>
            ) : null}
            {L.notes ? <li>{L.notes}</li> : null}
          </ul>
        </div>
      </article>
    </div>
  )
}
