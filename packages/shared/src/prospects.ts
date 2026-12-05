import { tidySearches } from './profile-search'
import { DAY_MS, plural } from './words'

/**
 * Prospects (ADR 0020; CONTEXT.md, Prospects): organizations whose own site
 * Google showed for a segment's prospect search, read as having the problem
 * the sponsor solves, with who to write to as their site publishes it. The
 * studio checks a segment with these words before it is sent, and the
 * backend refuses with the same ones.
 */

/** How many segments the workspace keeps, and how many prospect searches each (ADR 0020, decision 2). */
export const SEGMENTS_MAX = 5
export const PROSPECT_SEARCH_LIMITS = { count: 10, length: 120 } as const

/** How long a segment's who and why may be: a line each, never a brief. */
export const SEGMENT_LIMITS = { who: 120, need: 300 } as const

/**
 * The languages a segment searches and writes in, by their code as Google's
 * `hl` takes it. A first list: the operator's own market and its neighbours.
 */
export const SEGMENT_LANGUAGES = {
  en: 'English',
  no: 'Norwegian',
  sv: 'Swedish',
  da: 'Danish',
  fi: 'Finnish',
  de: 'German',
  nl: 'Dutch',
  fr: 'French',
  es: 'Spanish',
  it: 'Italian',
  pt: 'Portuguese',
  pl: 'Polish',
} as const
export type SegmentLanguage = keyof typeof SEGMENT_LANGUAGES

export function isSegmentLanguage(code: string): code is SegmentLanguage {
  return Object.hasOwn(SEGMENT_LANGUAGES, code)
}

/** A segment's language by name, as the operator and the writer read it; a code outside the list as it is. */
export function segmentLanguageName(code: string): string {
  return isSegmentLanguage(code) ? SEGMENT_LANGUAGES[code] : code
}

/** A segment as the operator writes it and the workspace keeps it, without its pass. */
export interface SegmentText {
  who: string
  need: string
  language: string
  /** The country Google is asked from (`gl`), as its two-letter code. */
  country: string
  searches: string[]
}

/** A segment as kept: trimmed, the codes lowercased, its searches each once. */
export function tidySegment(text: SegmentText): SegmentText {
  return {
    who: text.who.trim().replace(/\s+/g, ' '),
    need: text.need.trim().replace(/\s+/g, ' '),
    language: text.language.trim().toLowerCase(),
    country: text.country.trim().toLowerCase(),
    searches: tidySearches(text.searches),
  }
}

/** What is wrong with a segment as it would be kept (`tidySegment`), in the operator's words; null when the backend takes it. */
export function segmentProblem(text: SegmentText): string | null {
  const segment = tidySegment(text)
  if (segment.who === '') return 'Say who the organizations are.'
  if (segment.who.length > SEGMENT_LIMITS.who) return `Keep who they are to ${SEGMENT_LIMITS.who} characters.`
  if (segment.need === '') return 'Say why they need your product.'
  if (segment.need.length > SEGMENT_LIMITS.need) return `Keep why they need it to ${SEGMENT_LIMITS.need} characters.`
  if (!isSegmentLanguage(segment.language)) return 'Pick the language its searches and messages are written in.'
  if (!/^[a-z]{2}$/.test(segment.country)) return 'Give the country Google is asked from as its two-letter code, such as no or us.'
  if (segment.searches.length === 0) return 'Write at least one prospect search.'
  if (segment.searches.length > PROSPECT_SEARCH_LIMITS.count) return `Keep to ${PROSPECT_SEARCH_LIMITS.count} prospect searches.`
  const long = segment.searches.find((search) => search.length > PROSPECT_SEARCH_LIMITS.length)
  if (long !== undefined)
    return `Keep each prospect search to ${PROSPECT_SEARCH_LIMITS.length} characters: "${long.slice(0, 40)}…" is longer.`
  return null
}

/** A proposed segment made to fit: tidied, searches past their length dropped and cut to the limit; null when it still does not fit. */
export function fitProposedSegment(proposed: SegmentText): SegmentText | null {
  const tidy = tidySegment(proposed)
  const segment = {
    ...tidy,
    who: tidy.who.slice(0, SEGMENT_LIMITS.who),
    need: tidy.need.slice(0, SEGMENT_LIMITS.need),
    searches: tidy.searches.filter((search) => search.length <= PROSPECT_SEARCH_LIMITS.length).slice(0, PROSPECT_SEARCH_LIMITS.count),
  }
  return segmentProblem(segment) === null ? segment : null
}

/** How many segments Claude proposes: room for the operator to drop one. */
export const SEGMENTS_PROPOSED = 3

/** The fit a page needs to be kept: how likely the organization is to have the problem its segment names (ADR 0020, decision 4). A first value. */
export const PROSPECT_FIT_MIN = 0.6

/** How many prospects one pass keeps at most, and how many pages it reads (ADR 0020, decision 4). First values. */
export const PROSPECTS_KEPT_PER_PASS = 5
export const PROSPECT_PAGES_PER_PASS = 20

/** How long after a segment's pass the next pass may read it by itself (ADR 0020, decision 3). */
export const PROSPECT_PASS_EVERY_MS = 7 * DAY_MS

/** How many messages to prospects the writer drafts in any seven days (ADR 0020, decision 8). A first value. */
export const PROSPECT_MESSAGES_PER_WEEK = 15

/**
 * Who a prospect's email goes to, as its own site publishes it (ADR 0020,
 * decision 5): a person with their name, role and address; the
 * organization's own address; or its contact form's page.
 */
export type ProspectContact =
  | { kind: 'person'; name: string; role: string; address: string; foundOn: string }
  | { kind: 'address'; address: string; foundOn: string }
  | { kind: 'form'; url: string }

/** A contact as a prospect shows it, with what kind of address it is (ADR 0020, Consequences: a named person may need consent first). */
export function contactWords(contact: ProspectContact): string {
  switch (contact.kind) {
    case 'person':
      return `${contact.name}, ${contact.role} (${contact.address}, a person’s address)`
    case 'address':
      return `${contact.address} (the organization’s address)`
    case 'form':
      return `the contact form at ${contact.url}`
  }
}

/** Where a prospect stands (ADR 0020, decision 7). */
export const PROSPECT_STATUSES = ['new', 'contacted', 'let_go', 'said_no'] as const
export type ProspectStatusKind = (typeof PROSPECT_STATUSES)[number]

/** How the operator reached a prospect: by email, or through its site's form. */
export const PROSPECT_CONTACT_WAYS = ['email', 'form'] as const
export type ProspectContactWay = (typeof PROSPECT_CONTACT_WAYS)[number]

/** How a prospect pass ended, as the Prospects page says it. */
export function prospectPassWords(pass: { searched: number; read: number; kept: number; unresolved: number }): string {
  const parts = [
    `Searched ${pass.searched} ${plural(pass.searched, 'prospect search', 'prospect searches')}`,
    `read ${pass.read} ${plural(pass.read, 'page', 'pages')}`,
    `kept ${pass.kept}`,
  ]
  if (pass.unresolved > 0)
    parts.push(`${pass.unresolved} ${plural(pass.unresolved, 'result', 'results')} Google gave no address for, tried again next pass`)
  return `${parts.join(', ')}.`
}

/** Email addresses written out in a page's text, lowercased, each once: many sites publish them without a `mailto:` link. */
export function addressesIn(text: string): string[] {
  const found = text.match(/[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi) ?? []
  return [...new Set(found.map((address) => address.toLowerCase().replace(/\.$/, '')))].filter(
    (address) => !/\.(?:png|jpe?g|gif|svg|webp)$/.test(address)
  )
}
