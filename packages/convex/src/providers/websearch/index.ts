import type { ProviderKeys } from '../../core/keys'
import { providersMode } from '../../lib/env'
import { mockWebSearch } from './mock'
import { serperSearch } from './serper'
import type { WebSearchProvider } from './types'

/** Google through Serper in real mode, on the operator's key; a missing key is the caller's to say (ADR 0002). */
export function webSearchProvider(keys: ProviderKeys): WebSearchProvider {
  return providersMode() === 'real' ? serperSearch(keys) : mockWebSearch
}
