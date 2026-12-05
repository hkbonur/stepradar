import { tidySearches, searchListProblem } from './profile-search'
import { namesWord } from './backlink-outreach'
import { DAY_MS, plural } from './words'

/**
 * AI answers (ADR 0015): what Google's AI Overview tells a signed-out
 * visitor for each of the workspace's AI questions, and what code reads in
 * it. The backend keeps by these rules, and the studio shows them in the
 * same words.
 */

/** How many AI questions the workspace keeps, and how long each may be: a pass asks every one, once a week. First values. */
export const AI_QUESTION_LIMITS = { count: 10, length: 200 } as const

/** What is wrong with AI questions as the workspace would keep them (shared `tidySearches`), in the operator's words; null when the backend takes them. */
export function aiQuestionsProblem(written: readonly string[]): string | null {
  return searchListProblem(written, AI_QUESTION_LIMITS, { one: 'AI question', many: 'AI questions' })
}

/** Proposed AI questions made to fit: tidied, one past its length dropped, cut to the most the workspace keeps. */
export function fitProposedAiQuestions(proposed: readonly string[]): string[] {
  return tidySearches(proposed)
    .filter((question) => question.length <= AI_QUESTION_LIMITS.length)
    .slice(0, AI_QUESTION_LIMITS.count)
}

/**
 * The protocol from which the extension reads Google's AI Overview (ADR
 * 0015, decision 8). Until Stepradar speaks it, an AI answer pass in real
 * mode is refused: the reader waits on a signed-out read of the page.
 */
export const AI_OVERVIEW_PROTOCOL = 8

/** How long after an AI answer pass the next runs by itself (ADR 0015, decision 3). */
export const AI_ANSWER_PASS_EVERY_MS = 7 * DAY_MS

/**
 * How long after one pass that reads Google started the other weekly pass
 * waits (ADR 0015, decision 4): both read Google from the operator's
 * address. A first value.
 */
export const GOOGLE_PASS_GAP_MS = 6 * 3_600_000

/** A page an AI Overview cites, as the extension read it: its title and address. */
export interface AiCitation {
  title: string
  url: string
}

/** What an AI Overview names, read by code from its text (ADR 0015, decision 5): the sponsor, and which of the profile's competitors. */
export function namedInAnswer(
  text: string,
  sponsorName: string,
  competitors: readonly string[]
): { namesSponsor: boolean; competitorsNamed: string[] } {
  return {
    namesSponsor: namesWord(text, sponsorName, false),
    competitorsNamed: competitors.filter((competitor) => namesWord(text, competitor, false)),
  }
}

/** An AI answer as the studio says it, as measured (ADR 0015, decision 5). */
export function aiAnswerWords(
  overview: { kind: 'none' } | { kind: 'shown'; namesSponsor: boolean; competitorsNamed: readonly string[] },
  sponsorName: string
): string {
  if (overview.kind === 'none') return 'Google showed no AI Overview'
  if (overview.namesSponsor) return `Names ${sponsorName}`
  const others = overview.competitorsNamed
  if (others.length === 0) return `Leaves ${sponsorName} out`
  const named = others.length === 1 ? others[0] : `${others.slice(0, -1).join(', ')} and ${others.at(-1)}`
  return `Leaves ${sponsorName} out; names ${named}`
}

/** How an AI answer pass ended, as the AI answers page says it. */
export function aiAnswerPassWords(pass: { asked: number; shown: number; named: number }, sponsorName: string): string {
  const asked = `Asked ${pass.asked} ${plural(pass.asked, 'AI question', 'AI questions')}`
  if (pass.shown === 0) return `${asked}: Google showed no AI Overview.`
  return `${asked}: Google showed an AI Overview for ${pass.shown}, and ${pass.named} ${plural(pass.named, 'names', 'name')} ${sponsorName}.`
}
