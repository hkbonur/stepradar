import { PLATFORMS } from './platforms'
import type { SignalSource } from './signals'

/**
 * What worked in the niche (CONTEXT.md, "Round-up"): among the threads the
 * researcher found, the questions people keep asking about one pillar, which
 * a round-up post answers together, read from the account's unused signals.
 */

/** Whether a signal is a thread someone posted on a platform, scored by the reach and the comments it drew (core research `signalOf`). */
export function isThreadSource(source: SignalSource): boolean {
  return PLATFORMS.some((platform) => platform === source)
}

/** Whether a title asks something; the problem log reads comments the same way (core research `logRepeatedQuestions`). */
export function asksSomething(title: string): boolean {
  return title.includes('?')
}

/** A round-up gathers at least this many questions on one pillar, and answers at most this many. */
export const ROUNDUP_QUESTIONS_MIN = 4
export const ROUNDUP_QUESTIONS_MAX = 8

/** A question as the round-up rule reads it: the pillar it is about, and how much it moved. */
export interface PillarQuestion {
  pillar: string
  score: number
}

/**
 * The questions a round-up answers: the pillar with the most of them, at
 * least `ROUNDUP_QUESTIONS_MIN`, the most moved first and at most
 * `ROUNDUP_QUESTIONS_MAX`; a tie goes to the pillar whose questions moved
 * more. Null when no pillar gathered enough.
 */
export function roundupOf<T extends PillarQuestion>(questions: readonly T[]): { pillar: string; questions: T[] } | null {
  const byPillar = new Map<string, T[]>()
  for (const question of questions) byPillar.set(question.pillar, [...(byPillar.get(question.pillar) ?? []), question])
  let best: { pillar: string; questions: T[]; moved: number } | null = null
  for (const [pillar, asked] of byPillar) {
    if (asked.length < ROUNDUP_QUESTIONS_MIN) continue
    const moved = asked.reduce((sum, question) => sum + question.score, 0)
    if (best === null || asked.length > best.questions.length || (asked.length === best.questions.length && moved > best.moved)) {
      best = { pillar, questions: asked, moved }
    }
  }
  if (best === null) return null
  return { pillar: best.pillar, questions: [...best.questions].sort((a, b) => b.score - a.score).slice(0, ROUNDUP_QUESTIONS_MAX) }
}
