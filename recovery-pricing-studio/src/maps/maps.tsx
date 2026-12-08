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

export const MAP_ID = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) || 'DEMO_MAP_ID'

export type MapsState = 'off' | 'loading' | 'ready' | 'failed'
const MapsCtx = React.createContext<{ state: MapsState; key: string }>({ state: 'off', key: '' })
export const useMaps = () => React.useContext(MapsCtx)

function StatusBridge({ k, children }: { k: string; children: React.ReactNode }) {
  const s = useApiLoadingStatus()
  const state: MapsState =
    s === APILoadingStatus.LOADED ? 'ready' : s === APILoadingStatus.FAILED || s === APILoadingStatus.AUTH_FAILURE ? 'failed' : 'loading'
  return <MapsCtx.Provider value={{ state, key: k }}>{children}</MapsCtx.Provider>
}

/** Loads Google Maps (Places, Routes, Geocoding, Marker) when a key is configured; otherwise the studio runs on its offline map. */
export function MapsProvider({ children }: { children: React.ReactNode }) {
  const k = React.useMemo(getMapsKey, [])
  if (!k) return <MapsCtx.Provider value={{ state: 'off', key: '' }}>{children}</MapsCtx.Provider>
  return (
    <APIProvider apiKey={k} libraries={['places', 'routes', 'geocoding', 'marker']} region="AE" language="en">
      <StatusBridge k={k}>{children}</StatusBridge>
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
