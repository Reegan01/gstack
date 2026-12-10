/**
 * Keeps the studio's store in step with the IATC database.
 *
 *  • Load: the server's objects become the dataset (the open quote draft and view state stay local).
 *  • Save: shortly after each edit, only the objects that changed are sent, each with the version it
 *    was based on. Another user's newer save wins; their version replaces ours and we say so.
 *  • Listen: every 30 s and when the tab regains focus, objects others changed are pulled in, unless
 *    we have unsaved edits to the same object (then the save above settles it).
 *  • Offline: edits stay in this browser and are retried with back-off.
 */
import { toast } from 'sonner'
import { applyEntity, ekey, fromEntities, toEntities, type Entity, type Kind, type StoredEntity } from '@/domain/entities'
import { quoteRef } from '@/domain/pricing'
import { starterData } from '@/domain/seed'
import type { SavedQuote } from '@/domain/types'
import { normalise, useStudio } from '@/store/studio'
import { ApiError, ok, type ApiClient } from './client'

export type SyncState =
  | { state: 'connecting' }
  | { state: 'saved'; at: string }
  | { state: 'saving'; pending: number }
  | { state: 'offline'; message: string; pending: number }
  /** loaded: the dataset was loaded before the session ran out (keep showing it, edits are kept) */
  | { state: 'signin'; message: string; loaded: boolean }
  /** The database has no data yet: the user picks what to start with */
  | { state: 'empty' }
  | { state: 'error'; message: string }

export interface Sync {
  stop: () => void
  /** First start on an empty database: this browser's data, or a clean start. */
  start: (from: 'browser' | 'clean') => Promise<void>
  /** Try again now (after signing in, or when back online) */
  retry: () => void
}

const DEBOUNCE = 700
const POLL = 30_000
const parseKey = (k: string) => ({ kind: k.slice(0, k.indexOf('/')) as Kind, id: k.slice(k.indexOf('/') + 1) })
const label = (e: { kind: string }) => ({ clients: 'a client', providers: 'a provider', cards: 'a rate card', sheets: 'a price list', deals: 'a negotiation', quotes: 'a quote', lists: 'a rate list', settings: 'the settings' })[e.kind] ?? e.kind

export function startSync(client: ApiClient, onState: (s: SyncState) => void): Sync {
  /** Last version and JSON the server has for each object (as this browser last saw it). */
  const known = new Map<string, { v: number; json: string }>()
  let since = ''
  let stopped = false
  let inflight = false
  let again = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let poller: ReturnType<typeof setInterval> | undefined
  let backoff = 0
  let unsub: (() => void) | undefined
  let loaded = false

  const localMap = () => new Map(toEntities(useStudio.getState().data).map((e) => [ekey(e), e]))
  const remember = (rows: { kind: Kind; id: string; version: number; deleted?: boolean }[]) => {
    const local = localMap()
    for (const r of rows) {
      const k = ekey(r)
      if (r.deleted) known.delete(k)
      else known.set(k, { v: r.version, json: JSON.stringify(local.get(k)?.data) })
    }
  }

  function diff() {
    const ups: (Entity & { version: number })[] = []
    const dels: { kind: Kind; id: string; version: number }[] = []
    const sent = new Map<string, string>()
    const local = localMap()
    for (const [k, e] of local) {
      const json = JSON.stringify(e.data)
      const kn = known.get(k)
      if (kn?.json === json) continue
      ups.push({ kind: e.kind, id: e.id, data: e.data, version: kn?.v ?? 0 })
      sent.set(k, json)
    }
    for (const [k, kn] of known) if (!local.has(k)) dels.push({ ...parseKey(k), version: kn.v })
    return { ups, dels, sent }
  }

  /** Server objects into the store, without echoing them back. */
  function applyRemote(rows: StoredEntity[]) {
    const d = structuredClone(useStudio.getState().data)
    for (const r of rows) applyEntity(d, r)
    useStudio.setState({ data: normalise(d) })
    remember(rows)
  }

  function renumber(quotes: SavedQuote[]) {
    const d = structuredClone(useStudio.getState().data)
    const used = new Set(d.quotes.map((q) => q.ref))
    const moved: string[] = []
    for (const q of quotes) {
      let ref = quoteRef(d)
      while (used.has(ref)) (d.seq++, (ref = quoteRef(d)))
      d.seq++
      used.add(ref)
      d.quotes.unshift({ ...q, ref })
      moved.push(`${q.ref} → ${ref}`)
    }
    useStudio.setState({ data: d })
    toast.info(`Someone else saved a quote with the same number at the same time. Yours was renumbered: ${moved.join(', ')}.`)
    schedule(0)
  }

  const schedule = (ms = DEBOUNCE) => {
    if (stopped) return
    clearTimeout(timer)
    timer = setTimeout(() => void push(), ms)
  }
  const pendingCount = () => {
    const { ups, dels } = diff()
    return ups.length + dels.length
  }

  async function push() {
    if (stopped) return
    if (inflight) {
      again = true
      return
    }
    const { ups, dels, sent } = diff()
    if (!ups.length && !dels.length) return onState({ state: 'saved', at: new Date().toISOString() })
    inflight = true
    onState({ state: 'saving', pending: ups.length + dels.length })
    try {
      const res = await ok(client.staff.studio.changes.$post({ json: { upserts: ups, deletes: dels } }))
      for (const a of res.applied) {
        const k = ekey(a)
        if (a.deleted) known.delete(k)
        else known.set(k, { v: a.version, json: sent.get(k)! })
      }
      if (res.conflicts.length) {
        // A new quote whose number someone else took first (both read the same counter): keep ours
        // under the next free number instead of letting theirs replace it.
        const taken = res.conflicts
          .filter((c) => c.kind === 'quotes')
          .map((c) => ups.find((u) => u.kind === 'quotes' && u.id === c.id && u.version === 0))
          .filter((u) => u != null)
        applyRemote(res.conflicts)
        if (taken.length) renumber(taken.map((u) => u.data as SavedQuote))
        const names = [...new Set(res.conflicts.filter((c) => c.kind !== 'order' && c.kind !== 'seq' && !taken.some((u) => u.id === c.id)).map(label))]
        if (names.length) toast.info(`Someone else changed ${names.join(', ')} at the same time; their version was kept.`)
      }
      backoff = 0
      onState({ state: 'saved', at: new Date().toISOString() })
    } catch (e) {
      fail(e)
    } finally {
      inflight = false
      if (again) {
        again = false
        schedule(0)
      }
    }
  }

  function fail(e: unknown) {
    if (e instanceof ApiError && e.status === 401) return onState({ state: 'signin', message: e.message, loaded })
    if (e instanceof ApiError && e.status >= 400 && e.status < 500) return onState({ state: 'error', message: e.message })
    backoff = Math.min(60_000, backoff ? backoff * 2 : 5000)
    onState({ state: 'offline', message: e instanceof Error ? e.message : 'Offline', pending: pendingCount() })
    schedule(backoff)
  }

  async function poll() {
    if (stopped || inflight || !since) return
    try {
      const back = new Date(Date.parse(since) - 5000).toISOString()
      const res = await ok(client.staff.studio.$get({ query: { since: back } }))
      since = res.now
      const local = localMap()
      const fresh = res.rows.filter((r) => {
        const k = ekey(r)
        const kn = known.get(k)
        if (kn && r.version <= kn.v) return false
        // Unsaved edits here: don't overwrite them; the save will meet the conflict and settle it.
        if (kn && JSON.stringify(local.get(k)?.data) !== kn.json) return false
        return !(r.deleted && !kn)
      })
      if (fresh.length) applyRemote(fresh)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onState({ state: 'signin', message: e.message, loaded })
    }
  }

  function listen() {
    loaded = true
    unsub?.()
    unsub = useStudio.subscribe((s, prev) => s.data !== prev.data && schedule())
    clearInterval(poller)
    poller = setInterval(() => void poll(), POLL)
    addEventListener('focus', onFocus)
    addEventListener('beforeunload', onLeave)
  }
  const onFocus = () => void poll()
  const onLeave = (e: BeforeUnloadEvent) => {
    if (pendingCount()) e.preventDefault()
  }

  async function load() {
    onState({ state: 'connecting' })
    try {
      const res = await ok(client.staff.studio.$get({ query: {} }))
      since = res.now
      if (!res.rows.length) return onState({ state: 'empty' })
      useStudio.getState().replace(fromEntities(useStudio.getState().data, res.rows))
      remember(res.rows)
      listen()
      // Fields added by this version of the studio (normalise) go up now.
      schedule(0)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onState({ state: 'signin', message: e.message, loaded })
      onState({ state: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  }

  void load()

  return {
    stop() {
      stopped = true
      clearTimeout(timer)
      clearInterval(poller)
      unsub?.()
      removeEventListener('focus', onFocus)
      removeEventListener('beforeunload', onLeave)
    },
    async start(from) {
      const base = useStudio.getState().data
      const data = from === 'clean' ? starterData() : base
      try {
        const res = await ok(client.staff.studio.import.$post({ json: { rows: toEntities(data), replace: false } }))
        useStudio.getState().replace(data)
        remember(res.rows)
        listen()
        onState({ state: 'saved', at: new Date().toISOString() })
      } catch (e) {
        fail(e)
      }
    },
    // Before the first load, load; afterwards keep this browser's unsaved edits and just save them.
    retry: () => (loaded ? (void push(), void poll()) : void load()),
  }
}
