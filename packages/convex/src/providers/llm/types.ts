import type {
  AccountProposal,
  AffiliateProgram,
  BacklinkKind,
  BriefVerdict,
  DiscussionPost,
  GooglePlace,
  LiveFound,
  Platform,
  ReplyOrigin,
  ReplyThread,
  SiteAnswerKind,
  SitePlatform,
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
 * sponsor, who it comes from, and the operator's writing guide.
 */
export interface SwitcherMessageBrief {
  from: SwitcherMessageFrom
  /** The post that says so, and who wrote it. */
  thread: { title: string | null; text: string; authorName: string }
  stuckWith: StuckWith
  sponsorName: string
  sponsorPitch: string
  /** The operator's writing guide for messages to switchers (shared `writingGuideFor`). */
  guide: string
  /** What was wrong with the previous draft, on a retry; empty on the first try. */
  problems: string[]
}

/**
 * Who a message to a switcher comes from: the account whose listener found
 * them, on its own place, in its tone, rules and facts, saying its
 * affiliation line as written; or, for one found in a competitor community
 * (ADR 0011) where the operator has no account, the operator themselves
 * (ADR 0016), who reaches them by hand elsewhere.
 */
export type SwitcherMessageFrom =
  | { kind: 'account'; account: AccountBrief; affiliationLine: string; memory: WriterMemory }
  | { kind: 'founder'; communityName: string }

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
  /** Where Google shows the thread, on a ranked thread (ADR 0018); null on every other. */
  google: GooglePlace | null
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
  /** The operator's writing guide for a reply, or for an answer to a comment (shared `writingGuideFor`). */
  guide: string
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

/**
 * What Claude reads of a reply draft that waits for the operator, to brief
 * them on it or to answer them about it in the draft chat (ADR 0012): the
 * thread and its discussion as the writer was shown them, the community's
 * rules, whether the sponsor may be named here, the account, and the draft
 * as the editor holds it. Not to be confused with `ReplyBrief`, the writer's
 * own prompt input.
 */
export interface DraftAsk {
  account: AccountBrief
  platform: Platform
  thread: ReplyThread
  /** Where Google shows the thread, on a ranked thread (ADR 0018); null on every other. */
  google: GooglePlace | null
  /** What the writer was shown of the discussion; null where nothing read it. */
  discussion: DiscussionPost[] | null
  /** The thread's community, by its name on the platform, and its rules as the listener read them; null where none were read. */
  community: { name: string; rules: string } | null
  sponsorName: string
  sponsorPitch: string
  affiliationLine: string
  /** Whether a reply here may name the sponsor, and why (core/disclosure.ts `sponsorPolicy`). */
  sponsor: { allowed: boolean; why: string }
  memory: WriterMemory
  /** The draft as the editor holds it, which may differ from the one the writer wrote. */
  draft: string
}

/** A brief's ask (CONTEXT.md, "Brief"), and on a retry what was wrong with the last answer. */
export interface BriefAsk extends DraftAsk {
  problems: string[]
}

/** A brief as Claude answers it, before it is checked: the recommendation names "draft" or a variant's label. */
export interface BriefAnswer {
  summary: string
  discussion: string
  rules: string
  verdict: BriefVerdict
  why: string
  variants: { label: string; text: string }[]
  recommended: string
  recommendedWhy: string
  guidance: string[]
}

/** A draft chat's ask (CONTEXT.md, "Draft chat"): the draft's ask, its brief where one was made, the turns before, and the operator's message. */
export interface DraftChatAsk extends DraftAsk {
  brief: BriefAnswer | null
  /** The turns before this one, oldest first, at most DRAFT_CHAT_LIMITS.turnsRead. */
  turns: { operator: string; claude: string }[]
  message: string
  problems: string[]
}

/** Claude's answer in a draft chat: what it says, the questions it asks back, and a revised draft when it proposes one. */
export interface DraftChatAnswer {
  message: string
  questions: string[]
  draft: string | null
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

/**
 * What Claude reads to propose an account's own searches of its site
 * (shared `accountSearchQueries`), at setup and on the account's page.
 */
export interface SearchesBrief extends ProfileBrief {
  platform: SitePlatform
  profile: SponsorProfile
  /** What the account talks about and who it talks to: the people a search should find. */
  niche: string
  /** What each query the account asks now, then each it asked before, read and found over the counts' days; empty before its first sweep. */
  asked: { query: string; read: number; kept: number }[]
}

/** What Claude reads to propose the workspace's AI questions (ADR 0015, decision 2): the product, its website and profile, and the ones saved now. */
export interface AiQuestionsBrief extends ProfileBrief {
  profile: SponsorProfile
  /** The AI questions the workspace keeps now; empty before the operator saves any. */
  saved: string[]
}

/**
 * What Claude reads to propose the workspace's backlink searches (ADR 0014,
 * decision 2), on the Backlinks page: the product, its website and its
 * profile, and the backlink searches saved now.
 */
export interface BacklinkSearchesBrief extends ProfileBrief {
  profile: SponsorProfile
  /** The backlink searches the workspace keeps now; empty before the operator saves any. */
  saved: string[]
}

/**
 * What the writer reads for a message to a backlink's site (ADR 0014,
 * decision 5; ADR 0016), drafted when the operator asks, as the operator
 * themselves: the page and where the sponsor would sit on it, the sponsor,
 * the affiliate program as stored, and the operator's writing guide.
 */
export interface BacklinkMessageBrief {
  page: {
    url: string
    title: string
    kind: BacklinkKind
    /** Who reads it and what they need there, as the session read it. */
    readers: string
    where: string
    competitorsNamed: string[]
    earnsCommissions: boolean
  }
  sponsorName: string
  sponsorUrl: string
  sponsorPitch: string
  /** The sponsor's affiliate program as stored; null when the workspace keeps none. */
  affiliateProgram: AffiliateProgram | null
  /** The operator's writing guide for this purpose: backlink requests, or answers to sites (shared `writingGuideFor`). */
  guide: string
  /** What the message is for: the first, the one follow-up, asking back what the page lost, or an answer to what the site wrote. */
  purpose: BacklinkMessagePurposeBrief
  /** What was wrong with the previous draft, on a retry: the rules it broke, or the judge's fix; empty on the first try. */
  problems: string[]
}

/**
 * What the writer needs for each purpose (shared `BACKLINK_MESSAGE_PURPOSES`):
 * the page's text as read just before writing, for a message that speaks
 * of the page; the first message drafted before, when there was one (the
 * operator may have changed it before sending); what the page had and has
 * now; what the site wrote back, as data, and what the session read it as.
 */
export type BacklinkMessagePurposeBrief =
  | { kind: 'first'; pageText: string }
  | { kind: 'follow_up'; earlier: string | null }
  | { kind: 'ask_back'; found: LiveFound; left: LiveFound | null; pageText: string }
  | { kind: 'answer'; siteAnswer: { text: string; kind: SiteAnswerKind }; earlier: string | null }

/** A purpose as the backend states it before the page is read (core `purposeFor`): a first message and asking back still lack its text. */
export type UnreadBacklinkMessagePurpose =
  | { kind: 'first' }
  | Extract<BacklinkMessagePurposeBrief, { kind: 'follow_up' }>
  | Omit<Extract<BacklinkMessagePurposeBrief, { kind: 'ask_back' }>, 'pageText'>
  | Extract<BacklinkMessagePurposeBrief, { kind: 'answer' }>

/** A message's brief as the backend gathers it (internal/backlinkMessage.ts `messageBrief`), before the page is read. */
export type UnreadBacklinkMessageBrief = Omit<BacklinkMessageBrief, 'purpose' | 'problems'> & { purpose: UnreadBacklinkMessagePurpose }

/**
 * The writer's message: its subject line where it starts a thread (a first
 * message, asking back), null where it goes in one; and its text.
 */
export interface BacklinkMessageDraft {
  subject: string | null
  text: string
}

/** A message read as the site's editor would read it, before it reaches the operator (ADR 0014, decision 8). */
export interface BacklinkMessageJudgeBrief {
  page: BacklinkMessageBrief['page']
  purpose: BacklinkMessagePurposeBrief
  sponsorName: string
  /** Whether the program may be offered: named with its link in a first message, its terms after an answer to a site that asked for money. */
  offersProgram: boolean
  guide: string
  draft: BacklinkMessageDraft
}

/** Whether an editor would answer the message, and what the writer should change when not. */
export interface BacklinkMessageJudgment {
  passes: boolean
  fix: string
}

export interface LlmProvider {
  readonly name: string
  writeReply(brief: ReplyBrief): Promise<ReplyDraft>
  /** A message to someone stuck with a competitor, for the operator to send by hand. */
  writeSwitcherMessage(brief: SwitcherMessageBrief): Promise<string>
  /** A message to a backlink's site, for the operator to send from their own mailbox. */
  writeBacklinkMessage(brief: BacklinkMessageBrief): Promise<BacklinkMessageDraft>
  /** Whether a message to a backlink's site reads as one person writing to one editor about one page. */
  judgeBacklinkMessage(brief: BacklinkMessageJudgeBrief): Promise<BacklinkMessageJudgment>
  /** Whether a written reply is worth posting, read as the thread's author and the place's regulars would. */
  judgeReply(brief: ReplyJudgeBrief): Promise<ReplyJudgment>
  /** A brief on a draft that waits for the operator: the thread, its comments and rules read, a call, alternatives and guidance. */
  briefDraft(ask: BriefAsk): Promise<BriefAnswer>
  /** An answer to the operator about a draft: what Claude says, its questions back, and a revised draft when it has one. */
  chatAboutDraft(ask: DraftChatAsk): Promise<DraftChatAnswer>
  /** A new account's niche, tone and affiliation line, from the product, which the operator edits before it is created. */
  proposeAccount(brief: ProposalBrief): Promise<AccountProposal>
  /** The sponsor's profile, made to fit (shared `fitSponsorProfile`), which the operator edits before it is saved. */
  proposeProfile(brief: ProfileBrief): Promise<SponsorProfile>
  /** An account's own searches of its site, made to fit (shared `fitProposedSearches`), which the operator edits before they are saved. */
  proposeSearches(brief: SearchesBrief): Promise<string[]>
  /** The workspace's backlink searches, made to fit (shared `fitProposedBacklinkSearches`), which the operator edits before they are saved. */
  proposeBacklinkSearches(brief: BacklinkSearchesBrief): Promise<string[]>
  /** The workspace's AI questions, made to fit (shared `fitProposedAiQuestions`), which the operator edits before they are saved. */
  proposeAiQuestions(brief: AiQuestionsBrief): Promise<string[]>
}
