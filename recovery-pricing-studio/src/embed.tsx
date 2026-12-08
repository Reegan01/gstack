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
 * Client negotiation links open <NegotiationPortal /> (or mountPortal) on a public page:
 *   <PricingStudio portalUrl="https://app.example.com/rates" dealApi={httpDealApi('/api')} />
 *   <NegotiationPortal dealApi={httpDealApi('/api')} />   // at https://app.example.com/rates
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './embed.css'
import { NegotiationPortal, PricingStudio, type NegotiationPortalProps, type PricingStudioProps } from './studio/PricingStudio'

export { NegotiationPortal, PricingStudio, STUDIO_VIEWS, type NegotiationPortalProps, type PricingStudioProps, type StudioView } from './studio/PricingStudio'
export { httpDealApi, type DealApi } from './features/deals/deal-io'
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
