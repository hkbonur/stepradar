import type { ClassifierExample, HeardFit, Platform, ReplyOrigin, SelfPromotion, StuckWith } from '@stepradar/shared'

/** One account's heard posts, with what the classifier reads them against: the niche and the sponsor. */
export interface ClassifyBrief {
  platform: Platform
  /** Where the account takes part: the platform's name, or a forum's (shared `placeLabel`). */
  placeName: string
  /** What the account talks about and who it talks to. */
  niche: string
  sponsorName: string
  sponsorPitch: string
  /** The products people compare the sponsor with, and what people call what it does (the sponsor's profile). */
  competitors: string[]
  searchTerms: string[]
  posts: ClassifiedText[]
  /** Found threads of the account the operator judged (core/replies.ts `classifierExamples`): theirs is the verdict to follow. */
  examples: ClassifierExample[]
}

/** A post as the classifier reads it: where it came from, its words, and the first comments under it where they were read. */
export interface ClassifiedText {
  origin: ReplyOrigin
  text: string
  comments?: { author: string; text: string }[]
}

/**
 * Who in a thread is stuck with a competitor of the product profile, with
 * what they are stuck on (shared switchers.ts): its author, or the author
 * of one of its comments, by the comment's index in the post's `comments`.
 */
export type Stuck = { by: 'author'; stuckWith: StuckWith } | { by: 'commenter'; comment: number; stuckWith: StuckWith }

/** One post as the classifier reads it: its fit, and who in it is stuck with a competitor, or null. */
export interface ClassifiedPost {
  fit: HeardFit
  stuck: Stuck | null
}

/**
 * Sorts what the listener heard (docs/plan.md, slice 3): a read per post, in
 * the posts' order. It reads every heard post, so one ask reads them all.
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
