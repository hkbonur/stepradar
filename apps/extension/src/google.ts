import { googleSearchUrl, hostUnder, sameResult, type GoogleResult, type SearchGoogleAsk } from '@stepradar/shared'
import type { AiOverviewPage } from './ai-overview-page'
import type { GooglePage, GoogleResultSeen } from './google-page'

/**
 * A backlink pass's search of Google (ADR 0014, decision 2 and its
 * amendment of 2026-12-05), done in an incognito window of its own
 * (background.ts): the first results page of each query in turn, each result
 * read as shown, and each one the ask does not pass over followed as far as
 * the address its `/goto` link redirects to.
 */

/** The incognito tab, as a search uses it (background.ts). */
export interface GoogleTab {
  /** Opens a results page and waits for it to load. */
  open: (url: string) => Promise<void>
  read: () => Promise<GooglePage>
  /** The AI Overview on the results page open, as far as Google has written it (ai-overview-page.ts). */
  readOverview: () => Promise<AiOverviewPage>
  /** Presses Reject all on the consent page and waits for the page it leads to; false when there was none to press. */
  rejectConsent: () => Promise<boolean>
  /** The address a `/goto` link redirects to, asked from the results page, or why none was heard. */
  resolve: (href: string) => Promise<{ kind: 'address'; url: string } | { kind: 'none'; why: string }>
}

/** What Google showed instead of its results, said as the request's failure. */
const CHECK = 'Google asked to check this Chrome: search once on google.com yourself, in an incognito window.'

export async function searchGoogle(
  ask: SearchGoogleAsk,
  tab: GoogleTab,
  pauses: { page: () => Promise<void>; link: () => Promise<void> }
): Promise<{ searches: { query: string; results: GoogleResult[] }[] }> {
  // A result shown for two queries is followed once.
  const resolved: { host: string; title: string; link: GoogleResult['link'] }[] = []
  const searches: { query: string; results: GoogleResult[] }[] = []
  for (const [index, query] of ask.queries.entries()) {
    if (index > 0) await pauses.page()
    await tab.open(googleSearchUrl(query, ask.locale))
    const page = await resultsPage(tab, query)
    const results: GoogleResult[] = []
    for (const [place, seen] of page.entries()) {
      const { href, host, ...shown } = seen
      const link = await linkOf(seen, ask, resolved, () => resolveOnce(tab, href, pauses.link))
      // A result whose address line named no domain takes its host from its address, and is left out without one.
      const named = host ?? (link.kind === 'resolved' ? new URL(link.url).hostname : null)
      if (named !== null) results.push({ ...shown, host: named, position: place + 1, link })
    }
    searches.push({ query, results })
  }
  return { searches }
}

/** The results of the page just opened, past a consent page; Google's check, or a page that is not results, fails the search. */
export async function resultsPage(tab: GoogleTab, query: string): Promise<GoogleResultSeen[]> {
  let page = await tab.read()
  if (page.kind === 'consent') {
    if (!(await tab.rejectConsent())) throw new Error('Google showed its consent page, and the extension found no Reject all on it.')
    page = await tab.read()
    if (page.kind === 'consent') throw new Error('Google showed its consent page again after Reject all.')
  }
  if (page.kind === 'check') throw new Error(CHECK)
  if (page.kind === 'unreadable') throw new Error(`Google showed "${page.title}" instead of its results for "${query}".`)
  return page.results
}

/** Where a result's address stands: skipped by the ask, the one found for it on an earlier page, or followed now. */
async function linkOf(
  seen: GoogleResultSeen,
  ask: SearchGoogleAsk,
  resolved: { host: string; title: string; link: GoogleResult['link'] }[],
  follow: () => Promise<GoogleResult['link']>
): Promise<GoogleResult['link']> {
  const { host, title } = seen
  // With no domain shown, the rules have nothing to go by until the link is followed.
  if (host === null) return follow()
  if (hostUnder(host, ask.passOver) || ask.known.some((known) => sameResult(known, { host, title }))) return { kind: 'skipped' }
  const earlier = resolved.find((entry) => sameResult(entry, { host, title }))
  if (earlier !== undefined) return earlier.link
  const link = await follow()
  resolved.push({ host, title, link })
  return link
}

/** Where a link stands once followed: its address, or why it was not heard. */
type FollowedLink = Exclude<GoogleResult['link'], { kind: 'skipped' }>

/**
 * Follows one link: a direct one is its own address, and so is the address
 * a `/url?q=` link carries; a `/goto` one is asked, a pause after the last,
 * and read off its redirect.
 */
export async function resolveOnce(tab: GoogleTab, href: string, pause: () => Promise<void>): Promise<FollowedLink> {
  if (!isGoogle(href)) return { kind: 'resolved', url: href }
  const carried = carriedAddress(href)
  if (carried !== null) return { kind: 'resolved', url: carried }
  await pause()
  const heard = await tab.resolve(href)
  if (heard.kind === 'none') return { kind: 'unresolved', why: heard.why }
  // Google's check met on a link fails the search, as on a results page (ADR 0014, decision 2).
  if (isGoogle(heard.url) && new URL(heard.url).pathname.startsWith('/sorry')) throw new Error(CHECK)
  if (isGoogle(heard.url)) return { kind: 'unresolved', why: `Google’s link redirected to Google again (${new URL(heard.url).pathname}).` }
  return { kind: 'resolved', url: heard.url }
}

/** The web address a Google `/url` link carries in its `q` or `url`, as signed-in results give it; null for any other link. */
function carriedAddress(href: string): string | null {
  const { pathname, searchParams } = new URL(href)
  if (pathname !== '/url') return null
  const carried = searchParams.get('q') ?? searchParams.get('url') ?? ''
  return /^https?:\/\//.test(carried) ? carried : null
}

function isGoogle(url: string): boolean {
  return hostUnder(new URL(url).hostname, ['google.com'])
}
