import { byBacklinkOrder, type GooglePlace, type LiveFound, type TrafficRank } from './backlink-pass'
import { DAY_MS } from './words'

/**
 * What happens after a backlink is kept (ADR 0014, amendment of 2026-12-05,
 * the operator's answers): the messages the writer drafts for its site, the
 * site's answer the operator pastes in, the one follow-up, a live backlink
 * read again for what it lost, and the round-ups that name a competitor
 * first. The backend keeps by these rules and the studio says them in the
 * same words.
 */

/**
 * What a message to a backlink's site is for: the first one; the one
 * follow-up, a week after contact with no answer; asking a site that lost
 * the sponsor to put it back; or an answer to what the site wrote back.
 * The first three are written cold and count in the weekly budget.
 */
export const BACKLINK_MESSAGE_PURPOSES = ['first', 'follow_up', 'ask_back', 'answer'] as const
export type BacklinkMessagePurpose = (typeof BACKLINK_MESSAGE_PURPOSES)[number]

/** Whether a message is written to a site that did not write first, which the weekly budget counts. */
export function writtenCold(purpose: BacklinkMessagePurpose): boolean {
  return purpose !== 'answer'
}

/** Whether a message starts a thread with the site, and so has a subject line: a follow-up and an answer go in one (ADR 0016). */
export function startsThread(purpose: BacklinkMessagePurpose): boolean {
  return purpose === 'first' || purpose === 'ask_back'
}

/** How long after contact, with no answer from the site, the one follow-up may be drafted. */
export const FOLLOW_UP_AFTER_MS = 7 * DAY_MS

/** How often a live backlink's page is read again for what it lost. */
export const LOST_CHECK_EVERY_MS = 30 * DAY_MS

/**
 * What a site wrote back, as the session reads it: yes, a guest post
 * offered or asked for, money asked for the link, a link asked in return, a
 * question, or no (or not to be written to again).
 */
export const SITE_ANSWER_KINDS = ['agreed', 'guest_post', 'wants_payment', 'link_exchange', 'question', 'declined'] as const
export type SiteAnswerKind = (typeof SITE_ANSWER_KINDS)[number]

export const SITE_ANSWER_LABELS: Record<SiteAnswerKind, string> = {
  agreed: 'Agreed',
  guest_post: 'Guest post',
  wants_payment: 'Wants payment',
  link_exchange: 'Link exchange',
  question: 'Question',
  declined: 'Declined',
}

/** The longest site answer the operator pastes in: an email, not a thread. */
export const SITE_ANSWER_LIMIT = 4_000

/** What the writer's answer to a site never offers, read by code: a sum of money, or a link in return (ADR 0014, decision 5). */
export function answerOfferProblems(text: string): string[] {
  const problems: string[] = []
  if (/[$€£]\s?\d|\b\d[\d,.]*\s?(?:usd|eur|gbp|dollars?|euros?|pounds?)\b/i.test(text))
    problems.push('Offer no money for the link: name no sum.')
  if (/\b(?:reciprocal|swap(?:ping)? links?|exchange (?:of )?links?|links? exchange|link back to (?:you|your))\b/i.test(text))
    problems.push('Offer no link in return: answer without naming an exchange.')
  return problems
}

/** Whether a later read found less than a backlink went live with: a link gone (even to a bare mention), or the mention gone. */
export function foundLess(before: LiveFound, now: LiveFound | null): boolean {
  if (now === null) return true
  return before.kind === 'linked' && now.kind === 'mention'
}

/**
 * Whether a word or name stands in a text as a word of its own. A search is
 * typed in any case; a page writes a product's name as the product does, so
 * there `matchCase` keeps "tally up" from naming Tally.
 */
export function namesWord(text: string, name: string, matchCase: boolean): boolean {
  const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return escaped !== '' && new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, matchCase ? 'u' : 'iu').test(text)
}

/**
 * What a round-up is told by: the search it was found for, and once read,
 * the profile's competitors its page names (read by code); and what orders
 * backlinks once read, whether its owner sells no software and whether it
 * earns commissions (ADR 0019).
 */
interface RoundUpFacts {
  google: GooglePlace
  trafficRank: TrafficRank
  competitorsOnPage?: readonly string[]
  independent?: boolean
  earnsCommissions?: boolean
}

/**
 * Whether a page is a round-up worth being on: it names one of the
 * sponsor's competitors (read off the page by code), or was found for a
 * search that names one ("Tally alternatives") before it is read.
 */
export function isRoundUp(item: RoundUpFacts, competitors: readonly string[]): boolean {
  if (item.competitorsOnPage !== undefined && item.competitorsOnPage.length > 0) return true
  return competitors.some((competitor) => namesWord(item.google.query, competitor, false))
}

/**
 * How likely a backlink's owner is to add the sponsor (ADR 0019): an
 * independent site most, and one that earns commissions more still while the
 * sponsor has an affiliate program to offer it; a vendor's site least. A
 * page not read yet, or kept before owners were read, sits between.
 */
function ownerOpenness(item: RoundUpFacts, affiliateProgram: boolean): number {
  if (item.independent === undefined) return 1
  if (!item.independent) return 0
  return affiliateProgram && item.earnsCommissions === true ? 3 : 2
}

/**
 * The order a pass reads and a list shows backlinks in: pages Google's AI
 * Overview cites first (ADR 0015, decision 6), then by their owner (ADR
 * 0019, `ownerOpenness`), then round-ups, then Google's position and
 * Tranco's rank (`byBacklinkOrder`). Before pages are read, only the first,
 * the third and the last tell them apart.
 */
export function byBacklinkPriority(sponsor: { competitors: readonly string[]; affiliateProgram: boolean }) {
  const { competitors, affiliateProgram } = sponsor
  return (a: RoundUpFacts, b: RoundUpFacts): number =>
    Number(b.google.aiOverview === true) - Number(a.google.aiOverview === true) ||
    ownerOpenness(b, affiliateProgram) - ownerOpenness(a, affiliateProgram) ||
    Number(isRoundUp(b, competitors)) - Number(isRoundUp(a, competitors)) ||
    byBacklinkOrder(a, b)
}
