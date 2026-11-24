import type {
  AccountProposal,
  DiscussionPost,
  Platform,
  ReplyOrigin,
  ReplyThread,
  SponsorProduct,
  SponsorProfile,
  StuckWith,
} from '@stepradar/shared'
import type { WriterMemory } from '../../core/memory'

/** The account as every brief carries it. */
export interface AccountBrief {
  handle: string
  platform: Platform
  /** Where it takes part, as the operator reads it: the platform's name, or a forum's (shared `placeLabel`). */
  placeName: string
  /** What it talks about and who it talks to. */
  niche: string
  /** Who it is and how it speaks. */
  tone: string
}

/**
 * What the writer asks of a language model for a message to a switcher
 * (core/switchers.ts), drafted only when the operator asks: the post that
 * says they are stuck with a competitor, what they are stuck on, the
 * sponsor, and the account's tone and its rules and facts.
 */
export interface SwitcherMessageBrief {
  /** The account whose tone it is in: the one whose listener found them, or one the operator picked. */
  account: AccountBrief
  /**
   * Where they wrote it: the account's own place, where the operator writes
   * to them from the account; or a competitor community (ADR 0011), where the
   * operator has no account and reaches them by hand elsewhere.
   */
  wroteOn: { kind: 'account' } | { kind: 'competitor_community'; name: string }
  /** The post that says so, and who wrote it. */
  thread: { title: string | null; text: string; authorName: string }
  stuckWith: StuckWith
  sponsorName: string
  sponsorPitch: string
  /** Said as written: the message names the sponsor (core/disclosure.ts, rule 1). */
  affiliationLine: string
  memory: WriterMemory
  /** What was wrong with the previous draft, on a retry; empty on the first try. */
  problems: string[]
}

/**
 * What the writer asks of a language model for a reply: the thread it
 * answers on the account's platform, as a full reply the operator rewrites,
 * inside the tone, the community's rules and the operator's rules and
 * facts, whose rules may tell it to pass on the thread.
 */
export interface ReplyBrief {
  account: AccountBrief
  /** Where the reply goes: its length is the platform's (shared `REPLY_LIMITS`). */
  platform: Platform
  origin: ReplyOrigin
  thread: ReplyThread
  sponsorName: string
  /** What the sponsor does, in the operator's one sentence; the writer says it in its own words. */
  sponsorPitch: string
  /** Said as written whenever the draft names the sponsor (core/disclosure.ts, rule 1). */
  affiliationLine: string
  /** Whether the draft may name the sponsor at all: its community allows it and the dial has room (core `mayNameSponsor`). */
  mayNameSponsor: boolean
  /**
   * The name or phrase of the sponsor's profile the thread was found by, and
   * whether it is a product people compare the sponsor with; null when none
   * found it (a forum's new topic), or it was said to the account.
   */
  names: { term: string; competitor: boolean } | null
  /** The thread's community, by its name on the platform, and its rules as the listener read them; null where it has none. */
  community: { name: string; rules: string } | null
  /**
   * The operator asked for this reply (Write a reply on a post it passed on):
   * it is written whatever the rules say, and it may answer about the sponsor
   * when the post asks.
   */
  operatorAsked: boolean
  memory: WriterMemory
  /** The replies the operator posted lately, newest first, in the words that went out (core/replies.ts `postedLately`). */
  posted: string[]
  /**
   * The rest of the discussion, oldest first, read just before writing: the
   * answers the thread already has, or the thread a comment is part of. Null
   * where the platform's reader reads none, and the writer is told so.
   */
  discussion: DiscussionPost[] | null
  /** What was wrong with the previous draft, on a retry: the rules it broke, or the judge's fix; empty on the first try. */
  problems: string[]
}

/** The reply as the operator posts it, or the writer's reason to pass on the post, in the account's words. */
export type ReplyDraft = { kind: 'reply'; text: string } | { kind: 'skip'; reason: string }

/** A written reply, read against its thread before it reaches the operator. */
export interface ReplyJudgeBrief {
  account: AccountBrief
  thread: ReplyThread
  discussion: DiscussionPost[] | null
  /** The draft as written. */
  draft: string
}

/**
 * The judge's read of a reply: whether it is worth the operator's time to
 * post (it answers what the thread asks, adds what the discussion lacks, and
 * claims nothing a careful practitioner would not stand behind), what it
 * adds in one sentence for the operator, and what the writer should change
 * when it does not pass.
 */
export interface ReplyJudgment {
  passes: boolean
  note: string
  fix: string
}

/** What the writer reads to propose what one of the operator's accounts covers and how it sounds, at setup. */
export interface ProposalBrief {
  platform: Platform
  /** Where it takes part: the platform's name, or a forum's (shared `placeLabel`). */
  placeName: string
  /** The account's handle there, as the operator gave it. */
  handle: string
  sponsorName: string
  /** What the sponsor does, in the operator's one sentence; the writer says it in its own words. */
  sponsorPitch: string
  /** The accounts the workspace already runs, so a new one does not repeat their angle. */
  roster: { handle: string; platform: Platform; niche: string }[]
}

/** What the writer reads to propose the sponsor's profile (shared `SponsorProfile`), at setup and in Settings. */
export interface ProfileBrief extends SponsorProduct {
  /** The words of the sponsor's website (providers/site), or null when it could not be read: the proposal then rests on the name and the pitch. */
  page: string | null
}

export interface LlmProvider {
  readonly name: string
  writeReply(brief: ReplyBrief): Promise<ReplyDraft>
  /** A message to someone stuck with a competitor, for the operator to send by hand. */
  writeSwitcherMessage(brief: SwitcherMessageBrief): Promise<string>
  /** Whether a written reply is worth posting, read as the thread's author and the place's regulars would. */
  judgeReply(brief: ReplyJudgeBrief): Promise<ReplyJudgment>
  /** A new account's niche, tone and affiliation line, from the product, which the operator edits before it is created. */
  proposeAccount(brief: ProposalBrief): Promise<AccountProposal>
  /** The sponsor's profile, made to fit (shared `fitSponsorProfile`), which the operator edits before it is saved. */
  proposeProfile(brief: ProfileBrief): Promise<SponsorProfile>
}
