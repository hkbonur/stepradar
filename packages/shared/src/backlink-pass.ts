import { DAY_MS, plural } from './words'

/**
 * What a backlink pass keeps and how a backlink is shown (ADR 0014,
 * decisions 1, 3, 4 and 6): the kinds of page where a listing is natural,
 * the order Google's position and Tranco's traffic rank give, and where a
 * backlink stands. The backend keeps by these rules, and the studio shows
 * them in the same words.
 */

/** The pages a backlink can be, the only ones where a listing is natural (ADR 0014, decision 8). */
export const BACKLINK_KINDS = ['tool_list', 'guide', 'perk_site', 'directory', 'mention'] as const
export type BacklinkKind = (typeof BACKLINK_KINDS)[number]

export const BACKLINK_KIND_LABELS: Record<BacklinkKind, string> = {
  tool_list: 'List of tools',
  guide: 'Guide that names tools',
  perk_site: 'Perk or deal site',
  directory: 'Directory',
  mention: 'Mention',
}

/** The fit a page needs to be kept: how likely its readers are to need the sponsor (ADR 0014, decision 4). A first value. */
export const BACKLINK_FIT_MIN = 0.6

/** How many backlinks one pass keeps at most, the best first (ADR 0014, decision 4; ten since the operator's answers of 2026-12-05). */
export const BACKLINKS_KEPT_PER_PASS = 10

/**
 * How many pages one pass reads at most, the best placed first; what is
 * left is read by the next pass, since nothing remembers it. Bounds the
 * session's asks within one action's time. A first value.
 */
export const BACKLINK_PAGES_PER_PASS = 25

/** How long a result read is remembered, so a pass reads only what is new (ADR 0014, decision 4). */
export const BACKLINK_RESULTS_KEPT_MS = 90 * DAY_MS

/** How long a domain's traffic rank is kept before Tranco is asked again (ADR 0014, decision 3). */
export const TRAFFIC_RANK_KEPT_MS = 30 * DAY_MS

/** How long a domain written to is not kept again (ADR 0014, decision 8). */
export const DOMAIN_CONTACTED_MS = 365 * DAY_MS

/** How long after a pass the next runs by itself (ADR 0014, decision 2). */
export const BACKLINK_PASS_EVERY_MS = 7 * DAY_MS

/** How often a contacted backlink's page is read again for the sponsor, and for how long after it was contacted (ADR 0014, decision 6). */
export const LIVE_CHECK_EVERY_MS = 7 * DAY_MS
export const LIVE_CHECK_FOR_MS = 8 * 7 * DAY_MS

/** A domain's place in Tranco's ranking of the million most visited (ADR 0014, decision 3), or why it has none. */
export type TrafficRank = { kind: 'ranked'; rank: number } | { kind: 'outside' } | { kind: 'unknown'; why: string }

/** A traffic rank as a backlink shows it, as measured. */
export function trafficRankWords(rank: TrafficRank): string {
  switch (rank.kind) {
    case 'ranked':
      return `Tranco #${rank.rank.toLocaleString('en-US')}`
    case 'outside':
      return 'outside Tranco’s top million'
    case 'unknown':
      return `Tranco not read: ${rank.why}`
  }
}

/**
 * Where a page stood on Google: its best position among the results for a
 * backlink search, or, with `aiOverview`, among the pages Google's AI
 * Overview cites for an AI question (ADR 0015, decision 6).
 */
export interface GooglePlace {
  position: number
  query: string
  aiOverview?: true
}

/** A Google place as a backlink shows it. */
export function googlePlaceWords(place: GooglePlace): string {
  if (place.aiOverview === true) return `Cited by Google’s AI Overview for “${place.query}”`
  return `#${place.position} on Google for “${place.query}”`
}

/**
 * Decision 3's order: Google's position, the best first, then the traffic
 * rank, a ranked domain before one outside the million, and one Tranco did
 * not answer for last.
 */
export function byBacklinkOrder(a: { google: GooglePlace; trafficRank: TrafficRank }, b: typeof a): number {
  if (a.google.position !== b.google.position) return a.google.position - b.google.position
  return rankOrder(a.trafficRank) - rankOrder(b.trafficRank)
}

function rankOrder(rank: TrafficRank): number {
  switch (rank.kind) {
    case 'ranked':
      return rank.rank
    case 'outside':
      return Number.MAX_SAFE_INTEGER - 1
    case 'unknown':
      return Number.MAX_SAFE_INTEGER
  }
}

/** Second-level labels under a country's domain that name no site (`co.uk`, `com.au`), so the site is one label further. */
const COUNTRY_SECOND_LEVELS = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'ne', 'or', 'ltd', 'plc'])

/**
 * Domains that host a site for each of their writers under a name of its
 * own (`ada.substack.com`): each is a site of its own, with its own editor
 * (ADR 0019), so writing to one closes none of the others.
 */
const HOSTING_DOMAINS = new Set([
  'substack.com',
  'beehiiv.com',
  'ghost.io',
  'medium.com',
  'wordpress.com',
  'blogspot.com',
  'github.io',
  'notion.site',
  'webflow.io',
  'hashnode.dev',
])

/** Domains whose pages are many writers' under one name (`medium.com/@ada`, a GitHub repository), besides those that give each a subdomain. */
const SHARED_DOMAINS = new Set(['github.com', 'gitlab.com'])

/**
 * Whether a domain is many people's sites at once (ADR 0019): a hosting
 * domain's own pages, or one whose pages are its writers' by path. One
 * page's owner says nothing of the rest, so its domain is never passed over
 * for that page.
 */
export function hostsManySites(domain: string): boolean {
  return HOSTING_DOMAINS.has(domain) || SHARED_DOMAINS.has(domain)
}

/**
 * The domain a host is registered under, which Tranco ranks and a site is
 * one of: the last two labels, or three under a country's second level
 * (`blog.example.co.uk` is `example.co.uk`). Tranco ranks no subdomain
 * (www.zapier.com and blog.hubspot.com have no rank; zapier.com and
 * hubspot.com do, read 2026-12-05). A writer's site on a hosting domain is
 * its own name under it (`ada.substack.com`), unranked.
 */
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.')
  const [tld = '', second = '', third = ''] = [labels.at(-1), labels.at(-2), labels.at(-3)]
  const hosted = HOSTING_DOMAINS.has(`${second}.${tld}`) && third !== '' && third !== 'www'
  const keep = hosted || (tld.length === 2 && COUNTRY_SECOND_LEVELS.has(second)) ? 3 : 2
  return labels.slice(-keep).join('.')
}

/**
 * How to reach a backlink's site, as it publishes it (ADR 0014, decision 4):
 * an address in a `mailto:` link, a contact form, or a page about writing
 * for it or advertising on it. Never an address guessed from a name.
 */
export type ContactRoute =
  | { kind: 'email'; address: string; foundOn: string }
  | { kind: 'form'; url: string }
  | { kind: 'page'; url: string; label: string }

/**
 * Where a backlink stands (ADR 0014, decision 6): new; contacted; live,
 * once the live check reads the sponsor on its page, never claimed; lost,
 * once a later read finds less than went live; let go, by the operator or
 * by the check eight weeks after contact with nothing found; or said no.
 */
export const BACKLINK_STATUSES = ['new', 'contacted', 'live', 'lost', 'let_go', 'said_no'] as const
export type BacklinkStatusKind = (typeof BACKLINK_STATUSES)[number]

/** What a link's `rel` says to search engines: followed (no rel that holds it back), or held back as nofollow, sponsored or user content. */
export const LINK_RELS = ['followed', 'sponsored', 'ugc', 'nofollow'] as const
export type LinkRel = (typeof LINK_RELS)[number]

/** How a live backlink's page has the sponsor: a link, with its rel, or its name with no link. */
export type LiveFound = { kind: 'linked'; rel: LinkRel } | { kind: 'mention' }

/** What the live check found, as a live backlink says it. */
export function liveWords(found: LiveFound): string {
  if (found.kind === 'mention') return 'names it, with no link'
  return found.rel === 'followed' ? 'links to it' : `links to it, marked ${found.rel}`
}

/** How the operator reached a backlink's site: by email, through its form, or by submitting the sponsor to a directory. */
export const CONTACT_WAYS = ['email', 'form', 'submitted'] as const
export type ContactWay = (typeof CONTACT_WAYS)[number]

/** How a backlink pass ended, as the Backlinks page says it. */
export function passWords(pass: { searched: number; read: number; kept: number; unresolved: number }): string {
  const parts = [
    `Searched ${pass.searched} ${plural(pass.searched, 'backlink search', 'backlink searches')}`,
    `read ${pass.read} ${plural(pass.read, 'page', 'pages')}`,
    `kept ${pass.kept}`,
  ]
  if (pass.unresolved > 0)
    parts.push(`${pass.unresolved} ${plural(pass.unresolved, 'result', 'results')} Google gave no address for, tried again next pass`)
  return `${parts.join(', ')}.`
}
