import type {
  BacklinkKind,
  ClassifierExample,
  HeardFit,
  Platform,
  ReplyOrigin,
  SelfPromotion,
  SiteAnswerKind,
  StuckWith,
} from '@stepradar/shared'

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
 * The questions of one competitor community (CONTEXT.md, "Competitor
 * community"), read only for who is stuck with that competitor in a way the
 * sponsor solves (ADR 0011).
 */
export interface CommunityClassifyBrief {
  sponsorName: string
  sponsorPitch: string
  /** The competitor whose own help forum it is, as the product profile names it. */
  competitor: string
  communityName: string
  questions: { title: string; text: string }[]
}

/** An asker stuck with the community's competitor: on what, in a few words, and their own words that show it. */
export interface CommunityStuck {
  problem: string
  quote: string
}

/** The pages a backlink pass read (ADR 0014, decision 4), each as text, with what they are read against: the sponsor and its profile. */
export interface BacklinkPagesBrief {
  sponsorName: string
  sponsorPitch: string
  competitors: string[]
  searchTerms: string[]
  pages: { url: string; text: string }[]
}

/**
 * The session's read of one page (`readBacklink`): its kind, or other; who
 * owns its site and whether they sell a rival; its fit and why; where the
 * sponsor would sit; what it names, says of its date and of commissions;
 * and whether its site takes submissions, or lets anyone list themselves.
 */
/** What the session reads a backlink's site's answer against: the page, the sponsor, and the answer itself, as data. */
export interface SiteAnswerBrief {
  sponsorName: string
  page: { url: string; title: string }
  text: string
}

export interface SiteAnswerRead {
  kind: SiteAnswerKind
  /** What they wrote, in a sentence, for the operator. */
  summary: string
}

/**
 * What a backlink's owner sells, as the session reads it (ADR 0019): a
 * rival of the sponsor; a suite its buyers run their work on with the
 * sponsor's job as one feature; other software; or nothing, an independent
 * site (a reviewer, a publisher, an affiliate site, a directory, a person).
 */
export const BACKLINK_OWNER_SELLS = ['rival', 'suite', 'software', 'nothing'] as const
export type BacklinkOwnerSells = (typeof BACKLINK_OWNER_SELLS)[number]

export interface BacklinkPageRead {
  kind: Exclude<BacklinkKind, 'mention'> | 'other'
  owner: string
  ownerSells: BacklinkOwnerSells
  fit: number
  why: string
  where: string
  competitorsNamed: string[]
  updated: string | null
  earnsCommissions: boolean
  takesNoSubmissions: boolean
  selfServe: boolean
}

/**
 * Sorts what the listener heard (docs/plan.md, slice 3): a read per post, in
 * the posts' order. It reads every heard post, so one ask reads them all.
 */
export interface ClassifierProvider {
  readonly name: string
  classify(brief: ClassifyBrief): Promise<ClassifiedPost[]>
  /** Each question of a competitor community, in order: its asker stuck with that competitor, or null (ADR 0011). */
  readCommunity(brief: CommunityClassifyBrief): Promise<(CommunityStuck | null)[]>
  /** Each page a backlink pass read, in order, BACKLINK_PAGES_PER_ASK at most (ADR 0014, decision 4). */
  readBacklinks(brief: BacklinkPagesBrief): Promise<BacklinkPageRead[]>
  /** What a backlink's site wrote back, as one of the shared kinds, in a sentence. */
  readSiteAnswer(brief: SiteAnswerBrief): Promise<SiteAnswerRead>
  /** Whether a community's rules let an account name its own product, and why (docs/plan.md, ground rule 3). */
  communityRules(args: {
    platform: Platform
    placeName: string
    community: string
    rules: string
  }): Promise<{ selfPromotion: SelfPromotion; reason: string }>
}
