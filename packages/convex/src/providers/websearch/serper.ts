import { z } from 'zod'
import { requireKey, type ProviderKeys } from '../../core/keys'
import type { WebResult, WebSearchProvider, WebSearchQuery } from './types'

const ENDPOINT = 'https://google.serper.dev/search'

const responseSchema = z.object({
  organic: z
    .array(
      z.object({
        title: z.string(),
        link: z.string(),
        snippet: z.string().optional(),
        position: z.number(),
        date: z.string().optional(),
      })
    )
    .optional(),
})

/** Google's results through Serper, on the operator's key (ADR 0005): one request a query. */
export function serperSearch(keys: ProviderKeys): WebSearchProvider {
  return {
    name: 'serper',
    async search(query: WebSearchQuery): Promise<WebResult[]> {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'X-API-KEY': requireKey(keys, 'SERPER_API_KEY'), 'content-type': 'application/json' },
        body: JSON.stringify({ q: query.q, num: query.limit, ...(query.within === 'week' ? { tbs: 'qdr:w' } : {}) }),
      })
      if (!response.ok) throw new Error(`The web search failed: ${response.status} ${response.statusText}`)
      const { organic } = responseSchema.parse(await response.json())
      // No organic results is an answer too: nothing ranks for the query.
      return (organic ?? []).map((result) => ({
        url: result.link,
        title: result.title,
        snippet: result.snippet ?? '',
        rank: result.position,
        date: result.date ?? null,
      }))
    },
  }
}
