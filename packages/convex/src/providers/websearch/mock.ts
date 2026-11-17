import type { WebResult, WebSearchProvider, WebSearchQuery } from './types'

/** The site a query keeps to, from its `site:` operator. */
function siteOf(q: string): string | null {
  return /\bsite:(\S+)/.exec(q)?.[1] ?? null
}

/** A number that stays the same for one query, so a result's id does too. */
function hashOf(text: string): number {
  let hash = 0
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_000
  return hash
}

/**
 * Two results a query, on the site it keeps to: a thread that asks for a tool
 * in the query's words and one that only names them. A Reddit query finds
 * threads on reddit.com, a forum's on its host. The same query finds the same
 * threads, so a second pass hears nothing new.
 */
export const mockWebSearch: WebSearchProvider = {
  name: 'mock',
  async search(query: WebSearchQuery): Promise<WebResult[]> {
    const site = siteOf(query.q)
    if (site === null) return []
    const words = query.q
      .replace(/\bsite:\S+/, '')
      .replaceAll('"', '')
      .trim()
    const id = hashOf(`${query.q} ${query.within}`)
    const url = (n: number) =>
      site === 'reddit.com'
        ? `https://www.reddit.com/r/nocode/comments/m${id}${n}/thread_${n}/`
        : `https://${site}/t/thread-${n}/${id * 10 + n}`
    return [
      {
        url: url(1),
        title: `Looking for a recommendation: ${words}`,
        snippet: `Which tool would you recommend? We tried ${words} and it does not fit our client intake.`,
        rank: 1,
        date: '2 days ago',
      },
      {
        url: url(2),
        title: `A list of tools including ${words}`,
        snippet: `Here is what we shipped this week with ${words}.`,
        rank: 2,
        date: null,
      },
    ].slice(0, query.limit)
  },
}
