import * as React from 'react'
import { APIProvider, APILoadingStatus, useApiLoadingStatus } from '@vis.gl/react-google-maps'
import { create } from 'zustand'
import type { RoadRoute } from '@/domain/types'

const KEY_STORAGE = 'rps-google-maps-key'

/** Env key wins; otherwise a key saved in Settings (Maps JS keys are browser keys, restrict them by HTTP referrer). */
export function getMapsKey(): string {
  const env = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? ''
  if (env) return env
  try {
    return localStorage.getItem(KEY_STORAGE) ?? ''
  } catch {
    return ''
  }
}
export function setMapsKey(k: string) {
  try {
    if (k) localStorage.setItem(KEY_STORAGE, k)
    else localStorage.removeItem(KEY_STORAGE)
  } catch {
    /* storage unavailable: key lives only for this session */
  }
}
export const keyFromEnv = () => !!import.meta.env.VITE_GOOGLE_MAPS_API_KEY

const ENV_MAP_ID = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) || 'DEMO_MAP_ID'

export type MapsState = 'off' | 'loading' | 'ready' | 'failed'
interface MapsInfo {
  state: MapsState
  key: string
  mapId: string
  /** True when the host app passed the key, so the in-studio key setting is hidden */
  hostKey: boolean
}
const MapsCtx = React.createContext<MapsInfo>({ state: 'off', key: '', mapId: ENV_MAP_ID, hostKey: false })
export const useMaps = () => React.useContext(MapsCtx)

function StatusBridge({ info, children }: { info: Omit<MapsInfo, 'state'>; children: React.ReactNode }) {
  const s = useApiLoadingStatus()
  const state: MapsState =
    s === APILoadingStatus.LOADED ? 'ready' : s === APILoadingStatus.FAILED || s === APILoadingStatus.AUTH_FAILURE ? 'failed' : 'loading'
  return <MapsCtx.Provider value={{ ...info, state }}>{children}</MapsCtx.Provider>
}

/**
 * Loads Google Maps (Places, Routes, Geocoding, Marker). Key order: the host app's `apiKey` prop,
 * then VITE_GOOGLE_MAPS_API_KEY, then a key saved in the studio's settings. Without one the studio
 * runs on its offline map with estimated distances.
 */
export function MapsProvider({ apiKey, mapId, children }: { apiKey?: string; mapId?: string; children: React.ReactNode }) {
  const k = React.useMemo(() => apiKey || getMapsKey(), [apiKey])
  const info = { key: k, mapId: mapId || ENV_MAP_ID, hostKey: !!apiKey }
  if (!k) return <MapsCtx.Provider value={{ ...info, state: 'off' }}>{children}</MapsCtx.Provider>
  return (
    <APIProvider apiKey={k} libraries={['places', 'routes', 'geocoding', 'marker']} region="AE" language="en">
      <StatusBridge info={info}>{children}</StatusBridge>
    </APIProvider>
  )
}

/* ---------- Driven route state (filled by RouteFetcher when Google is live) ---------- */

interface RouteStore {
  key: string
  route: RoadRoute | null
  status: 'idle' | 'loading' | 'ok' | 'error'
  error: string
  set: (p: Partial<Omit<RouteStore, 'set'>>) => void
}
export const useRoute = create<RouteStore>()((set) => ({
  key: '',
  route: null,
  status: 'idle',
  error: '',
  set: (p) => set(p),
}))
