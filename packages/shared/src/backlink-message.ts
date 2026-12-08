import type { AffiliateProgram } from './backlinks'
import { textSimilarity } from './similarity'
import { DAY_MS } from './words'

/**
 * A message to a backlink's site (ADR 0014, decisions 5 and 8; ADR 0016):
 * drafted when the operator asks, for them to send from their own mailbox.
 * Code holds what can be checked without reading it as an editor would:
 * its subject, length and links, the affiliate line, the closing that lets
 * the site say no, how alike it is to an earlier one, and the weekly budget.
 */

/** The longest message: a short email an editor reads to the end. */
export const BACKLINK_MESSAGE_LIMIT = 1_200

/**
 * How many messages written cold (a first message, the follow-up, asking
 * back) the writer drafts in any seven days (ADR 0014, decision 8; fifteen
 * since the operator's answers of 2026-12-05).
 */
export const BACKLINK_MESSAGES_PER_WEEK = 15

const BACKLINK_MESSAGE_WINDOW_MS = 7 * DAY_MS

/** How alike two messages may be before the later one is written again (shared `textSimilarity`). A first value. */
const BACKLINK_MESSAGE_SIMILARITY_MAX = 0.35

/** The longest subject line: what a mail app shows before it cuts the rest. */
export const BACKLINK_SUBJECT_LIMIT = 80

/**
 * The affiliate program's terms as an answer to a site that asked for money
 * offers them, in code's words around the program's own, so they are never
 * shortened or reworded (ADR 0014, decision 5); null when the workspace
 * keeps none. A first message names only the program and its link (ADR
 * 0016).
 */
export function programParagraph(sponsorName: string, program: AffiliateProgram | null): string | null {
  if (program === null) return null
  // The program's own words may end their sentence; the paragraph ends it once.
  const unstopped = (words: string) => words.trim().replace(/[.!]+$/, '')
  const offer = program.offer === undefined ? '' : ` Someone who signs up through your link gets ${unstopped(program.offer)}.`
  return `If it fits your readers, ${sponsorName}'s affiliate program pays ${unstopped(program.commission)}. You can join at ${program.url}.${offer}`
}

/** A message as the operator sends it: the writer's words, then the program's terms where an answer offers them. */
export function messageAsSent(text: string, program: string | null): string {
  return [text.trim(), program].filter((part) => part !== null).join('\n\n')
}

/** What the weekly budget's refusal and the studio say once it is spent; `perWeek` is the budget's size (a prospect's is its own, ADR 0020). */
export function budgetSpentWords(next: number, perWeek: number = BACKLINK_MESSAGES_PER_WEEK): string {
  return `${perWeek} messages were drafted in the last seven days: the next can be drafted on ${new Date(next).toISOString().slice(0, 10)}.`
}

const LINKS = /\bhttps?:\/\/[^\s)>\]]+|\bwww\.[^\s)>\]]+/gi

/**
 * What a message says of the affiliate program: a first message names it
 * once, with its signup link and no terms (`mention`, where one is stored);
 * every other message leaves it out (`none`), and an answer to a site that
 * asked for money gets the terms from code after the writer's text.
 */
export type AffiliateMention = { kind: 'mention'; signupUrl: string } | { kind: 'none' }

/** Figures that are an affiliate program's terms: a rate, an amount, a window. */
const TERMS = /\d\s?%|[$€£]\s?\d|\d\s?(?:usd|eur|gbp)\b|\b\d+[-\s](?:days?|months?)\b/i

/**
 * What the writer's part of a message breaks that code can see: it says
 * something, within the limit, links only the sponsor's site (with the
 * program's signup page where it names the program, and the editor's own
 * page where `pageUrl` gives it), and names the affiliate program as
 * `affiliate` says.
 */
export function backlinkMessageProblems(text: string, sponsorUrl: string, affiliate: AffiliateMention, pageUrl: string | null): string[] {
  if (text.trim() === '') return ['Write the message.']
  const problems: string[] = []
  if (text.length > BACKLINK_MESSAGE_LIMIT)
    problems.push(`A message is at most ${BACKLINK_MESSAGE_LIMIT} characters; this one is ${text.length}.`)
  const allowed = [sponsorUrl, ...(affiliate.kind === 'mention' ? [affiliate.signupUrl] : []), ...(pageUrl === null ? [] : [pageUrl])].map(
    comparableLink
  )
  const others = [...text.matchAll(LINKS)].map(([link]) => link).filter((link) => !allowed.includes(comparableLink(link)))
  if (others.length > 0) problems.push(`Link only ${allowed.join(' and ')}; leave out ${others.join(', ')}.`)
  switch (affiliate.kind) {
    case 'mention': {
      const linked = [...text.matchAll(LINKS)].some(([link]) => comparableLink(link) === comparableLink(affiliate.signupUrl))
      if (!linked || !/affiliate/i.test(text))
        problems.push(`Mention the affiliate program once, in a short line of its own with its link: ${affiliate.signupUrl}`)
      if (paragraphsOf(text).some((paragraph) => /affiliate|commission/i.test(paragraph) && TERMS.test(paragraph)))
        problems.push('Name no commission, rate, amount or window: the terms come later, if they ask.')
      break
    }
    case 'none':
      if (/affiliate|commission/i.test(text)) problems.push('Leave the affiliate program out of this message.')
  }
  return problems
}

function paragraphsOf(text: string): string[] {
  return text.split(/\n\s*\n/).filter((paragraph) => paragraph.trim() !== '')
}

/**
 * The paragraphs of a message the writing guide holds word for word (its
 * greeting, closing or affiliate line): carried as written, so
 * `tooLikeEarlier` leaves them out. A link stands where the guide has its
 * own or a placeholder ("[link]").
 */
export function paragraphsFromGuide(text: string, guide: string): string[] {
  const unlinked = (words: string) => words.toLowerCase().replace(LINKS, '[link]').trim()
  const known = unlinked(guide)
  return paragraphsOf(text).filter((paragraph) => known.includes(unlinked(paragraph)))
}

/** A closing that lets the site say no: not a fit, no worries, no more messages. */
const SAY_NO =
  /\b(?:not a (?:good )?fit|not (?:relevant|for you)|no worries|won['’]?t (?:follow up|write again|reach out again|bother you)|will not (?:follow up|write again)|rather not hear)\b/i

/** What a message written cold breaks in its closing: it gives the site a plain way to say no (ADR 0014, decision 8). */
export function closingProblems(text: string): string[] {
  if (SAY_NO.test(text)) return []
  return [
    'End with a friendly line that lets them say no, as the writing guide closes ("No worries if it’s not a fit. Just let me know and I won’t follow up.").',
  ]
}

/** What a subject line breaks: one is written, on one line, short enough to read whole. */
export function subjectProblems(subject: string): string[] {
  const trimmed = subject.trim()
  if (trimmed === '') return ['Write a subject line.']
  if (/\n/.test(trimmed)) return ['Keep the subject on one line.']
  if (trimmed.length > BACKLINK_SUBJECT_LIMIT)
    return [`A subject is at most ${BACKLINK_SUBJECT_LIMIT} characters; this one is ${trimmed.length}.`]
  return []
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
 * then writes again. What every message carries as written (the program's
 * signup link, a closing copied from the writing guide) is left out of both
 * before they are compared, so it never makes two messages alike.
 */
export function tooLikeEarlier(text: string, earlier: readonly string[], carried: readonly string[]): boolean {
  const own = (message: string) =>
    carried.filter((words) => words.trim() !== '').reduce((rest, words) => rest.split(words.trim()).join(' '), message)
  return earlier.some((before) => textSimilarity(own(text), own(before)) > BACKLINK_MESSAGE_SIMILARITY_MAX)
}

/** When the next message may be drafted, given when the ones in the last week were; null while the budget of `perWeek` has room. */
export function nextMessageAt(draftedAt: readonly number[], now: number, perWeek: number = BACKLINK_MESSAGES_PER_WEEK): number | null {
  const recent = draftedAt.filter((at) => at > now - BACKLINK_MESSAGE_WINDOW_MS).sort((a, b) => a - b)
  if (recent.length < perWeek) return null
  return (recent[recent.length - perWeek] ?? now) + BACKLINK_MESSAGE_WINDOW_MS
}
