import { DAY_MS } from './words'

/**
 * Competitor communities (CONTEXT.md, ADR 0011): a competitor's own help
 * forum, which Stepradar reads only for switchers, since the operator has no
 * account there and cannot answer. Each is read by a reader of its own
 * (packages/convex/src/providers/competitors), so the list is fixed here; the
 * operator turns each on in Settings, once its competitor is in the product
 * profile.
 */
export const COMPETITOR_COMMUNITIES = {
  jotform_answers: { name: 'Jotform answers', competitor: 'Jotform', url: 'https://www.jotform.com/answers/' },
  typeform_community: { name: 'Typeform Community', competitor: 'Typeform', url: 'https://community.typeform.com/' },
} as const satisfies Record<string, { name: string; competitor: string; url: string }>

export type CompetitorSite = keyof typeof COMPETITOR_COMMUNITIES

export const COMPETITOR_SITES = Object.keys(COMPETITOR_COMMUNITIES) as CompetitorSite[]

/** The most new questions one pass reads, so a pass stays a few minutes of polite reading and two asks of the session. */
export const COMPETITOR_PASS_MAX = 20

/** How old a question may be and still be read for a switcher: someone stuck two weeks ago may still be; older is history. */
export const COMPETITOR_QUESTION_FRESH_MS = 14 * DAY_MS

/**
 * What became of a question a pass met once: kept as a switcher, read and
 * not kept, too old to read for one, or passed over (gone from the site, or
 * a topic no one asks in, such as an article). Only the first two count as
 * read.
 */
export const COMPETITOR_QUESTION_OUTCOMES = ['kept', 'not_stuck', 'too_old', 'passed_over'] as const
export type CompetitorQuestionOutcome = (typeof COMPETITOR_QUESTION_OUTCOMES)[number]
