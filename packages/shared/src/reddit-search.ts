import type { SponsorProfile } from './workspace'

/**
 * Reddit's search through the extension (ADR 0010, amended): the product
 * profile's words asked of old.reddit's search over all of Reddit, a few
 * each sweep in turn, so a customer who names a competitor or a symptom is
 * heard in a subreddit the account does not list.
 */

/** How many of the profile's queries one sweep asks: each is a page the extension reads, then the new posts on it. */
export const SEARCH_QUERIES_PER_SWEEP = 4

/** One query of the search, with the sponsor's or the profile's name it asks about. */
export interface SearchQuery {
  q: string
  name: string
}

/** A name as Reddit's search reads it whole: a phrase in quotes, one word as it is. */
function phrase(name: string): string {
  return /\s/.test(name.trim()) ? `"${name.trim()}"` : name.trim()
}

/**
 * The words of someone choosing or leaving a competitor, each asked as one
 * phrase in quotes: unquoted, Reddit matches the words anywhere, and a
 * competitor named with a common word ("Tally") brings game patch notes.
 */
const LEAVING = [
  (name: string) => `${name} alternative`,
  (name: string) => `alternative to ${name}`,
  (name: string) => `${name} vs`,
  (name: string) => `switch from ${name}`,
]

/**
 * Every query the profile makes, in a fixed order: the sponsor's own name,
 * each competitor with the words of someone choosing or leaving it, then
 * each search term. The words are the operator's, never Stepradar's own.
 */
export function redditSearchQueries(sponsorName: string, profile: SponsorProfile): SearchQuery[] {
  return [
    { q: phrase(sponsorName), name: sponsorName },
    ...profile.competitors.flatMap((competitor) => LEAVING.map((words) => ({ q: `"${words(competitor.trim())}"`, name: competitor }))),
    ...profile.searchTerms.map((term) => ({ q: phrase(term), name: term })),
  ]
}

/** The listener sweeps every hour, so each hour's sweep takes the next queries. */
const SWEEP_MS = 3_600_000

/**
 * The queries the sweep at `now` asks: the next SEARCH_QUERIES_PER_SWEEP in
 * turn by the hour, so every query is asked within a few hours of sweeps
 * and no sweep reads more than a few search pages.
 */
export function queriesOfSweep(queries: readonly SearchQuery[], now: number): SearchQuery[] {
  if (queries.length <= SEARCH_QUERIES_PER_SWEEP) return [...queries]
  const start = (Math.floor(now / SWEEP_MS) * SEARCH_QUERIES_PER_SWEEP) % queries.length
  return Array.from({ length: SEARCH_QUERIES_PER_SWEEP }, (_, index) => queries[(start + index) % queries.length]).flatMap((query) =>
    query === undefined ? [] : [query]
  )
}

/** Old.reddit's search for a query over all of Reddit, newest first. */
export function redditSearchUrl(q: string): string {
  return `https://old.reddit.com/search?${new URLSearchParams({ q, sort: 'new', t: 'week' }).toString()}`
}
