import type { FoundThread, SearchQuery } from './types'

/** How much a thread moves: its reach and twice its comments. */
export function threadMoves(thread: FoundThread): number {
  return thread.reach + thread.comments * 2
}

/**
 * What a search found over several terms, ready to read: a thread found by
 * two terms once, with both among its topics, at most `limit` of them. The
 * listener (`open`) reads the newest first: someone who just asked waits for
 * an answer, and a quiet thread is as likely a customer as a busy one
 * (ADR 0007). The researcher reads the ones that move most first.
 */
export function rankFound(found: FoundThread[], query: Pick<SearchQuery, 'limit' | 'open'>): FoundThread[] {
  const seen = new Map<string, FoundThread>()
  for (const thread of found) {
    const existing = seen.get(thread.externalId)
    seen.set(thread.externalId, existing ? { ...existing, topics: [...new Set([...existing.topics, ...thread.topics])] } : thread)
  }
  const order = query.open
    ? (a: FoundThread, b: FoundThread) => b.postedAt - a.postedAt
    : (a: FoundThread, b: FoundThread) => threadMoves(b) - threadMoves(a)
  return [...seen.values()].sort(order).slice(0, query.limit)
}

/** One query's terms: the account's own, or the names and phrases of the sponsor's profile (`named`). */
export type TermGroup = Pick<SearchQuery, 'terms' | 'named'>

/**
 * The groups of terms a reader's search is asked, one query each: the
 * account's own terms, then the sponsor's profile's as names (shared
 * `profileSearchTerms`). Each query keeps its own limit, so a loose profile
 * term never crowds a pillar's thread out before the classifier reads it. A
 * group with no term is not asked.
 */
export function askedTerms(own: string[], profile: string[]): TermGroup[] {
  const groups: TermGroup[] = [{ terms: own }, { terms: profile, named: true }]
  return groups.filter((group) => group.terms.length > 0)
}

/**
 * What a reader finds for an account: one query for each group of terms it
 * is asked (`askedTerms`), one after the other since they read one platform,
 * as one list. The account's own threads come first, in the order their
 * query found them, so a search with no profile finds what it found before
 * there was one; the profile's follow, and a thread both found is kept once,
 * in its first place, with the topics of both.
 */
export async function searchTermGroups(
  terms: { own: string[]; profile: string[] },
  search: (group: TermGroup) => Promise<FoundThread[]>
): Promise<FoundThread[]> {
  const found = new Map<string, FoundThread>()
  for (const group of askedTerms(terms.own, terms.profile)) {
    for (const thread of await search(group)) {
      const first = found.get(thread.externalId)
      found.set(thread.externalId, first ? { ...first, topics: [...new Set([...first.topics, ...thread.topics])] } : thread)
    }
  }
  return [...found.values()]
}
