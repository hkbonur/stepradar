/**
 * Communities (CONTEXT.md, "Community"): where an account takes part, a
 * subreddit or a forum's category. The listener meets one when it hears a thread in
 * it, reads its rules, and the classifier says whether they let an account
 * name its own product (docs/plan.md, ground rule 3).
 */

export const SELF_PROMOTION = ['allowed', 'forbidden', 'unknown'] as const
export type SelfPromotion = (typeof SELF_PROMOTION)[number]

export const SELF_PROMOTION_LABELS: Record<SelfPromotion, string> = {
  allowed: 'Self-promotion allowed',
  forbidden: 'No self-promotion',
  unknown: 'Rules say nothing on self-promotion',
}

/** A community's rules are read again once they are this old. */
export const COMMUNITY_RULES_TTL_MS = 7 * 24 * 3_600_000
