import { LINK_RELS, hostUnder, registrableDomain, type ContactRoute, type LinkRel } from '@stepradar/shared'
import { htmlText } from '../html'
import { pageText } from '../site/http'

/**
 * What code reads off a backlink's page (ADR 0014, decision 4), so the
 * session is never trusted with it: whether the page links the sponsor or
 * names it, and how its site says it can be reached. Only what the page
 * publishes: an address in a `mailto:` link, a contact form, a page about
 * contact, writing for the site or advertising on it.
 */

interface Link {
  href: string
  text: string
  rel: LinkRel
}

/** Every link of the page with a web or mail address, made absolute against the page's own, with its text and what its `rel` says. */
function linksOf(html: string, pageUrl: string): Link[] {
  const links: Link[] = []
  for (const [, attributes = '', inner = ''] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const raw = attributeOf(attributes, 'href').trim()
    if (raw === '' || raw.startsWith('#') || raw.startsWith('javascript:')) continue
    let href: string
    try {
      href = new URL(raw.replace(/&amp;/g, '&'), pageUrl).href
    } catch {
      continue
    }
    links.push({ href, text: htmlText(inner).replace(/\s+/g, ' ').trim(), rel: relOf(attributes) })
  }
  return links
}

/** An attribute's value as written in a tag, quoted or not; empty when the tag has none. */
function attributeOf(attributes: string, name: 'href' | 'rel'): string {
  const written = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attributes)
  return written?.[1] ?? written?.[2] ?? written?.[3] ?? ''
}

/** What a link's `rel` says, the most held back first when it says several: sponsored or user content before nofollow. */
function relOf(attributes: string): LinkRel {
  const words = attributeOf(attributes, 'rel').toLowerCase().split(/\s+/)
  if (words.includes('sponsored')) return 'sponsored'
  if (words.includes('ugc')) return 'ugc'
  if (words.includes('nofollow')) return 'nofollow'
  return 'followed'
}

/** What code read on a page itself: how it links the sponsor, the link that counts most (null with none), and whether it names it. */
export interface SponsorOnPage {
  link: LinkRel | null
  names: boolean
}

/**
 * Whether the page links the sponsor (a link to its domain, or to the
 * affiliate program's link domain) and whether the text a visitor reads
 * names it, as a word in any case (never a script's or a data block's).
 */
export function sponsorOnPage(html: string, pageUrl: string, sponsor: { name: string; domains: string[] }): SponsorOnPage {
  const rels = linksOf(html, pageUrl)
    .filter(({ href }) => /^https?:/.test(href) && hostUnder(new URL(href).hostname, sponsor.domains))
    .map(({ rel }) => rel)
  // Of several links to the sponsor, the one that counts most: a followed one before any held back.
  const link = LINK_RELS.find((rel) => rels.includes(rel)) ?? null
  const name = sponsor.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const names = name !== '' && new RegExp(`(^|[^\\p{L}\\p{N}])${name}($|[^\\p{L}\\p{N}])`, 'iu').test(pageText(html))
  return { link, names }
}

/** The pages a site's contact is found on, in the order they are worth reading, by their address or their link's text. */
const CONTACT_PAGES: { label: string; pattern: RegExp }[] = [
  { label: 'Contact', pattern: /contact/i },
  { label: 'Write for us', pattern: /write[\s-]*for[\s-]*us|guest[\s-]*post|contribut/i },
  { label: 'Submit a tool', pattern: /submit|add[\s-]*(?:a|your)[\s-]*(?:tool|listing|product)|suggest[\s-]*a[\s-]*tool/i },
  { label: 'Advertise', pattern: /advertis|sponsor|partner/i },
  { label: 'About', pattern: /\babout\b/i },
]

/**
 * The pages an organization's people and addresses are found on (ADR 0020,
 * decision 5): contact, staff or team, and about, in English and the
 * languages a segment is written in, then a German site's legal notice.
 */
export const PROSPECT_CONTACT_PAGES: { label: string; pattern: RegExp }[] = [
  { label: 'Contact', pattern: /contact|kontakt|contacto|contatt|yhteystied/i },
  {
    label: 'Staff',
    pattern:
      /\b(?:staff|team|people|employees|our-people|ansatte|medarbeider|medarbetare|personal|mitarbeiter|medewerkers|equipe|équipe|equipo|henkilöstö)\b/i,
  },
  { label: 'About', pattern: /\babout\b|om-oss|\bom oss\b|über uns|ueber-uns|over-ons|qui-sommes|quienes-somos|meista/i },
  { label: 'Legal notice', pattern: /impressum/i },
]

/** How many linked pages a kept backlink's or prospect's contact is read from (ADR 0014, decision 4; ADR 0020, decision 5). */
const CONTACT_PAGES_READ = 3

/**
 * The site's own pages the page links to as contact, writing for it,
 * submitting to it, advertising or about, in that order, each once: the
 * ones its contact is read from, CONTACT_PAGES_READ at most. A prospect's
 * are read from `PROSPECT_CONTACT_PAGES`.
 */
export function contactPagesOf(html: string, pageUrl: string, kinds = CONTACT_PAGES): { url: string; label: string }[] {
  const site = registrableDomain(new URL(pageUrl).hostname)
  const own = linksOf(html, pageUrl).filter(({ href }) => /^https?:/.test(href) && registrableDomain(new URL(href).hostname) === site)
  const pages: { url: string; label: string }[] = []
  for (const { label, pattern } of kinds) {
    const link = own.find(
      ({ href, text }) => (pattern.test(new URL(href).pathname) || pattern.test(text)) && !pages.some((page) => page.url === bare(href))
    )
    if (link !== undefined && bare(link.href) !== bare(pageUrl)) pages.push({ url: bare(link.href), label })
  }
  return pages.slice(0, CONTACT_PAGES_READ)
}

/** An address without its fragment, so one page is one page. */
function bare(url: string): string {
  const parsed = new URL(url)
  parsed.hash = ''
  return parsed.href
}

/**
 * How the page says its site can be reached: each address in a `mailto:`
 * link, and the page itself when it holds a form with a field to write in
 * (a contact form; a search box or a newsletter's lone email field is none).
 */
export function contactRoutesOn(html: string, pageUrl: string): ContactRoute[] {
  const routes: ContactRoute[] = []
  for (const { href } of linksOf(html, pageUrl)) {
    if (!href.startsWith('mailto:')) continue
    const address = decodeURIComponent(href.slice('mailto:'.length).split('?')[0] ?? '')
      .trim()
      .toLowerCase()
    if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(address) && !routes.some((route) => route.kind === 'email' && route.address === address))
      routes.push({ kind: 'email', address, foundOn: bare(pageUrl) })
  }
  const writes = [...html.matchAll(/<form\b[\s\S]*?<\/form>/gi)].some(([form]) => /<textarea\b/i.test(form))
  if (writes) routes.push({ kind: 'form', url: bare(pageUrl) })
  return routes
}

/** Whether two routes reach the site the same way: one address, or one page. */
export function sameRoute(a: ContactRoute, b: ContactRoute): boolean {
  if (a.kind === 'email') return b.kind === 'email' && a.address === b.address
  if (b.kind === 'email') return false
  return a.kind === b.kind && a.url === b.url
}

/** Whether a page says its site takes no submissions, guest posts or link requests (ADR 0014, decision 8). */
export function saysNoSubmissions(text: string): boolean {
  return /\b(?:no longer|do not|don['’]t|does not|doesn['’]t|cannot|can['’]t|will not|won['’]t) (?:accept|take|consider|publish|respond to|reply to)\b[^.]{0,40}\b(?:guest posts?|submissions?|link (?:requests?|exchanges?|insertions?)|sponsored (?:posts?|content)|pitches)/i.test(
    text
  )
}
