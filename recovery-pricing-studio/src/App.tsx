import { PricingStudio } from '@/studio/PricingStudio'

const apiUrl = import.meta.env.VITE_API_URL as string | undefined

/**
 * Standalone page: the studio with URL-hash sections and the OS colour scheme. With VITE_API_URL set
 * (e.g. http://localhost:8787 from `npm run api:dev`) it uses the IATC pricing API and asks for the
 * staff token; without it, data stays in this browser.
 */
export default function App() {
  return <PricingStudio routing="hash" theme="system" storageKey="recovery-pricing-studio" api={apiUrl ? { url: apiUrl, signIn: 'token' } : undefined} />
}
