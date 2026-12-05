import type { AffiliateProgram } from './backlinks'
import { textSimilarity } from './similarity'
import { DAY_MS } from './words'

/**
 * A message to a backlink's site (ADR 0014, decisions 5 and 8): drafted
 * when the operator asks, for them to send from their own mailbox. Code
 * holds what can be checked without reading it as an editor would: its
 * length, its links, how alike it is to an earlier one, the weekly budget,
 * and the line that lets the site say no.
 */

/** The longest message: a short email an editor reads to the end. */
export const BACKLINK_MESSAGE_LIMIT = 1_200

/**
 * How many messages written cold (a first message, the follow-up, asking
 * back) the writer drafts in any seven days (ADR 0014, decision 8; fifteen
 * since the operator's answers of 2026-12-05).
 */
export const BACKLINK_MESSAGES_PER_WEEK = 15

export const BACKLINK_MESSAGE_WINDOW_MS = 7 * DAY_MS

/** How alike two messages may be before the later one is written again (shared `textSimilarity`). A first value. */
export const BACKLINK_MESSAGE_SIMILARITY_MAX = 0.35

/** The line every message ends with, as written, so the site can say no once (ADR 0014, decision 8). */
export const BACKLINK_OPT_OUT_LINE = 'If you would rather not hear about this, just say so and I will not write again.'

/**
 * The affiliate program as a message offers it, in code's words around the
 * program's own, so it is never shortened or reworded (ADR 0014, decision
 * 5); null when the workspace keeps none.
 */
export function programParagraph(sponsorName: string, program: AffiliateProgram | null): string | null {
  if (program === null) return null
  // The program's own words may end their sentence; the paragraph ends it once.
  const unstopped = (words: string) => words.trim().replace(/[.!]+$/, '')
  const offer = program.offer === undefined ? '' : ` Someone who signs up through your link gets ${unstopped(program.offer)}.`
  return `If it fits your readers, ${sponsorName}'s affiliate program pays ${unstopped(program.commission)}. You can join at ${program.url}.${offer}`
}

/**
 * A message as the operator sends it: the writer's words, the affiliate
 * program as stored where the message offers it, then, on a message written
 * cold, the line that lets the site say no. An answer to what the site
 * wrote needs no such line: the site is writing already.
 */
export function messageAsSent(text: string, program: string | null, cold: boolean): string {
  return [text.trim(), program, cold ? BACKLINK_OPT_OUT_LINE : null].filter((part) => part !== null).join('\n\n')
}

/** What the weekly budget's refusal and the studio say once it is spent. */
export function budgetSpentWords(next: number): string {
  return `${BACKLINK_MESSAGES_PER_WEEK} messages were drafted in the last seven days: the next can be drafted on ${new Date(next).toISOString().slice(0, 10)}.`
}

const LINKS = /\bhttps?:\/\/[^\s)>\]]+|\bwww\.[^\s)>\]]+/gi

/**
 * What the writer's part of a message breaks that code can see: it says
 * something, within the limit, links only the sponsor's site, and writes
 * neither the affiliate program nor a line about not writing again, which
 * code adds after it, each in the operator's words.
 */
export function backlinkMessageProblems(text: string, links: { sponsorUrl: string; signupUrl: string | null }): string[] {
  if (text.trim() === '') return ['Write the message.']
  const problems: string[] = []
  if (text.length > BACKLINK_MESSAGE_LIMIT)
    problems.push(`A message is at most ${BACKLINK_MESSAGE_LIMIT} characters; this one is ${text.length}.`)
  const allowed = comparableLink(links.sponsorUrl)
  const others = [...text.matchAll(LINKS)].map(([link]) => link).filter((link) => comparableLink(link) !== allowed)
  if (others.length > 0) problems.push(`Link only ${allowed}; leave out ${others.join(', ')}.`)
  if (links.signupUrl !== null && /affiliate|commission/i.test(text))
    problems.push('Leave the affiliate program out: Stepradar adds it after your text, as the program states it.')
  if (/rather not hear|not write (?:to you )?again|unsubscribe/i.test(text))
    problems.push('Leave out a line about not writing again: Stepradar adds its own at the end.')
  return problems
}

/** A link compared without its scheme, `www.`, trailing slash or closing punctuation. */
function comparableLink(link: string): string {
  return link
    .toLowerCase()
    .replace(/[.,;:!?]+$/, '')
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/$/, '')
}

/**
 * Whether a message is too close to one drafted before, which the writer
 * then writes again. What every message carries as written (the
 * affiliation line, the program's commission and offer, the opt-out line)
 * is left out of both before they are compared, so it never makes two
 * messages alike.
 */
export function tooLikeEarlier(text: string, earlier: readonly string[], carried: readonly string[]): boolean {
  const own = (message: string) =>
    [...carried, BACKLINK_OPT_OUT_LINE]
      .filter((words) => words.trim() !== '')
      .reduce((rest, words) => rest.split(words.trim()).join(' '), message)
  return earlier.some((before) => textSimilarity(own(text), own(before)) > BACKLINK_MESSAGE_SIMILARITY_MAX)
}

/** When the next message may be drafted, given when the ones in the last week were; null while the budget has room. */
export function nextMessageAt(draftedAt: readonly number[], now: number): number | null {
  const recent = draftedAt.filter((at) => at > now - BACKLINK_MESSAGE_WINDOW_MS).sort((a, b) => a - b)
  if (recent.length < BACKLINK_MESSAGES_PER_WEEK) return null
  return (recent[recent.length - BACKLINK_MESSAGES_PER_WEEK] ?? now) + BACKLINK_MESSAGE_WINDOW_MS
}
