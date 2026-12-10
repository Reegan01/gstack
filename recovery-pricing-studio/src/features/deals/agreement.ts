import type { Cell, Row } from 'write-excel-file/browser'
import { CLASS_NAME, SERVICE, emirateOf, termsLabel } from '@/domain/catalog'
import { activeRows, agreedPrice, agreementHash, agreementText, shortHash } from '@/domain/negotiation'
import type { DealPacket } from '@/domain/types'

const esc = (s: string | number | null | undefined) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const money = (n: number) => n.toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const when = (iso: string) => (iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '')

export const scheduleRows = (d: DealPacket) =>
  activeRows(d)
    .map((r) => ({ r, price: agreedPrice(r) }))
    .sort((a, b) => a.r.ref.localeCompare(b.r.ref))

/**
 * Self-contained, printable agreement: parties, terms, the agreed schedule of rates, the negotiation
 * record and both electronic approvals, then blank signature and stamp blocks for the physical copy.
 */
export async function agreementHtml(d: DealPacket): Promise<string> {
  const hash = await agreementHash(d)
  const rows = scheduleRows(d)
  const vat = d.terms.vat / 100
  const draft = d.status !== 'agreed'
  const party = (title: string, name: string, trn: string, extra: string) => `
    <div class="party"><h3>${title}</h3><p><b>${esc(name)}</b></p>${trn ? `<p>TRN ${esc(trn)}</p>` : ''}${extra ? `<p>${esc(extra)}</p>` : ''}</div>`
  const sign = (title: string, name: string) => `
    <div class="sign"><h3>${title}: ${esc(name)}</h3>
      <dl><dt>Name</dt><dd></dd><dt>Position</dt><dd></dd><dt>Signature</dt><dd class="tall"></dd><dt>Date</dt><dd></dd></dl>
      <div class="stamp">Company stamp</div></div>`
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(d.title)}: rate agreement</title>
<style>
  *{box-sizing:border-box} body{font:13px/1.45 system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#111;margin:0;padding:32px;max-width:960px;margin-inline:auto}
  h1{font-size:22px;margin:0 0 4px} h2{font-size:15px;margin:28px 0 8px;border-bottom:1px solid #999;padding-bottom:4px} h3{font-size:13px;margin:0 0 6px}
  p{margin:2px 0} .muted{color:#555} .parties,.signs{display:grid;grid-template-columns:1fr 1fr;gap:24px}
  table{width:100%;border-collapse:collapse;font-size:12px} th,td{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}
  th{background:#eee} td.n,th.n{text-align:right;font-variant-numeric:tabular-nums} ol{padding-left:18px;margin:4px 0}
  .fp{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px;word-break:break-all}
  .draft{border:2px solid #b00;color:#b00;padding:8px 12px;font-weight:600;margin:12px 0}
  .sign dl{display:grid;grid-template-columns:90px 1fr;gap:10px 8px;margin:8px 0} .sign dt{color:#555} .sign dd{margin:0;border-bottom:1px solid #333;min-height:22px} .sign dd.tall{min-height:48px}
  .stamp{border:1px dashed #888;height:90px;display:grid;place-items:center;color:#888;font-size:11px}
  .actions{margin:0 0 16px} @media print{.actions{display:none} body{padding:0} h2{break-after:avoid} tr,.sign{break-inside:avoid}}
</style></head><body>
<div class="actions"><button onclick="print()">Print</button></div>
<h1>${esc(d.title)}</h1>
<p class="muted">Vehicle recovery rate agreement · reference ${esc(d.id.slice(0, 8).toUpperCase())} · valid ${esc(d.from)} to ${esc(d.to)}</p>
${draft ? '<p class="draft">DRAFT: not yet approved by both parties. Prices marked “open” are still under negotiation.</p>' : ''}
<h2>1. Parties</h2>
<div class="parties">${party('Service provider', d.company.name, d.company.trn, [d.company.contact, d.company.website].filter(Boolean).join(' · '))}${party('Client', d.client.name, d.client.trn, d.client.addr?.name ?? '')}</div>
<h2>2. Terms</h2>
<ol>
  <li>The rates in the schedule below apply to recovery jobs on the listed routes from ${esc(d.from)} to ${esc(d.to)}.</li>
  <li>Rates are in UAE dirhams (AED) per job, excluding VAT. VAT at ${esc(d.terms.vat)}% is added on each invoice.</li>
  <li>${d.terms.tollsAtCost ? 'Road tolls (Salik, Darb) are charged at cost on top of the rates.' : 'Road tolls are included in the rates.'}</li>
  <li>Payment terms: ${esc(termsLabel(d.terms.payDays))}.</li>
  <li>Jobs on routes not listed here are quoted separately. Monthly job counts are the client's estimates, not a commitment.</li>
</ol>
<h2>3. Schedule of rates</h2>
<table><thead><tr><th>Ref</th><th>From</th><th>To</th><th>Vehicle</th><th>Service</th><th class="n">Est. jobs / month</th><th class="n">Rate AED excl. VAT</th><th class="n">Rate AED incl. VAT</th></tr></thead><tbody>
${rows
  .map(
    ({ r, price }) => `<tr><td>${esc(r.ref)}</td><td>${esc(r.from.name)}<br><span class="muted">${esc(emirateOf(r.from))}</span></td><td>${esc(r.to.name)}<br><span class="muted">${esc(emirateOf(r.to))}</span></td><td>${esc(CLASS_NAME[r.cls])}</td><td>${esc(SERVICE[r.svc].name)}</td><td class="n">${esc(r.jobs || '')}</td><td class="n"><b>${price == null ? 'open' : money(price)}</b></td><td class="n">${price == null ? '' : money(price * (1 + vat))}</td></tr>`,
  )
  .join('\n')}
</tbody></table>
<p class="muted">${rows.length} route(s).${d.rows.length > rows.length ? ` ${d.rows.length - rows.length} route(s) were withdrawn during the negotiation and are not part of this agreement.` : ''}</p>
<h2>4. Negotiation record</h2>
<table><thead><tr><th>Round</th><th>By</th><th>Date</th><th class="n">Added</th><th class="n">Agreed</th><th class="n">Countered</th><th class="n">Withdrawn</th></tr></thead><tbody>
${d.rounds.map((r) => `<tr><td>${r.n}</td><td>${r.by === 'company' ? esc(d.company.name) : esc(d.client.name)}</td><td>${esc(when(r.at))}</td><td class="n">${r.added}</td><td class="n">${r.agreed}</td><td class="n">${r.countered}</td><td class="n">${r.removed}</td></tr>`).join('\n')}
</tbody></table>
<h2>5. Electronic approval</h2>
${
  d.consents.length
    ? `<table><thead><tr><th>Party</th><th>Approved by</th><th>Position</th><th>Contact</th><th>Date</th><th>Fingerprint</th></tr></thead><tbody>
${d.consents.map((c) => `<tr><td>${c.party === 'company' ? esc(d.company.name) : esc(d.client.name)}</td><td>${esc(c.name)}</td><td>${esc(c.role)}</td><td>${esc(c.contact)}</td><td>${esc(when(c.at))}</td><td class="fp">${esc(shortHash(c.hash))}${c.hash === hash ? '' : ' (does not match)'}</td></tr>`).join('\n')}
</tbody></table>`
    : '<p class="muted">Not yet approved.</p>'
}
<p>Schedule fingerprint (SHA-256): <span class="fp">${hash}</span></p>
<p class="muted">The fingerprint is computed from the parties, validity, terms and every route with its rate. Any change to them gives a different fingerprint, so this printout can be checked against either party's copy.</p>
<h2>6. Signatures</h2>
<p class="muted">Both parties confirm the schedule above by signing and stamping below.</p>
<div class="signs">${sign('For the service provider', d.company.name)}${sign('For the client', d.client.name)}</div>
</body></html>`
}

const HEAD = { fontWeight: 'bold', backgroundColor: '#EEEEEE', borderStyle: 'thin', borderColor: '#999999', wrap: true } as const
const h = (value: string): Cell => ({ value, ...HEAD })
const t = (value: string | null | undefined): Cell => (value ? { value, type: String } : null)
const n = (value: number | null | undefined, format = '#,##0.00'): Cell => (value == null ? null : { value, type: Number, format })

/** The schedule of rates as an Excel annex. */
export async function scheduleXlsx(d: DealPacket): Promise<Blob> {
  const hash = await agreementHash(d)
  const vat = d.terms.vat / 100
  const data: Row[] = [
    [{ value: `${d.title}: schedule of rates`, fontWeight: 'bold', fontSize: 14 }],
    [t(`${d.company.name} and ${d.client.name} · valid ${d.from} to ${d.to} · AED per job, excl. ${d.terms.vat}% VAT`)],
    [t(`Status: ${d.status === 'agreed' ? 'approved by both parties' : 'draft'} · fingerprint ${hash}`)],
    [],
    ['Ref', 'From', 'From emirate', 'To', 'To emirate', 'Vehicle', 'Service', 'Est. jobs / month', 'Rate AED excl. VAT', 'Rate AED incl. VAT'].map(h),
    ...scheduleRows(d).map(({ r, price }) => [
      t(r.ref), t(r.from.name), t(emirateOf(r.from)), t(r.to.name), t(emirateOf(r.to)), t(CLASS_NAME[r.cls]), t(SERVICE[r.svc].name),
      n(r.jobs || null, '0'), n(price), n(price == null ? null : price * (1 + vat)),
    ]),
  ]
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  return writeXlsxFile([{ data, sheet: 'Schedule', columns: [6, 30, 14, 30, 14, 18, 18, 10, 14, 14].map((width) => ({ width })) }] as never, { fontFamily: 'Calibri', fontSize: 11 } as never).toBlob()
}

export { agreementText }
