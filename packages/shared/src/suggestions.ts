import type { AgentRole } from './jobs'

/**
 * Suggestions (ADR 0006): what to answer or post next, drawn from a
 * discussion the operator asks the agents for. Nothing is created until the
 * operator takes one.
 */

/** Who speaks in a suggestion discussion, in this order: what people need, what the account already said, what is worth writing. */
export const DISCUSSION_AGENTS = ['researcher', 'analyst', 'writer'] as const satisfies readonly AgentRole[]
export type DiscussionAgent = (typeof DISCUSSION_AGENTS)[number]

/** What one agent said in a discussion. */
export interface DiscussionTurn {
  agent: DiscussionAgent
  text: string
}

/** A reply to a thread someone else started, or a post of the account's own. */
export const SUGGESTION_KINDS = ['reply', 'post'] as const
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number]

export const SUGGESTION_KIND_LABELS: Record<SuggestionKind, string> = {
  reply: 'Reply',
  post: 'Post',
}

/** How many suggestions one discussion ends in, at most: a short list the operator can act on. */
export const SUGGESTIONS_MAX = 5

/** How many of the account's freshest signals a discussion reads. */
export const DISCUSSION_SIGNALS = 20

/** A suggestion as the discussion's last step draws it: what to do, on which signal (by the id the discussion knew it by), and why. */
export interface DrawnSuggestion {
  kind: SuggestionKind
  signal: string
  title: string
  why: string
}

/**
 * The drawn suggestions that hold: each cites a signal the discussion read,
 * a reply only a thread someone can answer, no signal twice, at most
 * SUGGESTIONS_MAX. One that cites nothing stored is left out: a suggestion
 * the operator cannot open is no suggestion.
 */
export function heldSuggestions<Drawn extends DrawnSuggestion>(
  drawn: readonly Drawn[],
  signals: readonly { id: string; thread: boolean }[]
): Drawn[] {
  const known = new Map(signals.map((signal) => [signal.id, signal]))
  const taken = new Set<string>()
  const held: Drawn[] = []
  for (const suggestion of drawn) {
    const signal = known.get(suggestion.signal)
    if (signal === undefined || taken.has(suggestion.signal)) continue
    if (suggestion.kind === 'reply' && !signal.thread) continue
    taken.add(suggestion.signal)
    held.push(suggestion)
  }
  return held.slice(0, SUGGESTIONS_MAX)
}
