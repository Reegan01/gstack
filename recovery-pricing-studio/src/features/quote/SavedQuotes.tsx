import * as React from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { SimpleSelect } from '@/components/field'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CLASSES } from '@/domain/catalog'
import type { QuoteStatus } from '@/domain/types'
import { aed, fmt } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useData, useUpdate } from '@/store/studio'

const SHORT = Object.fromEntries(CLASSES.map((c) => [c.id, c.short]))

export function SavedQuotes() {
  const d = useData()
  const update = useUpdate()
  const [q, setQ] = React.useState('')
  const rows = d.quotes.filter((x) => !q || `${x.ref} ${x.billName} ${x.route}`.toLowerCase().includes(q.toLowerCase()))
  const won = d.quotes.filter((x) => x.status === 'Won')
  const lost = d.quotes.filter((x) => x.status === 'Lost')
  const winRate = won.length + lost.length ? (won.length / (won.length + lost.length)) * 100 : 0
  const wonNet = won.reduce((a, x) => a + x.net, 0)
  const wonMargin = won.reduce((a, x) => a + x.margin, 0)

  const stats = [
    ['Quotes', fmt(d.quotes.length)],
    ['Win rate', `${fmt(winRate)}%`],
    ['Won revenue', aed(wonNet)],
    ['Won margin', wonNet ? `${fmt((wonMargin / wonNet) * 100, 1)}%` : '—'],
  ]

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading text-xl font-bold">Saved quotes</CardTitle>
        <CardAction>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search quotes" aria-label="Search quotes" className="h-9 w-44" />
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-3">
          {stats.map(([k, v]) => (
            <div key={k} className="border-l-4 border-brand pl-3">
              <dt className="text-muted-foreground text-sm">{k}</dt>
              <dd className="font-heading text-2xl font-bold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="overflow-x-auto">
          <Table className="text-[14px]">
            <TableHeader>
              <TableRow>
                <TableHead>Ref</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Bill to</TableHead>
                <TableHead>Route</TableHead>
                <TableHead>Vehicle</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Margin</TableHead>
                <TableHead>Status</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((x) => {
                const i = d.quotes.indexOf(x)
                const m = x.net ? (x.margin / x.net) * 100 : 0
                return (
                  <TableRow key={x.ref + i}>
                    <TableCell className="font-medium whitespace-nowrap">{x.ref}</TableCell>
                    <TableCell className="whitespace-nowrap">{x.date}</TableCell>
                    <TableCell className="max-w-40 truncate">{x.billName}</TableCell>
                    <TableCell className="max-w-64 truncate" title={x.route}>
                      {x.route}
                    </TableCell>
                    <TableCell>{SHORT[x.cls]}</TableCell>
                    <TableCell className="text-right whitespace-nowrap tabular-nums">{fmt(x.total, 2)}</TableCell>
                    <TableCell className={cn('text-right tabular-nums', m < d.settings.target * 0.5 && 'text-destructive')}>{fmt(m, 1)}%</TableCell>
                    <TableCell className="min-w-28">
                      <SimpleSelect<QuoteStatus>
                        aria-label={`Status of ${x.ref}`}
                        value={x.status}
                        className="h-8"
                        onChange={(v) => update((s) => void (s.quotes[i].status = v))}
                        options={(['Quoted', 'Won', 'Lost'] as const).map((v) => ({ value: v, label: v }))}
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Load ${x.ref} into the quote form`}
                        title="Load into form"
                        onClick={() => {
                          update((s) => void (s.job = structuredClone(x.job)))
                          window.scrollTo({ top: 0, behavior: 'smooth' })
                          toast(`Loaded ${x.ref}`)
                        }}
                      >
                        <RotateCcw />
                      </Button>
                      <Button variant="ghost" size="icon" aria-label={`Delete ${x.ref}`} title="Delete" onClick={() => update((s) => void s.quotes.splice(i, 1))}>
                        <Trash2 />
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
              {!rows.length && (
                <TableRow>
                  <TableCell colSpan={9} className="text-muted-foreground py-6 text-center">
                    No saved quotes match.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}
