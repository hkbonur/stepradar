import type { FoundThread, SearchQuery } from './types'

/**
 * What a search found over several terms, ready to read: a thread found by
 * two terms once, with both among its topics, at most `limit` of them, the
 * newest first: someone who just asked waits for an answer, and a quiet
 * thread is as likely a customer as a busy one (ADR 0007).
 */
export function rankFound(found: FoundThread[], query: Pick<SearchQuery, 'limit'>): FoundThread[] {
  const seen = new Map<string, FoundThread>()
  for (const thread of found) {
    const existing = seen.get(thread.externalId)
    seen.set(thread.externalId, existing ? { ...existing, topics: [...new Set([...existing.topics, ...thread.topics])] } : thread)
  }
  return [...seen.values()].sort((a, b) => b.postedAt - a.postedAt).slice(0, query.limit)
}

/** One query's terms: none for what is new where the account takes part, or the names and phrases of the sponsor's profile (`named`). */
export type TermGroup = Pick<SearchQuery, 'terms' | 'named'>

/**
 * The groups a reader's search is asked, one query each: what is new where
 * the account takes part, with no term (a forum's new topics; a reader that
 * searches only by words finds nothing there), then the sponsor's name and
 * its profile's as names (shared `profileSearchTerms`). Each query keeps its
 * own limit, so a loose profile term never crowds a new topic out before the
 * classifier reads it.
 */
export function askedTerms(named: string[]): TermGroup[] {
  return named.length === 0 ? [{ terms: [] }] : [{ terms: [] }, { terms: named, named: true }]
}

/**
 * What a reader finds for an account: one query for each group (`askedTerms`),
 * one after the other since they read one platform, as one list. What is new
 * comes first, in the order its query found it; the profile's follow, and a
 * thread both found is kept once, in its first place, with the topics of both.
 */
export async function searchTermGroups(named: string[], search: (group: TermGroup) => Promise<FoundThread[]>): Promise<FoundThread[]> {
  const found = new Map<string, FoundThread>()
  for (const group of askedTerms(named)) {
    for (const thread of await search(group)) {
      const first = found.get(thread.externalId)
      found.set(thread.externalId, first ? { ...first, topics: [...new Set([...first.topics, ...thread.topics])] } : thread)
    }
  }
  return [...found.values()]
}
