import type {
  AccountProposal,
  DiscussionPost,
  Platform,
  ReplyOrigin,
  ReplyThread,
  SponsorProduct,
  SponsorProfile,
  StuckWith,
  Voice,
  VoiceStats,
} from '@stepradar/shared'
import type { WriterMemory } from '../../core/memory'

/** The account as every brief carries it. */
export interface AccountBrief {
  name: string
  handle: string
  platform: Platform
  /** Where it takes part, as the operator reads it: the platform's name, or a forum's (shared `placeLabel`). */
  placeName: string
  niche: string
  /** Who the account talks to; none on an account created before onboarding asked. */
  audience?: string
  tone: string
  bible: string
  pillars: string[]
}

/** The account's learned voice as the writer reads it; null until the analyst learns one, and the draft is written in English in the bible's tone. */
export type WriterVoice = Pick<Voice, 'language' | 'summary' | 'traits' | 'emoji' | 'hashtags'> | null

/**
 * The replies the operator posted lately (core/history.ts `postedLately`),
 * for the writer to move toward: the last texts in the words that went out,
 * newest first, and how much of its drafts the operator changed on average,
 * where that is kept (X and LinkedIn); null elsewhere or before any.
 */
export interface PostedLately {
  texts: string[]
  editShare: number | null
}

/**
 * What the writer asks of a language model for a message to a switcher
 * (core/switchers.ts), drafted only when the operator asks: the post that
 * says they are stuck with a competitor, what they are stuck on, the
 * sponsor, and the account's voice and its rules and facts.
 */
export interface SwitcherMessageBrief {
  account: AccountBrief
  platform: Platform
  /** The post that says so, and who wrote it. */
  thread: { title: string | null; text: string; authorName: string }
  stuckWith: StuckWith
  sponsorName: string
  sponsorPitch: string
  /** Said as written: the message names the sponsor (core/disclosure.ts, rule 1). */
  affiliationLine: string
  memory: WriterMemory
  voice: WriterVoice
  /** What was wrong with the previous draft, on a retry; empty on the first try. */
  problems: string[]
}

/**
 * What the writer asks of a language model for a reply: the thread it
 * answers on the account's platform, in the platform's shape, inside the
 * bible, the voice, the community's rules and the operator's rules and
 * facts, whose rules may tell it to pass on the thread.
 */
export interface ReplyBrief {
  account: AccountBrief
  /** Where the reply goes: the draft's shape and length are the platform's (shared `PLATFORM_DRAFT_SHAPES`, `REPLY_LIMITS`). */
  platform: Platform
  origin: ReplyOrigin
  thread: ReplyThread
  /** The pillar a search matched the thread on; null for a mention, a comment or a paste. */
  pillar: string | null
  sponsorName: string
  /** What the sponsor does, in the operator's one sentence; the writer says it in its own words. */
  sponsorPitch: string
  /** Said as written whenever the draft names the sponsor (core/disclosure.ts, rule 1). */
  affiliationLine: string
  /** Whether the draft may name the sponsor at all: its community allows it and the dial has room (core `mayNameSponsor`). */
  mayNameSponsor: boolean
  /**
   * The name or phrase of the sponsor's profile the thread was found by, and
   * whether it is a product people compare the sponsor with; null when a
   * pillar found it, or it was said to the account.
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
  voice: WriterVoice
  /** The replies the operator posted lately. */
  posted: PostedLately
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
  /** The draft as written: a reply, or talking points where the operator writes the comment. */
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

/** One of the account's own posts as the analyst reads it. */
export interface AccountPostSample {
  parts: string[]
  /** X's language tag for the post; null when X could not tell. */
  lang: string | null
  likes: number
  reposts: number
}

/**
 * What the analyst asks of a language model to learn an account's voice.
 * Everything countable is counted in code first (`stats`); the model writes
 * only the language, the summary and the traits.
 */
export interface VoiceBrief {
  account: AccountBrief
  stats: VoiceStats
  /** The originals with the most likes plus reposts, best first. */
  top: AccountPostSample[]
  /** The newest originals not already in `top`, newest first. */
  newest: AccountPostSample[]
}

export interface VoiceDraft {
  /** A BCP 47 tag such as `en`, `nb`, `tr`. */
  language: string
  summary: string
  /** One to VOICE_TRAITS_MAX recurring moves, each a short phrase. */
  traits: string[]
}

/** What the writer reads to propose how one of the operator's accounts sounds and what it covers, at onboarding. */
export interface ProposalBrief {
  platform: Platform
  /** Where it takes part: the platform's name, or a forum's (shared `placeLabel`). */
  placeName: string
  /** The account's name, as the operator gave it. */
  name: string
  niche: string
  audience: string
  sponsorName: string
  /** What the sponsor does, in the operator's one sentence; the writer says it in its own words. */
  sponsorPitch: string
  /** The accounts the workspace already runs, so a new one does not repeat their angle. */
  roster: { name: string; handle: string; platform: Platform; niche: string }[]
}

/** What the writer reads to propose the sponsor's profile (shared `SponsorProfile`), at setup and on the Providers page. */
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
  learnVoice(brief: VoiceBrief): Promise<VoiceDraft>
  /** A new account for a niche and an audience, which the operator edits before it is created. */
  proposeAccount(brief: ProposalBrief): Promise<AccountProposal>
  /** The sponsor's profile, made to fit (shared `fitSponsorProfile`), which the operator edits before it is saved. */
  proposeProfile(brief: ProfileBrief): Promise<SponsorProfile>
}
