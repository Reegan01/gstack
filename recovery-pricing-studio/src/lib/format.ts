export const fmt = (n: number, dp = 0) =>
  (Number.isFinite(n) ? n : 0).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })

export const aed = (n: number, dp = 0) => `AED ${fmt(n, dp)}`

export const signed = (n: number, dp = 0) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n), dp)}`

export const pct = (n: number, dp = 0) => `${fmt(n, dp)}%`

export function monthLabel(m: string): string {
  const [y, mo] = m.split('-').map(Number)
  if (!y || !mo) return m
  return new Date(y, mo - 1, 1).toLocaleString('en-GB', { month: 'short', year: 'numeric' })
}

export function duration(mins: number): string {
  const h = Math.floor(mins / 60)
  const m = Math.round(mins % 60)
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`
}

export const gmapsDir = (a: { lat: number; lng: number }, b: { lat: number; lng: number }, via?: { lat: number; lng: number }[]) =>
  `https://www.google.com/maps/dir/?api=1&origin=${a.lat},${a.lng}&destination=${b.lat},${b.lng}&travelmode=driving${
    via?.length ? `&waypoints=${via.map((p) => `${p.lat},${p.lng}`).join('|')}` : ''
  }`

/** Copy to clipboard; resolves false when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

interface DownloadsApi {
  save: (r: { filename: string; data: string | Blob }) => Promise<unknown>
}
type ClaudeHost = { use?: (n: string) => Promise<DownloadsApi | null> }

/** Saves a file (text or binary): uses the Claude artifact downloads capability when hosted there, else a normal download. */
export async function saveFile(filename: string, data: string | Blob): Promise<boolean> {
  const host = (window as unknown as { claude?: ClaudeHost }).claude
  if (host?.use) {
    try {
      const dl = await host.use('downloads')
      if (dl) {
        await dl.save({ filename, data })
        return true
      }
    } catch {
      return false
    }
  }
  const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type: 'text/plain;charset=utf-8' }) : data)
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}
