import { tidySearches } from './profile-search'
import { DAY_MS } from './words'

/**
 * Prospects (ADR 0020, ADR 0021; CONTEXT.md, Prospects): organizations whose
 * own site Google showed for a segment's prospect search, read as having the
 * problem the sponsor solves, with who to write to as their site publishes
 * it. The studio checks a segment with these words before it is sent, and
 * the backend refuses with the same ones.
 */

/** How many segments the workspace keeps (ADR 0021, decision 4), and how many prospect searches each (ADR 0020, decision 2). First values. */
export const SEGMENTS_MAX = 10
export const PROSPECT_SEARCH_LIMITS = { count: 10, length: 120 } as const

/**
 * How long a segment's lines may be, never a brief: who and why; its signs,
 * how many and how long each; who to write to; and its approach (ADR 0021,
 * decision 3).
 */
export const SEGMENT_LIMITS = { who: 120, need: 300, signs: 4, sign: 120, writeTo: 120, approach: 300 } as const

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
  /** What an organization's page shows when it belongs (ADR 0021, decision 3); none when the segment says none. */
  signs: string[]
  /** The role that owns the work, which a first email is written to; empty when the segment says none. */
  writeTo: string
  /** How a first email to this kind of organization opens (CONTEXT.md, "Approach"); empty when the segment says none. */
  approach: string
}

/** A segment as kept: trimmed, the codes lowercased, its searches and its signs each once. */
export function tidySegment(text: SegmentText): SegmentText {
  const line = (written: string) => written.trim().replace(/\s+/g, ' ')
  return {
    who: line(text.who),
    need: line(text.need),
    language: text.language.trim().toLowerCase(),
    country: text.country.trim().toLowerCase(),
    searches: tidySearches(text.searches),
    signs: tidySearches(text.signs),
    writeTo: line(text.writeTo),
    approach: line(text.approach),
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
  if (segment.signs.length > SEGMENT_LIMITS.signs) return `Keep to ${SEGMENT_LIMITS.signs} signs.`
  const longSign = segment.signs.find((sign) => sign.length > SEGMENT_LIMITS.sign)
  if (longSign !== undefined) return `Keep each sign to ${SEGMENT_LIMITS.sign} characters: "${longSign.slice(0, 40)}…" is longer.`
  if (segment.writeTo.length > SEGMENT_LIMITS.writeTo) return `Keep who to write to to ${SEGMENT_LIMITS.writeTo} characters.`
  if (segment.approach.length > SEGMENT_LIMITS.approach) return `Keep the approach to ${SEGMENT_LIMITS.approach} characters.`
  return null
}

/** A proposed segment made to fit: tidied, searches and signs past their length dropped, every line cut to its limit; null when it still does not fit. */
export function fitProposedSegment(proposed: SegmentText): SegmentText | null {
  const tidy = tidySegment(proposed)
  const segment = {
    ...tidy,
    who: tidy.who.slice(0, SEGMENT_LIMITS.who),
    need: tidy.need.slice(0, SEGMENT_LIMITS.need),
    searches: tidy.searches.filter((search) => search.length <= PROSPECT_SEARCH_LIMITS.length).slice(0, PROSPECT_SEARCH_LIMITS.count),
    signs: tidy.signs.filter((sign) => sign.length <= SEGMENT_LIMITS.sign).slice(0, SEGMENT_LIMITS.signs),
    writeTo: tidy.writeTo.slice(0, SEGMENT_LIMITS.writeTo),
    approach: tidy.approach.slice(0, SEGMENT_LIMITS.approach),
  }
  return segmentProblem(segment) === null ? segment : null
}

/**
 * Where each explorer of a segment research starts from (ADR 0021, decision
 * 1): the work the product does, the competitors' customers, the product's
 * home market, and narrow kinds of organization no rival names. The same
 * for every product.
 */
export const SEGMENT_ANGLES = ['work', 'rivals', 'home', 'narrow'] as const
export type SegmentAngle = (typeof SEGMENT_ANGLES)[number]

/** How many segments one explorer proposes at most, and how many the research keeps as proposed, the most likely first (ADR 0021, decision 1). First values. */
export const SEGMENTS_PER_EXPLORER = 4
export const SEGMENTS_PROPOSED = 8

/** What the judge of a research says of a segment (ADR 0021, decision 1): how likely an organization of that kind becomes a customer, from 0 to 1, and why. */
export interface SegmentJudged {
  likelihood: number
  why: string
}

/** A segment the research proposed, as it waits for the operator (CONTEXT.md, "Proposed segment"). */
export type ProposedSegment = SegmentText & SegmentJudged

/** A likelihood as the Prospects page says it: "likely" from 0.7, "possible" from 0.4, "a long shot" under. */
export function likelihoodWords(likelihood: number): string {
  if (likelihood >= 0.7) return 'Likely'
  if (likelihood >= 0.4) return 'Possible'
  return 'A long shot'
}

/**
 * The segment chat's limits (ADR 0022, decision 1; CONTEXT.md, "Segment
 * chat"): how long one message of the operator's is, how many turns before
 * it Claude reads, and how many questions one answer asks back and how many
 * segments it proposes. First values.
 */
export const SEGMENT_CHAT_LIMITS = { message: 2000, turnsRead: 12, questions: 3, segments: 3 } as const

/** The fit a page needs to be kept: how likely the organization is to have the problem its segment names (ADR 0020, decision 4). A first value. */
export const PROSPECT_FIT_MIN = 0.6

/** How many prospects one pass keeps at most, and how many pages it reads (ADR 0020, decision 4). First values. */
export const PROSPECTS_KEPT_PER_PASS = 5
export const PROSPECT_PAGES_PER_PASS = 20

/** How long a prospect's evidence is, as quoted from its page (ADR 0021, decision 5): long enough to say something, short enough to read at a glance. */
export const PROSPECT_EVIDENCE_LIMITS = { min: 20, max: 300 } as const

/** Text as two copies of the same words compare: one case, one kind of quote mark and dash, no soft hyphens, every run of spaces one space. */
function sameWords(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\u00ad/g, '')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″«»]/g, '"')
    .replace(/[‐‑‒–—―]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Whether a prospect's evidence is on the page it was read from (ADR 0021,
 * decision 5): the same words, whatever their case, quote marks, dashes and
 * spacing, and no shorter than PROSPECT_EVIDENCE_LIMITS.min, so a word or
 * two the page happens to hold does not pass for it.
 */
export function evidenceOnPage(evidence: string, pageText: string): boolean {
  const quoted = sameWords(evidence)
  return quoted.length >= PROSPECT_EVIDENCE_LIMITS.min && sameWords(pageText).includes(quoted)
}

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

/** How many of a prospect's people are kept at most (ADR 0021, decision 6). */
export const PROSPECT_PEOPLE_MAX = 3

/** One of a prospect's people (CONTEXT.md, "People"): as its site publishes them, with why them. */
export interface ProspectPerson {
  name: string
  role: string
  address: string
  foundOn: string
  why: string
}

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

/**
 * What the operator heard from a prospect they wrote to, as they mark it
 * (ADR 0022, decision 4): it wrote back, or it signed up. Stepradar reads
 * neither a mailbox nor the sponsor's signups.
 */
export const PROSPECT_HEARD = ['wrote_back', 'signed_up'] as const
export type ProspectHeardKind = (typeof PROSPECT_HEARD)[number]

/** Where a prospect stands as a segment's results count it: its status, and what was heard once it was written to. */
export type ProspectStanding =
  | { kind: 'new' }
  | { kind: 'contacted'; heard?: { kind: ProspectHeardKind } }
  | { kind: 'let_go'; contacted: { heard?: { kind: ProspectHeardKind } } | null }
  | { kind: 'said_no' }

/**
 * What came of a segment's prospects so far (ADR 0022, decision 4), counted
 * from where each stands, never stored: how many were found, how many wait to
 * be written to, how many were written to, and of those how many wrote back
 * (a signup counts as one), signed up, or said no.
 */
export interface SegmentResults {
  found: number
  waiting: number
  writtenTo: number
  wroteBack: number
  signedUp: number
  saidNo: number
}

export function segmentResultsOf(prospects: readonly { status: ProspectStanding }[]): SegmentResults {
  const results: SegmentResults = { found: prospects.length, waiting: 0, writtenTo: 0, wroteBack: 0, signedUp: 0, saidNo: 0 }
  for (const { status } of prospects) {
    if (status.kind === 'new') {
      results.waiting += 1
      continue
    }
    if (status.kind === 'said_no') {
      results.writtenTo += 1
      results.saidNo += 1
      continue
    }
    const written = status.kind === 'contacted' ? status : status.contacted
    if (written === null) continue
    results.writtenTo += 1
    if (written.heard !== undefined) results.wroteBack += 1
    if (written.heard?.kind === 'signed_up') results.signedUp += 1
  }
  return results
}

/**
 * When a pointer speaks (CONTEXT.md, "Pointer"; ADR 0022, decision 5): a
 * prospect written to this many days ago with nothing marked counts as not
 * heard from, a segment is silent once this many of them never wrote back,
 * and the inbox shows at most this many pointers.
 */
export const POINTERS = { unheardDays: 14, silentAfter: 8, shown: 3 } as const

/** A segment's results in a line, as the Prospects page and the segment chat say them; null while nothing was found for it. */
export function segmentResultsWords(results: SegmentResults): string | null {
  if (results.found === 0) return null
  const parts = [`${results.found} found`]
  if (results.waiting > 0) parts.push(`${results.waiting} to write to`)
  if (results.writtenTo > 0) parts.push(`${results.writtenTo} written to`)
  if (results.wroteBack > 0) parts.push(`${results.wroteBack} wrote back`)
  if (results.signedUp > 0) parts.push(`${results.signedUp} signed up`)
  if (results.saidNo > 0) parts.push(`${results.saidNo} said no`)
  return parts.join(' · ')
}

/** Email addresses written out in a page's text, lowercased, each once: many sites publish them without a `mailto:` link. */
export function addressesIn(text: string): string[] {
  const found = text.match(/[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi) ?? []
  return [...new Set(found.map((address) => address.toLowerCase().replace(/\.$/, '')))].filter(
    (address) => !/\.(?:png|jpe?g|gif|svg|webp)$/.test(address)
  )
}
