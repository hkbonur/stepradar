/**
 * Switchers (CONTEXT.md, ADR 0007): people the listener found stuck with one
 * of the sponsor's competitors, kept apart from the replies so the operator
 * can write to them by hand. The writer drafts a message to one only when
 * the operator asks, and Stepradar sends nothing (ADR 0004).
 */

/** What the classifier read: the competitor, as the product profile names it, and what they are stuck on, in a few words. */
export interface StuckWith {
  competitor: string
  problem: string
}

/** New: waiting for the operator. Contacted: the operator wrote to them. Dismissed: the operator let them go. */
export const SWITCHER_STATUSES = ['new', 'contacted', 'dismissed'] as const
export type SwitcherStatus = (typeof SWITCHER_STATUSES)[number]

/**
 * The profile's competitor the classifier named, as the profile spells it;
 * null when it named none of them, which is the classifier's mistake to
 * refuse.
 */
export function profileCompetitor(named: string, competitors: readonly string[]): string | null {
  const wanted = named.trim().toLowerCase()
  return competitors.find((competitor) => competitor.trim().toLowerCase() === wanted) ?? null
}

/** A text compared by its words: lower case, straight quotes and one space between words. */
function comparable(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Whether the classifier's quote is the author's own words: every part of
 * it (an ellipsis may cut it) found in the post, in any case and spacing.
 * A quote the post does not hold is no evidence that its author is stuck.
 */
export function quotedIn(text: string, quote: string): boolean {
  const said = comparable(text)
  const parts = quote
    .split(/\.{3}|\u2026/)
    .map((part) =>
      comparable(part)
        .replace(/^["']+|["'.,;:!?]+$/g, '')
        .trim()
    )
    .filter((part) => part !== '')
  return parts.length > 0 && parts.every((part) => said.includes(part))
}

/** The longest message the writer drafts to a switcher: a few sentences someone reads in their inbox. */
export const SWITCHER_MESSAGE_LIMIT = 600

const LINK = /https?:\/\/|www\./i

/** What a drafted message breaks besides the ground rules: it says something, within the limit, and carries no link (the operator adds one). */
export function messageShapeProblems(text: string): string[] {
  if (text.trim() === '') return ['Write the message.']
  const problems: string[] = []
  if (text.length > SWITCHER_MESSAGE_LIMIT)
    problems.push(`A message is at most ${SWITCHER_MESSAGE_LIMIT} characters; this one is ${text.length}.`)
  if (LINK.test(text)) problems.push('Leave links out of the message; your operator adds one if they want.')
  return problems
}
