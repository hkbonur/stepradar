/**
 * A search engine's results for one query (ADR 0008): where a thread ranks
 * for what a customer types. Asked this week (new threads) or with no time limit
 * (threads as they rank now, however old).
 */
export interface WebSearchQuery {
  /** The query as typed, `site:` included. */
  q: string
  /** `week`: results from the last seven days only; `any`: as they rank now. */
  within: 'week' | 'any'
  limit: number
}

/** One result as the engine lists it. */
export interface WebResult {
  url: string
  title: string
  /** The engine's few lines from the page: never the whole thread. */
  snippet: string
  /** Its place in the results, from 1. */
  rank: number
  /** When the engine says the page was posted, as it writes it ("3 days ago", "Mar 10, 2022"); null when it does not say. */
  date: string | null
}

export interface WebSearchProvider {
  readonly name: string
  search(query: WebSearchQuery): Promise<WebResult[]>
}
