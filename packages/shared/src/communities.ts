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

/** Whether two names are one community: a subreddit's name has no case (r/N8N is r/n8n). */
export function sameCommunity(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

/** A community's rules are read again once they are this old. */
export const COMMUNITY_RULES_TTL_MS = 7 * 24 * 3_600_000

/** How far back the account's page counts what the listener read and kept in each place. */
export const LISTEN_COUNTS_DAYS = 30

/** What the listener read in a place over LISTEN_COUNTS_DAYS, and how many of those threads it kept for a reply. */
export interface ListenCount {
  read: number
  kept: number
}

/** How many threads a place must have been read for before keeping none of them says something. */
const QUIET_READ_MIN = 20

/** Whether a place was read often enough and kept nothing: the operator may drop it. */
export function keptNothing(count: ListenCount): boolean {
  return count.read >= QUIET_READ_MIN && count.kept === 0
}

/** Where a thread the listener read was found: in a community it reads, or by a query of Reddit's search. */
export type ListenPlace = { kind: 'community'; name: string } | { kind: 'search'; query: string }
