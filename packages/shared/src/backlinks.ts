import { searchListProblem, tidySearches } from './profile-search'
import { isWebUrl, withScheme } from './workspace'

/**
 * Backlinks (ADR 0014; CONTEXT.md, Backlinks): pages on other sites whose
 * readers may need the sponsor. The workspace keeps what it looks up in
 * Google's results for them, its backlink searches, and the sponsor's
 * affiliate program, which a message to a backlink's site offers as stored.
 * The studio checks both with these words before they are sent, and the
 * backend refuses with the same ones.
 */

/**
 * How many backlink searches the workspace keeps, and how long one may be.
 * A pass asks ten, the ones asked longest ago first, so thirty are each
 * asked within three weeks. First values, not measured.
 */
export const BACKLINK_SEARCH_LIMITS = { count: 30, length: 120 } as const

/** How many backlink searches Claude proposes: a pass and a half, so the operator has some to drop. */
export const BACKLINK_SEARCHES_PROPOSED = 15

/** What is wrong with backlink searches as the workspace would keep them (shared `tidySearches`), in the operator's words; null when the backend takes them. */
export function backlinkSearchesProblem(written: readonly string[]): string | null {
  return searchListProblem(written, BACKLINK_SEARCH_LIMITS, { one: 'backlink search', many: 'backlink searches' })
}

/**
 * Proposed backlink searches made to fit: tidied, one past its length
 * dropped, cut to BACKLINK_SEARCHES_PROPOSED. The sponsor's name is kept:
 * searched outside its own site, it finds the pages that name it (ADR 0014,
 * decision 2). Only a proposal is cut this way, since the operator reads it
 * before it is saved; what the operator writes is refused instead.
 */
export function fitProposedBacklinkSearches(proposed: readonly string[]): string[] {
  return tidySearches(proposed)
    .filter((search) => search.length <= BACKLINK_SEARCH_LIMITS.length)
    .slice(0, BACKLINK_SEARCHES_PROPOSED)
}

/**
 * The backlink search that finds the pages already naming the sponsor: its
 * name in quotes, its own site left out (ADR 0014, decision 2). The website
 * is the workspace's, checked as a web address when it was saved.
 */
export function mentionSearch(sponsorName: string, sponsorUrl: string): string {
  return `"${sponsorName}" -site:${bareHost(sponsorUrl)}`
}

/**
 * The sponsor's affiliate program, as the program itself states it (ADR
 * 0014, decision 5). The commission is kept whole, with its tiers, plan and
 * window, since a message offers it as stored and never as its best rate.
 */
export interface AffiliateProgram {
  /** The page where a site signs up. */
  url: string
  /** The commission, with its tiers, the plans it is paid on and its window, in the program's own terms. */
  commission: string
  /** What someone who signs up through the link gets (a discount), when they get anything. */
  offer?: string
  /** The domain the program's links go through, only when it is not the sponsor's own (an affiliate network's). */
  linkDomain?: string
}

/** The affiliate program as its form holds it: every field as typed, an empty one being absent. */
export type AffiliateProgramText = Required<AffiliateProgram>

/** How long the program's written fields may be: room for a commission in tiers, never an essay. */
export const AFFILIATE_PROGRAM_LIMITS = { commission: 500, offer: 300 } as const

export interface AffiliateProgramProblem {
  field: keyof AffiliateProgram
  message: string
}

/** The program as its form shows it: a stored one, or a blank one. */
export function affiliateProgramText(program: AffiliateProgram | undefined): AffiliateProgramText {
  return {
    url: program?.url ?? '',
    commission: program?.commission ?? '',
    offer: program?.offer ?? '',
    linkDomain: program?.linkDomain ?? '',
  }
}

/** The program as the workspace keeps it: trimmed, the signup page with its scheme, the link domain bare, an empty optional field absent. */
export function tidyAffiliateProgram(text: AffiliateProgramText): AffiliateProgram {
  const offer = text.offer.trim()
  const linkDomain = domainOf(text.linkDomain)
  return {
    url: withScheme(text.url),
    commission: text.commission.trim().replace(/\s+/g, ' '),
    ...(offer === '' ? {} : { offer }),
    ...(linkDomain === null ? {} : { linkDomain }),
  }
}

/** What is wrong with the program as the workspace would keep it (`tidyAffiliateProgram`), each in the operator's words. */
export function affiliateProgramProblems(text: AffiliateProgramText, sponsorUrl: string): AffiliateProgramProblem[] {
  const problems: AffiliateProgramProblem[] = []
  const add = (field: AffiliateProgramProblem['field'], message: string) => problems.push({ field, message })
  const program = tidyAffiliateProgram(text)
  if (!isWebUrl(program.url)) add('url', 'The signup page must be a full address, such as https://example.com/affiliates.')
  if (program.commission === '') add('commission', 'Say what the program pays, as it states it.')
  if (program.commission.length > AFFILIATE_PROGRAM_LIMITS.commission)
    add('commission', `Keep the commission to ${AFFILIATE_PROGRAM_LIMITS.commission} characters.`)
  if ((program.offer ?? '').length > AFFILIATE_PROGRAM_LIMITS.offer)
    add('offer', `Keep what they get to ${AFFILIATE_PROGRAM_LIMITS.offer} characters.`)
  if (text.linkDomain.trim() !== '' && program.linkDomain === undefined)
    add('linkDomain', 'The link domain must be a domain, such as partners.example.com.')
  const sponsorDomain = domainOf(sponsorUrl)
  if (program.linkDomain === sponsorDomain) add('linkDomain', `Leave this empty: links on ${sponsorDomain} are your product’s own.`)
  return problems
}

/** The domain an address or a bare domain names, lowercased, without `www.`; null when it names none. */
export function domainOf(address: string): string | null {
  if (!isWebUrl(withScheme(address))) return null
  const host = bareHost(address)
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null
}

/** The host of a web address, typed with or without its scheme, lowercased and without `www.`. */
export function bareHost(address: string): string {
  return new URL(withScheme(address)).hostname.toLowerCase().replace(/^www\./, '')
}

/** How many backlink searches a pass asks Google, the ones asked longest ago first (ADR 0014, decision 2). */
export const GOOGLE_SEARCHES_PER_PASS = 10

/** The language (`hl`) and country (`gl`) Google is asked in: a prospect pass asks in its segment's (ADR 0020, decision 3). */
export interface GoogleLocale {
  hl: string
  gl: string
}

/** Google's first results page for a search, as a signed-out visitor opens it: in English, or in the locale asked. */
export function googleSearchUrl(q: string, locale?: GoogleLocale): string {
  const where = locale === undefined ? '&hl=en' : `&hl=${encodeURIComponent(locale.hl)}&gl=${encodeURIComponent(locale.gl)}`
  return `https://www.google.com/search?q=${encodeURIComponent(q)}${where}`
}

/** Whether a host is one of the domains or under one (`www.zapier.com` under `zapier.com`), in any case. */
export function hostUnder(host: string, domains: readonly string[]): boolean {
  const lower = host.toLowerCase()
  return domains.some((domain) => {
    const bare = domain.toLowerCase()
    return lower === bare || lower.endsWith(`.${bare}`)
  })
}

/** Whether two results are the same one as Google showed it: the same host, without `www.`, and the same title, in any case. */
export function sameResult(a: { host: string; title: string }, b: { host: string; title: string }): boolean {
  const host = (value: string) => value.toLowerCase().replace(/^www\./, '')
  return host(a.host) === host(b.host) && a.title.trim().toLowerCase() === b.title.trim().toLowerCase()
}
