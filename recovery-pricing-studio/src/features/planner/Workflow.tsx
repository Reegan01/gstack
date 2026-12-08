import * as React from 'react'
import { FileSpreadsheet, FileText, Loader2, Route, Search, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { nearestDepot } from '@/domain/geo'
import { importRows, type ImportResult } from '@/domain/planner'
import { saveFile } from '@/lib/format'
import { cn } from '@/lib/utils'
import { usePlaceTextSearch, useRouteBatch } from '@/maps/google-services'
import { useMaps } from '@/maps/maps'
import { uid } from '@/store/studio'
import { readTable, templateCsv, templateXlsx } from './sheet-io'
import { useSheet } from './use-sheet'

function Step({ n, title, children, className }: { n: number; title: string; children: React.ReactNode; className?: string }) {
  return (
    <li className={cn('grid content-start gap-2 rounded-lg border p-3', className)}>
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span className="bg-muted grid size-5 place-items-center rounded-full text-[11px]">{n}</span>
        {title}
      </h3>
      {children}
    </li>
  )
}

/** Template out → filled list in → distances & places → proposal. */
export function Workflow({ onProposal }: { onProposal: () => void }) {
  const { d, sh, edit } = useSheet()
  const maps = useMaps()
  const batch = useRouteBatch()
  const textSearch = usePlaceTextSearch()
  const [drag, setDrag] = React.useState(false)
  const [last, setLast] = React.useState<(ImportResult & { file: string }) | null>(null)
  const [measuring, setMeasuring] = React.useState<{ done: number; total: number } | null>(null)
  const [finding, setFinding] = React.useState(false)
  const input = React.useRef<HTMLInputElement>(null)
  if (!sh) return null

  const live = maps.state === 'ready'
  const own = sh.fleet === 'own'
  const toMeasure = sh.rows.filter((r) => r.from && r.to && !r.road)
  const unresolved = sh.rows.filter((r) => !r.from || !r.to)

  const onFile = async (file: File) => {
    try {
      const table = await readTable(file)
      let res: ImportResult | null = null
      edit((s, x) => void (res = importRows(x, s, table, () => uid('row'))))
      if (!res) return
      const r = res as ImportResult
      setLast({ ...r, file: file.name })
      toast.success(`${file.name}: ${r.updated} routes updated, ${r.added} added${r.merged ? `, ${r.merged} repeats merged` : ''}${r.unmatched ? `, ${r.unmatched} need a place` : ''}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read that file')
    }
  }

  const measure = async () => {
    const jobs = (toMeasure.length ? toMeasure : sh.rows.filter((r) => r.from && r.to)).map((r) => ({
      id: r.id, depot: nearestDepot(r.from!, d.depots), from: r.from!, to: r.to!,
    }))
    setMeasuring({ done: 0, total: jobs.length })
    let failed = 0
    try {
      await batch(jobs, (id, legs, done) => {
        if (legs) edit((s) => void (s.rows.find((r) => r.id === id)!.road = legs))
        else failed++
        setMeasuring({ done, total: jobs.length })
      })
      toast[failed ? 'warning' : 'success'](failed ? `${jobs.length - failed} measured, ${failed} had no driving route` : `${jobs.length} routes measured on Google roads`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Google routing failed')
    } finally {
      setMeasuring(null)
    }
  }

  const find = async () => {
    setFinding(true)
    let found = 0
    try {
      for (const r of unresolved) {
        for (const k of ['from', 'to'] as const) {
          const text = k === 'from' ? r.fromText : r.toText
          if (r[k] || !text) continue
          const loc = await textSearch(`${text}, UAE`)
          if (!loc) continue
          found++
          edit((s) => {
            const x = s.rows.find((y) => y.id === r.id)!
            x[k] = { ...loc, name: text }
            x[k === 'from' ? 'fromMatch' : 'toMatch'] = 'google'
            x.road = null
          })
        }
      }
      toast[found ? 'success' : 'warning'](found ? `${found} place(s) found on Google: check them in the table` : 'Google found none of them: pick them in the table')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Google search failed')
    } finally {
      setFinding(false)
    }
  }

  const template = async (kind: 'xlsx' | 'csv') => {
    try {
      if (kind === 'csv') await saveFile(`${sh.name.replace(/[^\w-]+/g, '-').toLowerCase()}-template.csv`, templateCsv(sh))
      else {
        const f = await templateXlsx(d, sh)
        await saveFile(f.name, f.blob)
      }
    } catch (e) {
      if ((e as { code?: string })?.code !== 'declined') toast.error('Could not save the template')
    }
  }

  return (
    <ol className="grid gap-3 @3xl:grid-cols-2 @6xl:grid-cols-4" aria-label="Price list workflow">
      <Step n={1} title="Send the client our template">
        <p className="text-muted-foreground text-[13px]">Prefilled with the routes on this sheet. They add prices, volumes and any missing routes.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => template('xlsx')}>
            <FileSpreadsheet /> Excel template
          </Button>
          <Button size="sm" variant="outline" onClick={() => template('csv')}>
            <FileText /> CSV
          </Button>
        </div>
      </Step>

      <Step n={2} title="Import their filled list">
        <div
          className={cn('grid place-items-center gap-1 rounded-md border border-dashed p-3 text-center text-[13px]', drag && 'border-sign bg-sign/5')}
          onDragOver={(e) => (e.preventDefault(), setDrag(true))}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            const f = e.dataTransfer.files[0]
            if (f) void onFile(f)
          }}
        >
          <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
            <Upload /> Choose .xlsx or .csv
          </Button>
          <span className="text-muted-foreground">or drop the file here</span>
          <input
            ref={input}
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            aria-label="Filled price list file"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void onFile(f)
              e.target.value = ''
            }}
          />
        </div>
        {last ? (
          <p className="text-muted-foreground text-[12px]">
            {last.file}: {last.updated} updated, {last.added} added{last.merged ? `, ${last.merged} repeated routes merged into the existing row` : ''}{last.unmatched ? `, ${last.unmatched} need a place` : ''}.
          </p>
        ) : (
          <p className="text-muted-foreground text-[12px]">Refs we sent are matched; new rows are added and located. A row that repeats a route (same areas either way, vehicle, service) updates it instead.</p>
        )}
      </Step>

      <Step n={3} title="Check places and distances">
        {unresolved.length ? (
          live ? (
            <Button size="sm" variant="outline" onClick={find} disabled={finding}>
              {finding ? <Loader2 className="animate-spin" /> : <Search />} Find {unresolved.length} unlocated on Google
            </Button>
          ) : (
            <p className="text-destructive text-[13px]">{unresolved.length} route(s) need a pickup or drop-off: click the red place in the table.</p>
          )
        ) : (
          <p className="text-[13px]">All routes located.</p>
        )}
        {live ? (
          measuring ? (
            <div className="grid gap-1">
              <Progress value={(measuring.done / Math.max(1, measuring.total)) * 100} aria-label="Measuring routes" />
              <span className="text-muted-foreground text-[12px]">
                {measuring.done} / {measuring.total} measured
              </span>
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={measure} disabled={!sh.rows.some((r) => r.from && r.to)}>
              <Route /> {toMeasure.length ? `Measure ${toMeasure.length} routes on Google roads` : 'Re-measure all routes'}
            </Button>
          )
        ) : (
          <p className="text-muted-foreground text-[12px]">Offline: road km are estimated (straight line × {d.settings.road}). Connect Google Maps for driven distances and tolls.</p>
        )}
        {!own && <p className="text-muted-foreground text-[12px]">Subcontracted: empty runs start at the provider's base.</p>}
      </Step>

      <Step n={4} title="Send the proposed price list">
        <p className="text-muted-foreground text-[13px]">
          {sh.mode === 'optimise'
            ? `Smart prices: best expected profit per route within the band caps${sh.opt.avgCap ? `, list average ≤ ${sh.opt.avgCap}%` : ''}, never below ${sh.floor}% margin.`
            : sh.mode === 'margin'
            ? `Every route priced from cost at ${sh.target}% expected margin.`
            : `Increases by distance band${sh.cross ? ` plus ${sh.cross}% between emirates` : ''}, never below ${sh.floor}% margin.`}
        </p>
        <Button size="sm" onClick={onProposal}>
          <FileSpreadsheet /> Review proposal
        </Button>
      </Step>
    </ol>
  )
}
