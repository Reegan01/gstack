/**
 * The company running the studio. IATC by default; a build can set VITE_BRAND_NAME / VITE_BRAND_SITE
 * (e.g. a neutral demo). The company name and website shown on documents live in Settings, seeded from here.
 */
const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {}

export const BRAND = {
  name: env.VITE_BRAND_NAME ?? 'IATC',
  site: env.VITE_BRAND_SITE ?? 'iatc.ae',
}
export const PRODUCT = `${BRAND.name} pricing studio`

/** "iatc.ae" → "https://iatc.ae" for links; empty stays empty. */
export const siteUrl = (site: string) => (!site ? '' : /^https?:\/\//.test(site) ? site : `https://${site}`)
