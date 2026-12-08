import * as React from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

export function Field({
  label,
  htmlFor,
  hint,
  className,
  children,
  action,
}: {
  label: React.ReactNode
  htmlFor?: string
  hint?: React.ReactNode
  className?: string
  children: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <div className={cn('grid content-start gap-1.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={htmlFor} className="text-muted-foreground text-[13px] font-semibold">
          {label}
        </Label>
        {action}
      </div>
      {children}
      {hint ? <p className="text-muted-foreground text-[13px] leading-snug">{hint}</p> : null}
    </div>
  )
}

/**
 * Number input that lets the user clear it or type "1." without fighting React.
 * Commits a number (or '' when `allowEmpty` and the field is blank).
 */
export function NumInput({
  value,
  onCommit,
  allowEmpty,
  className,
  step = 'any',
  ...rest
}: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & {
  value: number | '' | null
  onCommit: (v: number | '') => void
  allowEmpty?: boolean
}) {
  const [draft, setDraft] = React.useState<string>(value == null ? '' : String(value))
  const focused = React.useRef(false)
  React.useEffect(() => {
    if (!focused.current) setDraft(value == null ? '' : String(value))
  }, [value])
  return (
    <Input
      {...rest}
      type="number"
      inputMode="decimal"
      step={step}
      value={draft}
      className={cn('tabular-nums', className)}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false
        setDraft(value == null ? '' : String(value))
      }}
      onChange={(e) => {
        setDraft(e.target.value)
        const t = e.target.value.trim()
        if (t === '') onCommit(allowEmpty ? '' : 0)
        else if (Number.isFinite(Number(t))) onCommit(Number(t))
      }}
    />
  )
}

export function SimpleSelect<T extends string>({
  id,
  value,
  onChange,
  options,
  className,
  placeholder,
  disabled,
  'aria-label': ariaLabel,
}: {
  id?: string
  value: T
  onChange: (v: T) => void
  options: { value: T; label: React.ReactNode; hint?: React.ReactNode }[]
  className?: string
  placeholder?: string
  disabled?: boolean
  'aria-label'?: string
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)} disabled={disabled}>
      <SelectTrigger id={id} className={cn('w-full min-w-0 [&>span]:truncate', className)} aria-label={ariaLabel}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
            {o.hint ? <span className="text-muted-foreground ml-1 text-xs">{o.hint}</span> : null}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
