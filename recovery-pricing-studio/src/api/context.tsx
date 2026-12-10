import * as React from 'react'
import { CloudOff, Database, KeyRound, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useData } from '@/store/studio'
import { TOKEN_KEY, createApiClient, type ApiClient, type ApiConfig } from './client'
import { startSync, type Sync, type SyncState } from './sync'

export interface ApiCtx {
  client: ApiClient | null
  config: ApiConfig | null
  sync: SyncState | null
  actions: Sync | null
}
export const ApiContext = React.createContext<ApiCtx>({ client: null, config: null, sync: null, actions: null })
export const useApi = () => React.useContext(ApiContext)

/** A client for the API (memoised on its URL); null without config. */
export function useApiClient(cfg: ApiConfig | undefined) {
  const ref = React.useRef(cfg)
  ref.current = cfg
  // Headers and fetch are read through the ref, so a host passing new functions each render is fine.
  return React.useMemo(
    () => (cfg?.url ? createApiClient({ url: cfg.url, signIn: cfg.signIn, headers: () => ref.current?.headers?.() ?? {}, fetch: (...a) => (ref.current?.fetch ?? fetch)(...a) }) : null),
    [cfg?.url, cfg?.signIn],
  )
}

/** Starts dataset sync for the staff studio. */
export function useStudioApi(cfg: ApiConfig | undefined, enabled: boolean): ApiCtx {
  const client = useApiClient(cfg)
  const [sync, setSync] = React.useState<SyncState | null>(null)
  const [actions, setActions] = React.useState<Sync | null>(null)
  React.useEffect(() => {
    if (!client || !enabled) return
    const s = startSync(client, setSync)
    setActions(s)
    return () => s.stop()
  }, [client, enabled])
  return React.useMemo(() => ({ client, config: cfg ?? null, sync, actions }), [client, cfg, sync, actions])
}

export function SyncStatus() {
  const { sync } = useApi()
  if (!sync) return null
  const text =
    sync.state === 'saved' ? 'Saved to IATC' : sync.state === 'saving' ? 'Saving…' : sync.state === 'connecting' ? 'Connecting…'
      : sync.state === 'offline' ? `Offline: ${sync.pending} change${sync.pending === 1 ? '' : 's'} kept here` : sync.state === 'signin' ? 'Signed out' : sync.state === 'empty' ? 'New database' : 'Server error'
  return <span className={sync.state === 'offline' || sync.state === 'error' ? 'text-destructive' : ''}>{text}</span>
}

/** Sign-in, first start and connection problems, above the studio. */
export const syncBlocks = (s: SyncState | null) => !!s && (s.state === 'connecting' || s.state === 'empty' || (s.state === 'signin' && !s.loaded))

export function SyncGate() {
  const { sync, actions, config } = useApi()
  const d = useData()
  const [token, setToken] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  if (!sync || !actions) return null
  if (sync.state === 'connecting')
    return (
      <p className="text-muted-foreground flex items-center gap-2 px-4 py-2 text-sm" role="status">
        <Loader2 className="size-4 animate-spin" /> Loading IATC data…
      </p>
    )
  if (sync.state === 'signin')
    return (
      <section aria-labelledby="sg-title" className="bg-card m-4 grid max-w-md gap-3 rounded-lg border p-4">
        <h2 id="sg-title" className="flex items-center gap-2 text-base font-semibold">
          <KeyRound className="size-4" /> Sign in to the IATC pricing server
        </h2>
        {config?.signIn === 'token' ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              localStorage.setItem(TOKEN_KEY, token.trim())
              actions.retry()
            }}
          >
            <Input type="password" aria-label="Staff token" placeholder="Staff token" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="current-password" />
            <Button type="submit" disabled={!token.trim()}>
              Sign in
            </Button>
          </form>
        ) : (
          <p className="text-muted-foreground text-sm">{sync.message}. Sign in to the IATC dashboard again, then retry.</p>
        )}
      </section>
    )
  if (sync.state === 'empty') {
    const counts = `${d.clients.length} clients, ${d.providers.length} providers, ${d.quotes.length} quotes, ${d.cards.length} rate cards`
    return (
      <section aria-labelledby="se-title" className="bg-card m-4 grid max-w-xl gap-3 rounded-lg border p-4">
        <h2 id="se-title" className="flex items-center gap-2 text-base font-semibold">
          <Database className="size-4" /> The IATC pricing database is empty
        </h2>
        <p className="text-sm">Choose what to start with. Everyone at IATC will then work on the same data.</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={async () => (setBusy(true), await actions.start('clean'), setBusy(false))}>
            Clean start (settings, fuel, yards, standard rates)
          </Button>
          <Button variant="outline" disabled={busy} onClick={async () => (setBusy(true), await actions.start('browser'), setBusy(false))}>
            Upload this browser's data ({counts})
          </Button>
        </div>
      </section>
    )
  }
  if (sync.state === 'offline' || sync.state === 'error')
    return (
      <p className="bg-destructive/10 text-destructive flex flex-wrap items-center gap-2 px-4 py-2 text-sm" role="alert">
        <CloudOff className="size-4" />
        {sync.state === 'offline' ? `Can't reach the IATC server. ${sync.pending} change${sync.pending === 1 ? ' is' : 's are'} kept in this browser and will be saved automatically.` : sync.message}
        <Button size="sm" variant="outline" onClick={actions.retry}>
          Retry now
        </Button>
      </p>
    )
  return null
}
