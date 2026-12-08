import * as React from 'react'
import { ChevronsUpDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { NODE, searchNodes, type NodeLevel } from '@/domain/gazetteer'
import { cn } from '@/lib/utils'

const LEVEL: Record<NodeLevel, string> = { area: 'Areas', region: 'Cities & regions', emirate: 'Whole emirates' }

/** Picks a place of the offline tree: an area, a city / region, or a whole emirate. */
export function NodePicker({
  value,
  onChange,
  levels = ['area', 'region', 'emirate'],
  placeholder = 'Choose a place',
  className,
  'aria-label': ariaLabel,
  invalid,
}: {
  value: string | null
  onChange: (id: string) => void
  levels?: NodeLevel[]
  placeholder?: string
  className?: string
  'aria-label'?: string
  invalid?: boolean
}) {
  const [open, setOpen] = React.useState(false)
  const [q, setQ] = React.useState('')
  const found = searchNodes(q, 30, levels)
  const n = value ? NODE[value] : null
  return (
    <Popover open={open} onOpenChange={(o) => (setOpen(o), o || setQ(''))}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={open} aria-label={ariaLabel} className={cn('h-8 min-w-0 justify-between gap-1 px-2 font-normal', invalid && 'border-destructive text-destructive', className)}>
          <span className="truncate">{n ? (n.level === 'area' ? n.name : `${n.name}`) : placeholder}</span>
          {n && n.level !== 'emirate' && <span className="text-muted-foreground shrink-0 text-[11px]">{n.level === 'region' ? 'all areas' : n.emirate}</span>}
          <ChevronsUpDown className="ml-auto size-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Search areas, cities, emirates…" value={q} onValueChange={setQ} />
          <CommandList className="max-h-72">
            <CommandEmpty>No place by that name.</CommandEmpty>
            {levels.map((lvl) => {
              const items = found.filter((x) => x.level === lvl)
              return items.length ? (
                <CommandGroup key={lvl} heading={LEVEL[lvl]}>
                  {items.map((x) => (
                    <CommandItem key={x.id} value={x.id} onSelect={() => (onChange(x.id), setOpen(false))}>
                      <span className="truncate">{x.name}</span>
                      <span className="text-muted-foreground ml-auto shrink-0 text-xs">{x.level === 'emirate' ? '' : x.emirate}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
