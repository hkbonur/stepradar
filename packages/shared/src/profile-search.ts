import type { SponsorProfile } from './workspace'

/**
 * A site's own search through the extension (ADR 0010, amended; ADR 0013):
 * the product profile's words asked of old.reddit's search over all of
 * Reddit, of X's search and of LinkedIn's search of posts, a few each sweep
 * in turn, so a customer who names a competitor or a symptom is heard
 * wherever they said it.
 */

/** How many of the profile's queries one sweep asks: each is a page the extension reads, then the new posts on it. */
export const SEARCH_QUERIES_PER_SWEEP = 4

/** One query of the search, with the sponsor's or the profile's name it asks about. */
export interface SearchQuery {
  q: string
  name: string
}

/** A name as a site's search reads it whole: a phrase in quotes, one word as it is. */
function phrase(name: string): string {
  return /\s/.test(name.trim()) ? `"${name.trim()}"` : name.trim()
}

/**
 * The words of someone choosing or leaving a competitor, each asked as one
 * phrase in quotes: unquoted, a search matches the words anywhere, and a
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
export function profileSearchQueries(sponsorName: string, profile: SponsorProfile): SearchQuery[] {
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

/** The day `at` falls on, in UTC, as X's search operators write it (2026-11-27). */
function utcDay(at: number): string {
  return new Date(at).toISOString().slice(0, 10)
}

/**
 * X's search for a query, the latest posts first, from the day of `since`
 * on: X's search alone brings posts of any age, so its own `since:` keeps
 * the page to the ones a reply still reaches.
 */
export function xSearchUrl(q: string, since: number): string {
  return `https://x.com/search?${new URLSearchParams({ q: `${q} since:${utcDay(since)}`, f: 'live', src: 'typed_query' }).toString()}`
}

/** LinkedIn's search of posts for a query, the latest first, of the past week (LinkedIn's narrowest choice past a day). */
export function linkedinSearchUrl(q: string): string {
  return `https://www.linkedin.com/search/results/content/?${new URLSearchParams({ keywords: q, sortBy: '"date_posted"', datePosted: '"past-week"' }).toString()}`
}

/** Old.reddit's search for a query over all of Reddit, newest first. */
export function redditSearchUrl(q: string): string {
  return `https://old.reddit.com/search?${new URLSearchParams({ q, sort: 'new', t: 'week' }).toString()}`
}
