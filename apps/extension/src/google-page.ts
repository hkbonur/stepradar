/**
 * What Google's results page shows a signed-out visitor, read inside the
 * incognito tab (background.ts runs these with
 * `chrome.scripting.executeScript`), as page.ts reads old.reddit. Chrome
 * sends only a function's source into the tab, so each must use nothing from
 * outside its own body. Types are erased and fine.
 *
 * Read off the page in the operator's incognito window on 2026-12-05 (ADR
 * 0014, amendment): the results under `#rso`, each a link holding an `h3`
 * whose `href` is `/goto?url=…`, in a block whose `cite` shows the host and
 * a breadcrumb ("https://zapier.com › App picks › Best apps"), then the
 * snippet, which may open with the date Google shows ("15 Sept 2026 — ").
 */

/**
 * A result as the page shows it: its title, host and breadcrumb, its snippet
 * and date, and its link (a `/goto` one, signed out). The host is null where
 * the address line names no domain (a forum's result).
 */
export interface GoogleResultSeen {
  title: string
  host: string | null
  breadcrumb: string
  snippet: string
  dateShown: string | null
  href: string
}

export type GooglePage =
  | { kind: 'results'; results: GoogleResultSeen[] }
  // Google's consent page, or its dialog over the results: answered with Reject all (ADR 0014, decision 2).
  | { kind: 'consent' }
  // Google's check for unusual traffic, which Stepradar never answers.
  | { kind: 'check' }
  // Anything else that is not a results page, by its title: it fails the pass, never reads as no results.
  | { kind: 'unreadable'; title: string }

/**
 * The results page as a signed-out visitor sees it. A query Google matched
 * nothing for reads as no results; a page with no `#rso` otherwise is not
 * recognized. A result with no address line, or the same link twice, is
 * left out.
 */
export function readGooglePage(): GooglePage {
  if (location.hostname.startsWith('consent.') || document.querySelector('form[action*="consent.google"]') !== null)
    return { kind: 'consent' }
  if (location.pathname.startsWith('/sorry') || document.querySelector('#captcha-form') !== null) return { kind: 'check' }
  const rso = document.querySelector('#rso')
  if (!location.pathname.startsWith('/search')) return { kind: 'unreadable', title: document.title }
  if (rso === null) {
    const nothing = /did not match any documents/i.test(document.body?.innerText ?? '')
    return nothing ? { kind: 'results', results: [] } : { kind: 'unreadable', title: document.title }
  }
  const DATE =
    /^((?:\d{1,2} [A-Z][a-z]{2,4}\.? \d{4})|(?:[A-Z][a-z]{2,4}\.? \d{1,2}, \d{4})|(?:\d+ (?:minutes?|hours?|days?|weeks?|months?) ago)) [—–-] /
  const seen = new Set<string>()
  const results = [...rso.querySelectorAll('a:has(h3)')].flatMap((link): GoogleResultSeen[] => {
    const href = (link as HTMLAnchorElement).href
    const block = link.closest('.MjjYud') ?? link.closest('[data-hveid]')
    const cite = (block?.querySelector('cite') as HTMLElement | null)?.innerText.trim() ?? ''
    const [site = '', ...crumbs] = cite.split(/\s*›\s*/)
    // A forum's result shows its name or a count there ("Reddit · r/Accounting", "7 answers"), not a domain.
    const named = /^(?:https?:\/\/)?([^/\s]+)/.exec(site)?.[1]?.toLowerCase() ?? ''
    const host = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(named) ? named : null
    const title = (link.querySelector('h3') as HTMLElement | null)?.innerText.trim() ?? ''
    // A link to Google's own pages (a related search) is no result; signed out a result's is /goto, signed in /url.
    const own = /^https:\/\/www\.google\.[a-z.]+\/(?!goto\b|url\b)/.test(href)
    if (href === '' || own || title === '' || seen.has(href)) return []
    seen.add(href)
    // The snippet is what the block says after its address line.
    const all = (block as HTMLElement | null)?.innerText ?? ''
    const after = all.indexOf(cite)
    const text = (after === -1 ? '' : all.slice(after + cite.length))
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\s*Read more$/, '')
    const dated = DATE.exec(text)
    return [
      {
        title,
        host,
        breadcrumb: crumbs.join(' › '),
        snippet: (dated ? text.slice(dated[0].length) : text).slice(0, 500),
        dateShown: dated?.[1] ?? null,
        href,
      },
    ]
  })
  return { kind: 'results', results }
}

/**
 * Whether Google's consent page or dialog has Reject all, the choice that
 * keeps the fewest cookies, and with `press`, presses it just after
 * answering, so the worker hears the page it leads to load.
 */
export function rejectConsent(press: boolean): boolean {
  const button = [...document.querySelectorAll('button, input[type="submit"]')].find(
    (element) => ((element as HTMLElement).innerText || (element as HTMLInputElement).value || '').trim().toLowerCase() === 'reject all'
  )
  if (!(button instanceof HTMLElement)) return false
  if (press) setTimeout(() => button.click(), 0)
  return true
}

/**
 * How the results page saw Google's answer to a `/goto` link: a redirect,
 * which a page cannot read (an `opaqueredirect`), or a page, with its
 * status, its content type, how long it is and its first 200,000 characters,
 * and whether the results still show a link with that address.
 */
export type GotoSeen =
  | { kind: 'redirect' }
  | { kind: 'page'; status: number; contentType: string; length: number; text: string; shown: boolean }

/**
 * Asks for a result's `/goto` link from the results page, the way a click
 * would, without following where it redirects: the page cannot read the
 * redirect, so the extension's worker reads its address off the response
 * (background.ts). Where Google answers with a page instead, the page reads
 * it, and goto.ts says where it sends a visitor.
 */
export async function askGoto(href: string): Promise<GotoSeen> {
  const response = await fetch(href, { redirect: 'manual', credentials: 'include' })
  if (response.type === 'opaqueredirect') return { kind: 'redirect' }
  const text = await response.text()
  return {
    kind: 'page',
    status: response.status,
    contentType: response.headers.get('content-type') ?? '',
    length: text.length,
    text: text.slice(0, 200_000),
    shown: [...document.querySelectorAll('a')].some((link) => link.href === href),
  }
}
