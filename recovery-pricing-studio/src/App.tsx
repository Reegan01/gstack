import { PricingStudio } from '@/studio/PricingStudio'

/** Standalone page: the studio with URL-hash sections and the OS colour scheme. */
export default function App() {
  return <PricingStudio routing="hash" theme="system" storageKey="recovery-pricing-studio" />
}
