import type { PlatformPlace } from './platforms'
import type { SponsorProfile } from './workspace'

/**
 * The daily web search (ADR 0008): the product profile's words asked of a
 * search engine, within the account's place (`site:`), so threads are found
 * where no platform reader searches (Reddit without its API, any forum) and
 * where they rank for what a buyer types.
 */

/** How many of the profile's queries an account's daily web search asks; each is asked twice, this week and as it ranks now. */
export const WEB_QUERIES_PER_DAY = 6

/** How many results the web search reads for each query. */
export const WEB_RESULTS_PER_QUERY = 10

/** One query of the web search, with the sponsor's or the profile's name it asks about (the writer is told the name). */
export interface WebQuery {
  q: string
  name: string
}

/**
 * Every query the profile makes, in a fixed order: the sponsor's own name,
 * each competitor with the words of someone choosing or leaving it, then
 * each search term as a phrase. Never a phrase of Stepradar's own: the
 * words are the operator's.
 */
export function webQueries(sponsorName: string, profile: SponsorProfile): WebQuery[] {
  const quoted = (name: string) => `"${name}"`
  return [
    { q: quoted(sponsorName), name: sponsorName },
    ...profile.competitors.flatMap((competitor) => [
      { q: `${quoted(competitor)} alternative`, name: competitor },
      { q: `${quoted(competitor)} vs`, name: competitor },
      { q: `switch from ${quoted(competitor)}`, name: competitor },
    ]),
    ...profile.searchTerms.map((term) => ({ q: quoted(term), name: term })),
  ]
}

/** The queries one day asks: the next WEB_QUERIES_PER_DAY in turn, so every query is asked within a few days. */
export function queriesOfDay(queries: readonly WebQuery[], day: number, perDay: number = WEB_QUERIES_PER_DAY): WebQuery[] {
  if (queries.length <= perDay) return [...queries]
  const start = (day * perDay) % queries.length
  return Array.from({ length: perDay }, (_, index) => queries[(start + index) % queries.length]).flatMap((query) =>
    query === undefined ? [] : [query]
  )
}

/**
 * The site a web search keeps to for the account's place: Reddit, a forum's
 * host; null where the web search does not look (Hacker News has its own
 * search; X and LinkedIn are pasted).
 */
export function webSiteOf(place: PlatformPlace): string | null {
  if (place.platform === 'reddit') return 'reddit.com'
  if (place.platform === 'forum') return new URL(place.forum.origin).host
  return null
}

const RELATIVE_DATE = /^(\d+)\s+(minute|hour|day|week|month|year)s?\s+ago$/i

const UNIT_MS: Record<string, number> = {
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 7 * 86_400_000,
  month: 30 * 86_400_000,
  year: 365 * 86_400_000,
}

/**
 * When a result was posted, from the date the engine writes ("3 days ago",
 * "Mar 10, 2022"); null when it writes none or one this does not read, since
 * a wrong date would drop or keep a thread for the wrong reason.
 */
export function postedAtOf(date: string | null, now: number): number | null {
  if (date === null) return null
  const relative = RELATIVE_DATE.exec(date.trim())
  if (relative !== null) {
    const unit = UNIT_MS[(relative[2] ?? '').toLowerCase()]
    return unit === undefined ? null : now - Number(relative[1]) * unit
  }
  const parsed = Date.parse(date)
  return Number.isNaN(parsed) ? null : parsed
}
