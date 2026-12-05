import type { SitePlatform } from './platforms'
import type { SponsorProfile } from './workspace'

/**
 * A site's own search through the extension (ADR 0010, amended; ADR 0013):
 * the product profile's words, or the account's own searches, asked of
 * old.reddit's search over all of Reddit, of X's search and of LinkedIn's
 * search of posts, a few each sweep in turn, so a customer who names a
 * competitor or a symptom is heard wherever they said it.
 */

/** How many of the account's queries one sweep asks: each is a page the extension reads, then the new posts on it. */
export const SEARCH_QUERIES_PER_SWEEP = 4

/**
 * One query of the search, with the sponsor's or the profile's name it asks
 * about; null for a search of the account's own that names none of them.
 */
export interface SearchQuery {
  q: string
  name: string | null
}

/**
 * How many searches of its own an account keeps, and how long one may be:
 * room for every query a full product profile makes, so its queries open
 * in the editor and save unchanged; four are asked a sweep, so fifty are
 * each asked within 13 hours, well inside the three days a search looks back.
 */
export const ACCOUNT_SEARCH_LIMITS = { count: 50, length: 200 } as const

/**
 * How each site's search reads a query, for the searches' field and for
 * Claude when it proposes them. X's and LinkedIn's were tried on their
 * search pages (2026-11-29); Reddit's were not (its pages were closed to the
 * browser that tried them), so it names only quotes and OR.
 */
export const SITE_SEARCH_WORDS: Record<SitePlatform, { words: string; example: string }> = {
  reddit: {
    words: 'Phrases in quotes, OR between them.',
    example: '"invoice app" OR "invoicing software"',
  },
  x: {
    words:
      'Phrases in quotes, OR, a minus before a word to leave out, -filter:links to leave out posts with a link (most adverts), lang:en.',
    example: '"invoice app" (recommend OR "looking for") -filter:links',
  },
  linkedin: {
    words: 'Phrases in quotes, AND, OR, NOT and parentheses, the operators in capitals.',
    example: '"invoice app" AND (recommend OR "looking for") NOT hiring',
  },
}

/** What the operator wrote, as the account keeps it: each search trimmed, its spaces collapsed, empty ones dropped, one written twice kept once. */
export function tidySearches(written: readonly string[]): string[] {
  const seen = new Set<string>()
  return written.flatMap((raw) => {
    const search = raw.trim().replace(/\s+/g, ' ')
    const key = search.toLowerCase()
    if (search === '' || seen.has(key)) return []
    seen.add(key)
    return [search]
  })
}

/** What is wrong with an account's searches as it would keep them (`tidySearches`), in the operator's words; null when the backend takes them. */
export function searchesProblem(written: readonly string[]): string | null {
  return searchListProblem(written, ACCOUNT_SEARCH_LIMITS, { one: 'search', many: 'searches' })
}

/** What is wrong with a list of searches as it would be kept (`tidySearches`) against its limits, named by its noun; null when it fits. */
export function searchListProblem(
  written: readonly string[],
  limits: { count: number; length: number },
  noun: { one: string; many: string }
): string | null {
  const searches = tidySearches(written)
  if (searches.length > limits.count) return `Keep to ${limits.count} ${noun.many}.`
  const long = searches.find((search) => search.length > limits.length)
  if (long !== undefined) return `Keep each ${noun.one} to ${limits.length} characters: "${long.slice(0, 40)}…" is longer.`
  return null
}

/** How many searches Claude proposes for an account: a dozen is asked within three hours of sweeps. */
export const SEARCHES_PROPOSED = 12

/**
 * Proposed searches made to fit: tidied, one past its length dropped, the
 * sponsor's own name alone dropped (it is always asked), cut to
 * SEARCHES_PROPOSED. Only a proposal is cut this way, since the operator
 * reads it before it is saved; what the operator writes is refused instead
 * (`searchesProblem`).
 */
export function fitProposedSearches(proposed: readonly string[], sponsorName: string): string[] {
  return tidySearches(proposed)
    .filter((search) => search.length <= ACCOUNT_SEARCH_LIMITS.length && !asksSponsorAlone(search, sponsorName))
    .slice(0, SEARCHES_PROPOSED)
}

/** Whether a search asks for the sponsor's name and nothing else, in quotes or not: the query every account asks first. */
function asksSponsorAlone(search: string, sponsorName: string): boolean {
  return (
    search
      .trim()
      .replace(/^"(.*)"$/, '$1')
      .toLowerCase() === sponsorName.trim().toLowerCase()
  )
}

/** Whether `name` stands in `text` as a whole word or phrase, in any case. */
function says(text: string, name: string): boolean {
  const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return escaped !== '' && new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu').test(text)
}

/** A search without what it leaves out: each word, phrase or group after NOT or a minus (`-hiring`, `NOT "job ad"`, `-filter:links`). */
function withoutLeftOut(search: string): string {
  return search.replace(/(?:\bNOT\s+|(?<=^|[\s(])-)(?:\([^)]*\)|"[^"]*"|\S+)/g, ' ')
}

/**
 * The one competitor, else the one search term, of the profile that a search
 * of the account's own asks for, so the writer is told what a post found by
 * it says; null when it asks for none, or for several (an OR list of
 * competitors finds a post that names only one of them, and the writer would
 * be told the wrong one). A name it leaves out does not count.
 */
function nameInSearch(search: string, profile: SponsorProfile): string | null {
  const asked = withoutLeftOut(search)
  const only = (names: string[]) => {
    const said = names.filter((name) => says(asked, name))
    return said.length === 1 ? (said[0] ?? null) : null
  }
  if (profile.competitors.some((name) => says(asked, name))) return only(profile.competitors)
  return only(profile.searchTerms)
}

/**
 * Every query an account asks of its site's search: the sponsor's own name
 * always, then the account's own searches as written (`own`), or, while it
 * keeps none of its own, the product profile's (`profileSearchQueries`).
 */
export function accountSearchQueries(sponsorName: string, profile: SponsorProfile, own: readonly string[] | undefined): SearchQuery[] {
  if (own === undefined) return profileSearchQueries(sponsorName, profile)
  return [
    { q: phrase(sponsorName), name: sponsorName },
    ...own.filter((search) => !asksSponsorAlone(search, sponsorName)).map((q) => ({ q, name: nameInSearch(q, profile) })),
  ]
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
 * the page to the ones a reply still reaches. The query goes in
 * parentheses: X binds `since:` to the last part of a query whose parts
 * stand in an OR, so an account's own `"a" OR "b"` would otherwise bring
 * posts of any age (tried on X's search, 2026-11-29).
 */
export function xSearchUrl(q: string, since: number): string {
  return `https://x.com/search?${new URLSearchParams({ q: `(${q}) since:${utcDay(since)}`, f: 'live', src: 'typed_query' }).toString()}`
}

/** LinkedIn's search of posts for a query, the latest first, of the past week (LinkedIn's narrowest choice past a day). */
export function linkedinSearchUrl(q: string): string {
  return `https://www.linkedin.com/search/results/content/?${new URLSearchParams({ keywords: q, sortBy: '"date_posted"', datePosted: '"past-week"' }).toString()}`
}

/** Old.reddit's search for a query over all of Reddit, newest first. */
export function redditSearchUrl(q: string): string {
  return `https://old.reddit.com/search?${new URLSearchParams({ q, sort: 'new', t: 'week' }).toString()}`
}
