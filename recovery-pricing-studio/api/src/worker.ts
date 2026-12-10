/** Standalone Cloudflare Worker: `npm run api:deploy` (see wrangler.jsonc and docs/API.md). */
import { pricingApi } from './app'

export default pricingApi()
