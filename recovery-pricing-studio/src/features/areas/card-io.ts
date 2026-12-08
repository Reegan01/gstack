import type { Cell, Row } from 'write-excel-file/browser'
import { describeRule, type CoverRow } from '@/domain/area-rates'
import { NODE, nodeLabel } from '@/domain/gazetteer'
import type { AreaCard } from '@/domain/types'

const HEAD = { fontWeight: 'bold', backgroundColor: '#EEEEEE', borderStyle: 'thin', borderColor: '#999999', wrap: true } as const
const h = (value: string): Cell => ({ value, ...HEAD })
const t = (value: string | null | undefined): Cell => (value ? { value, type: String } : null)
const n = (value: number | null | undefined, format = '#,##0'): Cell => (value == null ? null : { value, type: Number, format })
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/**
 * The pairs a card has no price of its own for, as a sheet to send the provider. They fill
 * "Your price"; the file imports straight back.
 */
export async function missingXlsx(card: AreaCard, rows: CoverRow[], company: string): Promise<{ name: string; blob: Blob }> {
  const data: Row[] = [
    [{ value: `${company}: prices we still need`, fontWeight: 'bold', fontSize: 14 }],
    [t(`${card.name}. Fill "Your price" (AED per job${card.symmetric ? ', same price both directions' : ''}) and send the file back. Our estimate is only a guide.`)],
    [],
    ['From', 'To', 'To emirate', 'Distance km', 'Covered today by', 'Our estimate AED', 'Your price AED'].map(h),
    ...rows.map((r) => [
      t(NODE[r.from].name), t(NODE[r.to].name), t(NODE[r.to].emirate), n(Math.round(r.km)),
      t(r.status === 'broader' && r.rule ? `${describeRule(r.rule, card.symmetric)} (${r.rule.price})` : ''),
      n(r.status === 'estimate' ? r.price : null), null,
    ]),
  ]
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const blob = await writeXlsxFile([{ data, sheet: 'Missing prices', columns: [26, 30, 16, 11, 34, 16, 16].map((width) => ({ width })) }] as never, { fontFamily: 'Calibri', fontSize: 11 } as never).toBlob()
  return { name: `${slug(card.name)}-missing-prices.xlsx`, blob }
}

export function missingCsv(card: AreaCard, rows: CoverRow[]): { name: string; text: string } {
  const q = (v: string | number | null) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  const lines = [['From', 'To', 'To emirate', 'Distance km', 'Our estimate AED', 'Your price AED'].join(',')]
  for (const r of rows) lines.push([NODE[r.from].name, NODE[r.to].name, NODE[r.to].emirate, Math.round(r.km), r.status === 'estimate' ? r.price : '', ''].map(q).join(','))
  return { name: `${slug(card.name)}-missing-prices.csv`, text: lines.join('\n') }
}

export async function cardXlsx(card: AreaCard): Promise<{ name: string; blob: Blob }> {
  const data: Row[] = [
    [{ value: card.name, fontWeight: 'bold', fontSize: 14 }],
    [t(`${card.base ? `Base: ${nodeLabel(card.base)} · ` : ''}${card.symmetric ? 'Same price both directions' : 'Direction matters'} · AED per job`)],
    [],
    ['From', 'From emirate', 'To', 'To emirate', 'Price AED', 'Original wording', 'Note'].map(h),
    ...card.rules.map((r) => [t(NODE[r.from].name), t(NODE[r.from].emirate), t(NODE[r.to].name), t(NODE[r.to].emirate), n(r.price), t(r.text), t(r.note)]),
  ]
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const blob = await writeXlsxFile([{ data, sheet: 'Rates', columns: [26, 14, 30, 14, 10, 40, 20].map((width) => ({ width })) }] as never, { fontFamily: 'Calibri', fontSize: 11 } as never).toBlob()
  return { name: `${slug(card.name)}.xlsx`, blob }
}
