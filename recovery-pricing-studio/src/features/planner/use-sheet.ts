import type { RouteSheet, StudioData } from '@/domain/types'
import { useData, useUpdate } from '@/store/studio'

/** The route sheet open in the planner, and a mutator scoped to it. */
export function useSheet(): { d: StudioData; sh: RouteSheet | null; edit: (fn: (s: RouteSheet, d: StudioData) => void) => void } {
  const d = useData()
  const update = useUpdate()
  const sh = d.sheets.find((s) => s.id === d.ui.sheet) ?? d.sheets[0] ?? null
  const edit = (fn: (s: RouteSheet, d: StudioData) => void) =>
    update((x) => {
      const s = x.sheets.find((y) => y.id === sh?.id)
      if (s) fn(s, x)
    })
  return { d, sh, edit }
}

export const clientName = (d: StudioData, sh: RouteSheet) => d.clients.find((c) => c.id === sh.client)?.name ?? 'No client linked'
