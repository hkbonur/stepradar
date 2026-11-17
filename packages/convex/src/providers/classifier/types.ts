import type { HeardFit, Platform, ReplyOrigin, SelfPromotion, StuckWith } from '@stepradar/shared'
import type { ClassifierExample } from '../../core/replies'

/** One account's heard posts, with what the classifier reads them against: the niche, the pillars and the sponsor. */
export interface ClassifyBrief {
  platform: Platform
  /** Where the account takes part: the platform's name, or a forum's (shared `placeLabel`). */
  placeName: string
  niche: string
  audience: string | undefined
  pillars: string[]
  sponsorName: string
  sponsorPitch: string
  /** The products people compare the sponsor with, and what people call what it does (the sponsor's profile). */
  competitors: string[]
  searchTerms: string[]
  posts: { origin: ReplyOrigin; text: string }[]
  /** Found threads of the account the operator judged (core/replies.ts `classifierExamples`): theirs is the verdict to follow. */
  examples: ClassifierExample[]
}

/**
 * One post as the classifier reads it: its fit, and the competitor of the
 * product profile its author is stuck with, with what they are stuck on, or
 * null (shared switchers.ts).
 */
export interface ClassifiedPost {
  fit: HeardFit
  stuckWith: StuckWith | null
}

/**
 * Sorts what the listener heard (docs/plan.md, slice 3): a read per post, in
 * the posts' order. Fast and cheap, since it reads every heard post.
 */
export interface ClassifierProvider {
  readonly name: string
  classify(brief: ClassifyBrief): Promise<ClassifiedPost[]>
  /** Whether a community's rules let an account name its own product, and why (docs/plan.md, ground rule 3). */
  communityRules(args: {
    platform: Platform
    placeName: string
    community: string
    rules: string
  }): Promise<{ selfPromotion: SelfPromotion; reason: string }>
}
