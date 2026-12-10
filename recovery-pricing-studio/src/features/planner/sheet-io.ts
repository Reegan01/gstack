/** Excel / CSV exchange for route price lists: template out, filled list in, proposal and costing out. */
import type { Cell, Row, Sheet } from 'write-excel-file/browser'
import { CLASSES, CLASS_NAME, SERVICE, SERVICES, termsLabel } from '@/domain/catalog'
import { EMIRATES } from '@/domain/catalog'
import { WHY_LABEL } from '@/domain/optimizer'
import { bandRange, pairLabel, parseCsv, rowPrice, toCsv } from '@/domain/planner'
import type { RouteSheet, StudioData } from '@/domain/types'

const HEAD = { fontWeight: 'bold', backgroundColor: '#FFC20E', borderStyle: 'thin', borderColor: '#111418', wrap: true } as const
const h = (value: string): Cell => ({ value, ...HEAD })
const n = (value: number | null | undefined, format = '#,##0.00'): Cell => (value == null ? null : { value, type: Number, format })
const pct = (value: number | null | undefined): Cell => (value == null ? null : { value, type: Number, format: '0.0%' })
const t = (value: string | null | undefined): Cell => (value ? { value, type: String } : null)

export const TEMPLATE_COLUMNS = [
  'Ref', 'From', 'To', 'Vehicle class', 'Service', 'Your current price AED (excl. VAT)', 'Jobs per month',
  'From coordinates (optional)', 'To coordinates (optional)', 'Notes',
]

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const client = (d: StudioData, sh: RouteSheet) => d.clients.find((c) => c.id === sh.client)

async function xlsx(sheets: Sheet<Blob>[]): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  return writeXlsxFile(sheets, { fontFamily: 'Calibri', fontSize: 11 } as never).toBlob()
}

function templateRows(sh: RouteSheet): (string | number)[][] {
  return sh.rows.map((r) => [
    r.ref, r.from?.name ?? r.fromText, r.to?.name ?? r.toText, CLASS_NAME[r.cls], SERVICE[r.svc].name,
    typeof r.current === 'number' ? r.current : '', r.jobs || '',
    r.from ? `${r.from.lat.toFixed(5)}, ${r.from.lng.toFixed(5)}` : '', r.to ? `${r.to.lat.toFixed(5)}, ${r.to.lng.toFixed(5)}` : '', r.notes,
  ])
}

const HOW_TO = (d: StudioData, sh: RouteSheet) => [
  `${d.settings.company}: route price list for ${client(d, sh)?.name ?? 'your company'}`,
  '',
  'How to fill this file',
  '1. One row per route you use us for. Keep the Ref of any route we listed; add new routes at the bottom with no Ref.',
  '2. From / To: area, landmark or address anywhere in the UAE, any emirate. Coordinates (25.2048, 55.2708) or a Google Maps link are even better.',
  client(d, sh)?.addr
    ? `   Leave From or To blank, or write "our office", for your company address on file: ${client(d, sh)!.addr!.name}, ${client(d, sh)!.addr!.area}.`
    : '   Write "our office" for your company address and tell us where it is.',
  `3. Vehicle class: one of ${CLASSES.map((c) => c.name).join(', ')}.`,
  `4. Service: ${SERVICES.filter((s) => s.tow).map((s) => s.name).join(', ')}. Leave blank for a flatbed tow.`,
  '5. Your current price: what you pay per job today, in AED excluding VAT and tolls.',
  '6. Jobs per month: your typical volume on that route, so we can size the proposal.',
  '7. Save as .xlsx or .csv and send it back. Please do not rename or reorder the columns.',
]

export async function templateXlsx(d: StudioData, sh: RouteSheet): Promise<{ name: string; blob: Blob }> {
  const data: Row[] = [TEMPLATE_COLUMNS.map(h), ...templateRows(sh).map((r) => r.map((v, i) => (i === 5 || i === 6 ? n(typeof v === 'number' ? v : null, i === 6 ? '0' : '#,##0.00') : t(String(v)))))]
  // Blank rows ready for new routes
  for (let i = 0; i < 15; i++) data.push(TEMPLATE_COLUMNS.map(() => null))
  const blob = await xlsx([
    { sheet: 'Price list', data, stickyRowsCount: 1, columns: [8, 30, 30, 22, 22, 18, 12, 22, 22, 30].map((width) => ({ width })) },
    { sheet: 'How to fill', data: HOW_TO(d, sh).map((line, i) => [i === 0 || i === 2 ? { value: line, fontWeight: 'bold' } : t(line)]), columns: [{ width: 110 }] },
    { sheet: 'Vehicle classes', data: [[h('Vehicle class'), h('Examples')], ...CLASSES.map((c) => [t(c.name), t(EXAMPLES[c.id])])], columns: [{ width: 26 }, { width: 60 }] },
  ])
  return { name: `${slug(client(d, sh)?.name ?? sh.name)}-price-list-template.xlsx`, blob }
}

const EXAMPLES: Record<string, string> = {
  car: 'Corolla, Sunny, Yaris, Civic, Accent',
  suv: 'Land Cruiser, Patrol, Pajero, X5, Tucson',
  lux: 'Lamborghini, Ferrari, Rolls-Royce, lowered cars',
  moto: 'Motorbikes and scooters',
  lcv: 'Hiace, Urvan, Hilux, Canter up to 3.5 t',
  hvy: 'Trucks, buses, trailers over 3.5 t',
}

export function templateCsv(sh: RouteSheet) {
  return toCsv([TEMPLATE_COLUMNS, ...templateRows(sh)])
}

/** Reads a filled template (.xlsx or .csv) into a table of cells. */
export async function readTable(file: File): Promise<(string | number | boolean | Date | null)[][]> {
  if (/\.(csv|txt)$/i.test(file.name) || file.type === 'text/csv') return parseCsv(await file.text())
  const { default: readXlsxFile } = await import('read-excel-file/browser')
  const sheets = await readXlsxFile(file)
  const pick = sheets.find((s) => /price list/i.test(s.sheet)) ?? sheets[0]
  return pick?.data ?? []
}

/* ---------- Client proposal ---------- */

const emOrder = (e: string) => EMIRATES.indexOf(e as (typeof EMIRATES)[number])

/** Priced rows, grouped by emirate pair (within-emirate first), then by tow distance. */
export function proposalRows(d: StudioData, sh: RouteSheet) {
  return sh.rows
    .flatMap((r) => {
      const p = rowPrice(d, sh, r)
      return p ? [{ r, p }] : []
    })
    .sort((a, b) => emOrder(a.p.fromEm) - emOrder(b.p.fromEm) || Number(a.p.inter) - Number(b.p.inter) || emOrder(a.p.toEm) - emOrder(b.p.toEm) || a.p.km - b.p.km)
}

export function termsLines(sh: RouteSheet): string[] {
  if (sh.mode === 'margin') return ["Each route is priced from its road distance, today's official diesel price and our operating costs"]
  const capped = sh.mode === 'optimise'
  const bands = [...sh.bands].sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity))
  return [
    ...bands.map((b) => `${b.label} (${bandRange(sh, b)}): ${capped ? 'at most ' : ''}+${b.pct}%`),
    ...(sh.cross ? [`Routes between two emirates: ${capped ? 'up to ' : ''}a further +${sh.cross}%`] : []),
  ]
}

export async function proposalXlsx(d: StudioData, sh: RouteSheet): Promise<{ name: string; blob: Blob }> {
  const c = client(d, sh)
  const rows = proposalRows(d, sh)
  const data: Row[] = [
    [{ value: `${d.settings.company}: proposed price list`, fontWeight: 'bold', fontSize: 14 }],
    ...(d.settings.website ? [[t(d.settings.website)]] : []),
    [t(`Prepared for: ${c?.name ?? '—'}${c?.trn ? ` (TRN ${c.trn})` : ''}`)],
    [t(`Valid ${sh.from} to ${sh.to} · ${c ? termsLabel(c.terms) : 'Cash on job'} · AED excluding ${d.settings.vat}% VAT; Salik / Darb tolls at cost`)],
    [],
    ['Ref', 'Emirates', 'From', 'To', 'Vehicle class', 'Service', 'Distance km', 'Current price AED', 'Proposed price AED', 'Change'].map(h),
    ...rows.map(({ r, p }) => [
      t(r.ref), t(pairLabel(p)), t(r.from!.name), t(r.to!.name), t(CLASS_NAME[r.cls]), t(SERVICE[r.svc].name),
      n(Math.round(p.km), '0'), n(p.current), { value: p.proposed, type: Number, format: '#,##0.00', fontWeight: 'bold' } as Cell, pct(p.change),
    ]),
    [],
    [{ value: 'How prices change', fontWeight: 'bold' }],
    ...termsLines(sh).map((l) => [t(l)]),
    [t('Routes without a current price are quoted from our costs at today\'s official diesel price.')],
  ]
  const blob = await xlsx([{ sheet: 'Proposed prices', data, stickyRowsCount: 5, columns: [8, 24, 30, 30, 22, 20, 12, 16, 18, 10].map((width) => ({ width })) }])
  return { name: `${slug(c?.name ?? sh.name)}-proposed-prices-${sh.from.slice(0, 4)}.xlsx`, blob }
}

export function proposalCsv(d: StudioData, sh: RouteSheet) {
  return toCsv([
    ['Ref', 'Emirates', 'From', 'To', 'Vehicle class', 'Service', 'Distance km', 'Current price AED', 'Proposed price AED', 'Change %'],
    ...proposalRows(d, sh).map(({ r, p }) => [
      r.ref, pairLabel(p), r.from!.name, r.to!.name, CLASS_NAME[r.cls], SERVICE[r.svc].name, Math.round(p.km),
      p.current ?? '', p.proposed, p.change == null ? '' : (p.change * 100).toFixed(1),
    ]),
  ])
}

/* ---------- Internal costing ---------- */

export async function costingXlsx(d: StudioData, sh: RouteSheet): Promise<{ name: string; blob: Blob }> {
  const head = [
    'Ref', 'Emirates', 'From', 'To', 'Vehicle', 'Run by', 'Jobs / month', 'Loaded km', 'Empty km', 'Diesel L', 'Diesel AED', 'Crew AED', 'Wear AED', 'Overhead AED',
    'Backhaul', 'Cost AED', 'Market AED', 'Current AED', 'Band', 'Increase %', 'Proposed AED', 'Change', 'Profit now AED', 'Profit new AED', 'Margin new', 'Keeps route', 'Expected profit / month', 'Price set by',
  ]
  const data: Row[] = [
    [{ value: `${sh.name}: internal costing (do not send)`, fontWeight: 'bold', fontSize: 14 }],
    [t(`Diesel AED ${d.settings.diesel.toFixed(2)}/L · target margin ${d.settings.target}% · floor ${sh.floor}% · return leg ${sh.returnLeg ? 'costed' : 'not costed'} · between emirates +${sh.cross}%`)],
    [],
    head.map(h),
    ...proposalRows(d, sh).map(({ r, p }) => [
      t(r.ref), t(pairLabel(p)), t(r.from!.name), t(r.to!.name), t(CLASS_NAME[r.cls]), t(p.partner ? `${p.partner.name} (agreed price)` : 'Own fleet'), n(r.jobs, '0'), n(p.km, '0'), n(p.dead + p.ret, '0'),
      n(p.litres, '0.0'), n(p.fuel), n(p.crew), n(p.wear), n(p.oh + p.handling), pct(p.backhaul), n(p.cost), n(p.market), n(p.current), t(p.band.label), n(p.pctUp, '0.0'),
      n(p.proposed), pct(p.change), n(p.profitNow), n(p.profitNew), pct(p.marginNew / 100), pct(p.keep), n(p.expProfit), t(p.why ? WHY_LABEL[p.why] : p.reason),
    ]),
  ]
  const blob = await xlsx([{ sheet: 'Costing', data, stickyRowsCount: 4, columns: head.map((_, i) => ({ width: i === 0 ? 8 : i < 4 ? 26 : 13 })) }])
  return { name: `${slug(sh.name)}-costing.xlsx`, blob }
}
