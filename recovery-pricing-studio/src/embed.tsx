/**
 * Embeddable build entry. React hosts render <PricingStudio />; any other host calls mount().
 *
 *   import { PricingStudio } from 'recovery-pricing-studio'
 *   import 'recovery-pricing-studio/style.css'
 *   <PricingStudio mapsApiKey={key} initialData={saved} onChange={save} storageKey={null} />
 *
 *   const studio = mount(document.getElementById('pricing')!, { mapsApiKey: key })
 *   studio.update({ view: 'quote' }); studio.unmount()
 *
 * With the IATC pricing API (api/src/app.ts) the dataset is shared through Neon:
 *   <PricingStudio api={{ url: 'https://api.iatc.ae/pricing', headers: () => ({ authorization: `Bearer ${token}` }) }}
 *     portalUrl="https://iatc.ae/rates" />
 *
 * Client negotiation and provider price-sheet links open <NegotiationPortal /> (or mountPortal) on a public page:
 *   <NegotiationPortal api={{ url: 'https://api.iatc.ae/pricing' }} />   // at https://iatc.ae/rates
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './embed.css'
import { NegotiationPortal, PricingStudio, type NegotiationPortalProps, type PricingStudioProps } from './studio/PricingStudio'

export { NegotiationPortal, PricingStudio, STUDIO_VIEWS, type NegotiationPortalProps, type PricingStudioProps, type StudioView } from './studio/PricingStudio'
export { type DealApi } from './features/deals/deal-io'
export { createApiClient, type ApiClient, type ApiConfig } from './api/client'
export { publicDealApi, staffDealApi } from './api/deals'
export { publicRates, staffRates, type RateSheet, type RateSummary } from './api/rates'
export { RateGrid } from './features/areas/RateGrid'
export * as rateRequests from './domain/rate-request'
export { starterData } from './domain/seed'
export { BRAND } from './lib/brand'
export type { PricingApi } from '../api/src/app'
export { agreementHtml, scheduleXlsx } from './features/deals/agreement'
export * as negotiation from './domain/negotiation'
export { decodePacket, encodePacket } from './lib/packet'
export { seedData } from './domain/seed'
export { normalise } from './store/studio'
export { optimise, retention } from './domain/optimizer'
export { rowPrice, sheetSummary } from './domain/planner'
export type * from './domain/types'

export function mount(el: HTMLElement, props: PricingStudioProps = {}) {
  const root = createRoot(el)
  let current = props
  const render = () =>
    root.render(
      <StrictMode>
        <PricingStudio {...current} />
      </StrictMode>,
    )
  render()
  return {
    update(next: Partial<PricingStudioProps>) {
      current = { ...current, ...next }
      render()
    },
    unmount: () => root.unmount(),
  }
}

/** Client portal for non-React hosts: reads #deal= / #deal-id= from the page address. */
export function mountPortal(el: HTMLElement, props: NegotiationPortalProps = {}) {
  const root = createRoot(el)
  root.render(
    <StrictMode>
      <NegotiationPortal {...props} />
    </StrictMode>,
  )
  return { unmount: () => root.unmount() }
}
