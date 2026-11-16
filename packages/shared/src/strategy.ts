import type { Weekday } from './chat'

/**
 * An account's strategy: the weights the weekly review shares the plan out
 * by, the journal of every change the review or the operator made, and the
 * learnings the writer reads.
 */

/**
 * When the weekly strategy review runs, in UTC: Mondays at 06:30, half an
 * hour before the week is planned, so the plan follows the fresh strategy.
 * The cron schedules it from here and the studio's "next review" line reads it.
 */
export const STRATEGY_REVIEW_SLOT = { dayOfWeek: 'monday', hourUTC: 6, minuteUTC: 30 } as const satisfies {
  dayOfWeek: Weekday
  hourUTC: number
  minuteUTC: number
}

/** What a journal entry records. */
export const JOURNAL_KINDS = ['pillar_weights', 'community_weights', 'concept_swapped'] as const
export type JournalKind = (typeof JOURNAL_KINDS)[number]

export const JOURNAL_KIND_LABELS: Record<JournalKind, string> = {
  pillar_weights: 'Pillar weights',
  community_weights: 'Community weights',
  concept_swapped: 'Concept swapped',
}

/**
 * Who made a change: the account's analyst on its own, its researcher (a
 * last check that swapped a cold concept), or the operator. Also who wrote a
 * memory entry.
 */
export const JOURNAL_ACTORS = ['analyst', 'researcher', 'operator'] as const
export type JournalActor = (typeof JOURNAL_ACTORS)[number]

/** How long a morning brief stays the one the writer reads: a day, plus slack for the cron. */
export const BRIEF_TTL_MS = 26 * 3_600_000

/** The score a problem's candidate signal carries: above almost anything a source finds, since the account met it itself. */
export const PROBLEM_SCORE = 95

/** How many comments must ask the same question before it is a problem. */
export const PROBLEM_REPEAT_MIN = 3

/** How far back the problem log reads comments. */
export const PROBLEM_WINDOW_DAYS = 14

export interface PillarWeight {
  pillar: string
  weight: number
}

/**
 * The weights the planner shares the evergreen slots out by, one per current
 * pillar in pillar order, summing to 1. A stored weight of a current pillar is
 * kept, a pillar without one gets the mean of the others (equal shares when
 * none is stored), and a removed pillar's weight is dropped. The one reading
 * of the stored list: nothing reads it raw.
 */
export function pillarWeights(pillars: readonly string[], stored: readonly PillarWeight[] | undefined): PillarWeight[] {
  if (pillars.length === 0) return []
  const kept = pillars.map((pillar) => ({ pillar, weight: stored?.find((entry) => entry.pillar === pillar)?.weight }))
  const known = kept.flatMap((entry) => (entry.weight === undefined ? [] : [entry.weight]))
  const fill = known.length === 0 ? 1 : known.reduce((sum, weight) => sum + weight, 0) / known.length
  const filled = kept.map((entry) => ({ pillar: entry.pillar, weight: entry.weight ?? fill }))
  const total = filled.reduce((sum, entry) => sum + entry.weight, 0)
  if (total <= 0) throw new Error('stored pillar weights sum to zero; the review never stores a weight under the floor')
  return filled.map((entry) => ({ pillar: entry.pillar, weight: entry.weight / total }))
}

/** What one review moves from the weakest to the strongest, and the least each keeps. */
const WEIGHT_STEP = 0.1
const WEIGHT_FLOOR = 0.1
/** How far ahead the strongest must be, on its score or on the tiebreak, before weight moves. */
const WEIGHT_LEAD = 1.2
/** A pillar or a community needs this many measured items before its score counts. */
const MIN_SCORED_ITEMS = 2

/** A share of the plan the review can move: a pillar's, or a community's. */
export interface NamedWeight {
  name: string
  weight: number
}

/** What a pillar or a community earned over the review's window. */
export interface WeightScore {
  name: string
  /** What it is ranked on: clicks per reach for a pillar, reach per post for a community. */
  score: number
  /** What breaks a tie on the score: reach per post for a pillar; nothing (0) for a community, whose score is its reach. */
  tiebreak: number
  /** The measured items the score is over. */
  items: number
}

export interface PillarScore {
  pillar: string
  /** Clicks per reach. */
  score: number
  /** Reach per post, for pillars that tie on clicks per reach. */
  tiebreak: number
  posts: number
}

/** True when `best` is at least WEIGHT_LEAD times `worst` and strictly above it. */
function leads(best: number, worst: number): boolean {
  if (best <= worst) return false
  return best >= worst * WEIGHT_LEAD
}

/**
 * One review's change to a set of weights: among those with at least two
 * measured items, when the best scores at least 20% above the worst (or ties
 * on score and wins the tiebreak by 20%), 0.1 moves from the worst to the
 * best, never taking one under 0.1. Null when nothing moves.
 */
export function shiftWeights(
  weights: readonly NamedWeight[],
  scores: readonly WeightScore[]
): { weights: NamedWeight[]; change: { up: string; down: string } } | null {
  const order = (name: string) => weights.findIndex((entry) => entry.name === name)
  const measured = scores
    .filter((score) => {
      if (score.items < MIN_SCORED_ITEMS) return false
      return order(score.name) !== -1
    })
    .sort((a, b) => b.score - a.score || b.tiebreak - a.tiebreak || order(a.name) - order(b.name))
  const best = measured[0]
  const worst = measured[measured.length - 1]
  if (!best || !worst || best.name === worst.name) return null
  const ahead = best.score === worst.score ? leads(best.tiebreak, worst.tiebreak) : leads(best.score, worst.score)
  if (!ahead) return null
  const worstEntry = weights.find((entry) => entry.name === worst.name)
  if (!worstEntry) throw new Error(`"${worst.name}" was scored but has no weight`)
  const moved = Math.min(WEIGHT_STEP, worstEntry.weight - WEIGHT_FLOOR)
  // Floating point leaves one at the floor a hair above it; that is no room to move.
  if (moved < 1e-9) return null
  const shifted = weights.map((entry) => {
    if (entry.name === best.name) return { name: entry.name, weight: entry.weight + moved }
    if (entry.name === worst.name) return { name: entry.name, weight: entry.weight - moved }
    return { name: entry.name, weight: entry.weight }
  })
  const total = shifted.reduce((sum, entry) => sum + entry.weight, 0)
  return {
    weights: shifted.map((entry) => ({ name: entry.name, weight: entry.weight / total })),
    change: { up: best.name, down: worst.name },
  }
}

/** `shiftWeights` over the account's pillars (shared `pillarWeights`). */
export function shiftPillarWeights(
  weights: readonly PillarWeight[],
  scores: readonly PillarScore[]
): { weights: PillarWeight[]; change: { up: string; down: string } } | null {
  const shift = shiftWeights(
    weights.map((entry) => ({ name: entry.pillar, weight: entry.weight })),
    scores.map((score) => ({ name: score.pillar, score: score.score, tiebreak: score.tiebreak, items: score.posts }))
  )
  if (!shift) return null
  return { weights: shift.weights.map((entry) => ({ pillar: entry.name, weight: entry.weight })), change: shift.change }
}

/**
 * The pillars of a week's evergreen slots, in slot order: each slot goes to
 * the pillar with the largest `weight * (total + 1) - count`, where total is
 * every prior post plus the slots assigned so far and count is the
 * pillar's. Prior posts count, so the weights hold across weeks. Ties go
 * to the pillar listed first. Only the weighted pillars' counts make the
 * total: a post of a removed pillar says nothing about the current ones.
 */
export function allocatePillars(weights: readonly PillarWeight[], priorCounts: Readonly<Record<string, number>>, slots: number): string[] {
  if (slots <= 0) return []
  if (weights.length === 0) throw new Error('allocating pillars needs at least one weighted pillar')
  const rows = weights.map((entry) => ({ pillar: entry.pillar, weight: entry.weight, count: priorCounts[entry.pillar] ?? 0 }))
  let total = rows.reduce((sum, row) => sum + row.count, 0)
  const out: string[] = []
  for (let slot = 0; slot < slots; slot += 1) {
    let pick: { row: (typeof rows)[number]; need: number } | null = null
    for (const row of rows) {
      const need = row.weight * (total + 1) - row.count
      // Weights that are equal on paper differ in the last bits; treat them as tied, so the first listed wins.
      if (pick === null || need > pick.need + 1e-9) pick = { row, need }
    }
    if (pick === null) throw new Error('pillar allocation picked no pillar')
    out.push(pick.row.pillar)
    pick.row.count += 1
    total += 1
  }
  return out
}
