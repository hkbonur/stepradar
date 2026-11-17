/**
 * Communities (CONTEXT.md, "Community"): where an account takes part, a
 * subreddit, Hacker News, or a forum's category. The listener meets one when it hears a thread in
 * it, reads its rules, and the classifier says whether they let an account
 * name its own product (docs/plan.md, ground rule 3).
 */

import type { Platform } from './platforms'

export const SELF_PROMOTION = ['allowed', 'forbidden', 'unknown'] as const
export type SelfPromotion = (typeof SELF_PROMOTION)[number]

export const SELF_PROMOTION_LABELS: Record<SelfPromotion, string> = {
  allowed: 'Self-promotion allowed',
  forbidden: 'No self-promotion',
  unknown: 'Rules say nothing on self-promotion',
}

/** Where a Hacker News story was said: Show HN, Ask HN, or the front page. */
const HACKER_NEWS_COMMUNITIES = ['Show HN', 'Ask HN', 'Hacker News'] as const
type HackerNewsCommunity = (typeof HACKER_NEWS_COMMUNITIES)[number]

/** What a Hacker News title starts with in each place. */
const HACKER_NEWS_PREFIXES: Record<HackerNewsCommunity, string> = {
  'Show HN': 'Show HN: ',
  'Ask HN': 'Ask HN: ',
  'Hacker News': '',
}

/** Where a Hacker News story was said, read from its title: the place whose prefix it starts with, else the front page. */
export function hackerNewsCommunityOfTitle(title: string): HackerNewsCommunity {
  return (
    HACKER_NEWS_COMMUNITIES.find(
      (community) => HACKER_NEWS_PREFIXES[community] !== '' && title.startsWith(HACKER_NEWS_PREFIXES[community])
    ) ?? 'Hacker News'
  )
}

/**
 * The platforms where the listener keeps half of a sweep to the communities
 * it has met (a subreddit, a forum's category), so it hears more where the
 * account already takes part. Hacker News, X and LinkedIn have no such
 * communities to keep to.
 */
const MET_COMMUNITY_PLATFORMS = ['reddit', 'forum'] as const satisfies readonly Platform[]

export function listensInMetCommunities(platform: Platform): boolean {
  return MET_COMMUNITY_PLATFORMS.some((met) => met === platform)
}

/** A community's rules are read again once they are this old. */
export const COMMUNITY_RULES_TTL_MS = 7 * 24 * 3_600_000
