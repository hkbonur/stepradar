import { READER_USER_AGENT, PAGE_GAP_MS } from '../competitors/page'
import { robotsAllow } from '../robots'
import { pageText } from '../site/http'

/**
 * A backlink's page read as ADR 0011 reads a competitor community (ADR
 * 0014, decision 4): only where the site's robots.txt lets every visitor
 * read, under Stepradar's own name, a page of one site every few seconds.
 * A page that cannot be read is that result's outcome, never the pass's
 * failure, since the next result is on another site.
 */

/**
 * A page read, at the address it ended on; or why not, in a few words:
 * for good (robots.txt, gone, not a page, no text without JavaScript), or
 * for now (no answer, too many requests, a server error), which the next
 * pass tries again.
 */
export type PageRead = { kind: 'read'; url: string; html: string } | { kind: 'unreadable'; why: string } | { kind: 'not_now'; why: string }

export type ReadPage = (url: string) => Promise<PageRead>

const TIMEOUT_MS = 15_000

/** How much of a page is read: an article says what it is well before this. */
const HTML_MAX = 1_000_000

/** Under this many characters of text a page said nothing to a visitor without JavaScript: an app's empty shell. */
const TEXT_MIN = 200

/** One site as the reader knows it: when its last page was asked, and what its robots.txt lets every visitor read, once read. */
interface Site {
  lastAt: number | null
  allows?: Promise<((path: string) => boolean) | string>
}

/** Pages read site by site: each site's robots.txt read once, its pages at least `gapMs` apart. */
export function politePages(gapMs = PAGE_GAP_MS): ReadPage {
  const sites = new Map<string, Site>()
  const siteOf = (origin: string): Site => {
    const known = sites.get(origin)
    if (known !== undefined) return known
    const site: Site = { lastAt: null }
    sites.set(origin, site)
    return site
  }
  const fetchIn = async (site: Site, url: string, accept: string): Promise<Response | string> => {
    if (site.lastAt !== null) await sleep(site.lastAt + gapMs - Date.now())
    try {
      return await fetch(url, { headers: { 'User-Agent': READER_USER_AGENT, Accept: accept }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch (caught) {
      return caught instanceof Error && caught.name === 'TimeoutError'
        ? `it did not answer within ${TIMEOUT_MS / 1000} s`
        : 'it could not be reached'
    } finally {
      site.lastAt = Date.now()
    }
  }
  /** What robots.txt lets every visitor read; a missing one lets them read everything, one that cannot be read is why nothing is read now. */
  async function robotsOf(origin: string, site: Site): Promise<((path: string) => boolean) | string> {
    const response = await fetchIn(site, `${origin}/robots.txt`, 'text/plain')
    if (typeof response === 'string') return `its robots.txt could not be read: ${response}`
    if (response.status >= 400 && response.status < 500 && response.status !== 429) return () => true
    if (!response.ok) return `its robots.txt answered ${response.status}`
    return robotsAllow(await response.text())
  }
  return async (url) => {
    const { origin, pathname, search } = new URL(url)
    const site = siteOf(origin)
    site.allows ??= robotsOf(origin, site)
    const allows = await site.allows
    if (typeof allows === 'string') return { kind: 'not_now', why: allows }
    if (!allows(pathname + search)) return { kind: 'unreadable', why: 'its robots.txt asks visitors not to read it' }
    const response = await fetchIn(site, url, 'text/html')
    if (typeof response === 'string') return { kind: 'not_now', why: response }
    if (response.status === 429 || response.status >= 500) return { kind: 'not_now', why: `it answered ${response.status}` }
    if (!response.ok) return { kind: 'unreadable', why: `it answered ${response.status}` }
    if (!(response.headers.get('content-type') ?? '').includes('html')) return { kind: 'unreadable', why: 'it is not a web page' }
    const html = (await response.text()).slice(0, HTML_MAX)
    if (pageText(html).length < TEXT_MIN) return { kind: 'unreadable', why: 'it shows almost no text without JavaScript' }
    return { kind: 'read', url: response.url || url, html }
  }
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
}
