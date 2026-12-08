import { BadgeCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { SERVICE } from '@/domain/catalog'
import { fuelAdj, round, zoneKey, type QuoteResult } from '@/domain/pricing'
import { aed, fmt, signed } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useData, useUpdate } from '@/store/studio'

function Row({ label, value, strong, muted }: { label: string; value: number; strong?: boolean; muted?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-4 py-1 text-[15px]', strong && 'font-semibold', muted && 'text-muted-foreground')}>
      <span>{label}</span>
      <span className="tabular-nums whitespace-nowrap">{fmt(value, 2)}</span>
    </div>
  )
}

export function Economics({ q }: { q: QuoteResult }) {
  const d = useData()
  const update = useUpdate()
  const j = d.job
  const target = d.settings.target
  const tone = q.mpct >= target ? 'bg-good' : q.mpct >= target * 0.5 ? 'bg-brand' : 'bg-destructive'

  // Price that would hit the target margin, accounting for % commissions.
  const pctComm = q.ref?.model === 'pct' ? q.ref.rate / 100 : 0
  const fixComm = q.ref?.model === 'fixed' ? q.ref.rate : 0
  const need = (q.cost.total + fixComm) / Math.max(0.05, 1 - target / 100 - pctComm)
  const plain = SERVICE[j.svc].id === 'flat' && !j.night && !j.weekend && !j.urgent && !j.wait && !j.basement
  const canAgree = q.list.kind === 'client' && q.list.basis === 'zone' && plain
  const fa = fuelAdj(d, q.list)
  const cellTarget = round(need / (1 + (fa.on ? (q.list.share / 100) * fa.ch : 0)), q.list.round || 5)

  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="font-heading text-xl font-bold">Job economics</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-1">
        <Row label="Revenue before VAT and tolls" value={q.price.net} strong />
        <div className="divide-y divide-dashed">
          {q.cost.lines.map(([l, v], i) => (
            <Row key={i} label={l} value={-v} muted />
          ))}
          {q.comm ? <Row label={`Referral: ${q.ref!.name}`} value={-q.comm} muted /> : null}
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-3">
          <span className="font-semibold">Gross margin</span>
          <span className="font-heading text-3xl font-bold tabular-nums whitespace-nowrap">
            {aed(q.margin)} <span className="text-muted-foreground text-xl">{fmt(q.mpct, 1)}%</span>
          </span>
        </div>
        <div className="bg-muted relative mt-1 h-3 rounded-full" role="meter" aria-valuenow={Math.round(q.mpct)} aria-valuemin={0} aria-valuemax={60} aria-label="Margin">
          <div className={cn('absolute inset-y-0 left-0 rounded-full', tone)} style={{ width: `${Math.max(0, Math.min(100, (q.mpct / 60) * 100))}%` }} />
          <div className="bg-foreground absolute -inset-y-1 w-0.5" style={{ left: `${(target / 60) * 100}%` }} title={`Target ${target}%`} />
        </div>
        <p className="text-muted-foreground mt-1 text-sm">
          Target {target}% margin needs about <b className="text-foreground">{aed(need)}</b> before VAT ({signed(need - q.price.net)} vs this quote).
        </p>
        {canAgree && Math.abs(cellTarget - q.price.net) >= 5 && (
          <Button
            variant="outline"
            size="sm"
            className="mt-2 h-auto justify-start py-2 text-left whitespace-normal"
            onClick={() => {
              update((x) => {
                const L = x.lists.find((l) => l.id === q.list.id)!
                const m = (L.ov[j.cls] ??= {})
                m[zoneKey(q.c.zf, q.c.zt)] = cellTarget
                if (x.ui.mirror) m[zoneKey(q.c.zt, q.c.zf)] = cellTarget
              })
              toast.success(`${q.list.name}: ${q.c.zf} → ${q.c.zt} set to ${aed(cellTarget)}`)
            }}
          >
            <BadgeCheck /> Set {q.c.zf} → {q.c.zt} on {q.list.name} to {aed(cellTarget)}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

export function MarketCheck({ q }: { q: QuoteResult }) {
  const { lo, hi, med } = q.market
  const net = q.price.net
  const floor = q.cost.total + q.comm
  const min = Math.min(lo, net, floor) * 0.88
  const max = Math.max(hi, net, floor) * 1.08
  const at = (v: number) => ((v - min) / (max - min)) * 100
  const diff = ((net - med) / med) * 100
  const verdict =
    net < lo
      ? `Below the market range. Room to raise to at least ${aed(lo)}.`
      : net > hi
        ? `Above the market range. Expect pushback above ${aed(hi)}.`
        : `${fmt(Math.abs(diff), 0)}% ${diff < 0 ? 'below' : 'above'} the market median of ${aed(med)}.`
  const anchor = (p: number) => (p < 18 ? 'translate-x-0' : p > 82 ? '-translate-x-full' : '-translate-x-1/2')

  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="font-heading text-xl font-bold">Market check</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-[15px] font-medium">{verdict}</p>
        <div className="relative mt-4 h-24" aria-hidden>
          <div className="bg-sign/20 absolute top-9 h-4 rounded-full" style={{ left: `${at(lo)}%`, width: `${at(hi) - at(lo)}%` }} />
          <div className="bg-sign absolute top-8 h-6 w-0.5" style={{ left: `${at(med)}%` }} />
          <div className="absolute top-6 h-10 w-1 -translate-x-1/2 rounded bg-foreground" style={{ left: `${at(net)}%` }} />
          <span className={cn('absolute top-0 text-sm font-bold whitespace-nowrap', anchor(at(net)))} style={{ left: `${at(net)}%` }}>
            This quote {aed(net)}
          </span>
          <div className="bg-destructive absolute top-8 h-6 w-0.5" style={{ left: `${at(floor)}%` }} />
          <span className={cn('text-destructive absolute top-[66px] text-sm font-semibold whitespace-nowrap', anchor(at(floor)))} style={{ left: `${at(floor)}%` }}>
            Cost floor {aed(floor)}
          </span>
        </div>
        <p className="text-muted-foreground text-sm">
          Market about {aed(lo)} to {aed(hi)} for this class, distance and conditions. Reference ranges live under Fuel & market.
        </p>
      </CardContent>
    </Card>
  )
}
