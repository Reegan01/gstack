/**
 * Embeddable build entry. React hosts render <PricingStudio />; any other host calls mount().
 *
 *   import { PricingStudio } from 'recovery-pricing-studio'
 *   import 'recovery-pricing-studio/style.css'
 *   <PricingStudio mapsApiKey={key} initialData={saved} onChange={save} storageKey={null} />
 *
 *   const studio = mount(document.getElementById('pricing')!, { mapsApiKey: key })
 *   studio.update({ view: 'quote' }); studio.unmount()
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './embed.css'
import { PricingStudio, type PricingStudioProps } from './studio/PricingStudio'

export { PricingStudio, STUDIO_VIEWS, type PricingStudioProps, type StudioView } from './studio/PricingStudio'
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
