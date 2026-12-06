import { v, type Validator } from 'convex/values'
import {
  ASK_MODELS,
  BRIEF_VERDICTS,
  AGENT_ROLES,
  JOB_KIND_LIST,
  JOB_STATUSES,
  MEMORY_KINDS,
  PLATFORMS,
  FORUM_SOFTWARE,
  HEARD_INTENTS,
  REPLY_ORIGINS,
  SKIP_WHYS,
  SELF_PROMOTION,
  REPLY_STATUSES,
  COMMENT_STATUSES,
  SWITCHER_STATUSES,
  COMPETITOR_SITES,
  COMPETITOR_QUESTION_OUTCOMES,
  BACKLINK_KINDS,
  CONTACT_WAYS,
  PROSPECT_CONTACT_WAYS,
  PROSPECT_HEARD,
  LINK_RELS,
  SITE_ANSWER_KINDS,
  BACKLINK_MESSAGE_PURPOSES,
  WRITING_GUIDE_KINDS,
  type WritingGuideKind,
} from '@stepradar/shared'

/** One validator per shared enum, so the schema and the app read the same list. */
function literals<const T extends readonly string[]>(values: T): Validator<T[number]> {
  const [first, ...rest] = values.map((value) => v.literal(value))
  if (!first) throw new Error('literals() needs at least one value')
  if (rest.length === 0) return first as Validator<T[number]>
  return v.union(first, ...rest) as Validator<T[number]>
}

export const commentStatusValidator = literals(COMMENT_STATUSES)

/** The model an ask names for the subagent that answers it (shared `ASK_MODELS`; ADR 0021, decision 7). */
export const askModelValidator = literals(ASK_MODELS)

/** The sponsor's profile (shared `SponsorProfile`): what a search asks for. */
export const sponsorProfileValidator = v.object({
  competitors: v.array(v.string()),
  searchTerms: v.array(v.string()),
})

export const platformValidator = literals(PLATFORMS)

/** The sponsor's affiliate program, as it states it (shared `AffiliateProgram`, ADR 0014 decision 5). */
export const affiliateProgramValidator = v.object({
  url: v.string(),
  commission: v.string(),
  offer: v.optional(v.string()),
  linkDomain: v.optional(v.string()),
})

/** A domain's traffic rank as measured (shared `TrafficRank`). */
export const trafficRankValidator = v.union(
  v.object({ kind: v.literal('ranked'), rank: v.number() }),
  v.object({ kind: v.literal('outside') }),
  v.object({ kind: v.literal('unknown'), why: v.string() })
)

/** How to reach a backlink's site, as it publishes it (shared `ContactRoute`). */
export const contactRouteValidator = v.union(
  v.object({ kind: v.literal('email'), address: v.string(), foundOn: v.string() }),
  v.object({ kind: v.literal('form'), url: v.string() }),
  v.object({ kind: v.literal('page'), url: v.string(), label: v.string() })
)

export const backlinkKindValidator = literals(BACKLINK_KINDS)
export const contactWayValidator = literals(CONTACT_WAYS)
const contactedValidator = v.object({ at: v.number(), way: contactWayValidator })

/** How a live backlink's page has the sponsor (shared `LiveFound`). */
export const liveFoundValidator = v.union(
  v.object({ kind: v.literal('linked'), rel: literals(LINK_RELS) }),
  v.object({ kind: v.literal('mention') })
)

/**
 * Where a backlink stands (shared `BACKLINK_STATUSES`): new; contacted, when
 * and how, with when the live check last read its page; live, with what the
 * check found; let go, by the operator or by the check, with when it was
 * contacted if it was, since a domain written to is not kept again for a
 * year; or said no, which closes its domain for good. Live and lost
 * keep when it was contacted too, so its domain is never kept again.
 */
export const backlinkStatusValidator = v.union(
  v.object({ kind: v.literal('new') }),
  v.object({ kind: v.literal('contacted'), contacted: contactedValidator, checkedAt: v.union(v.number(), v.null()) }),
  v.object({
    kind: v.literal('live'),
    at: v.number(),
    contacted: contactedValidator,
    found: liveFoundValidator,
    // When the page was last read for what it may have lost (shared LOST_CHECK_EVERY_MS).
    checkedAt: v.number(),
  }),
  // A later read found less than went live: what went live, and what is left (null for nothing).
  v.object({
    kind: v.literal('lost'),
    at: v.number(),
    contacted: contactedValidator,
    found: liveFoundValidator,
    left: v.union(liveFoundValidator, v.null()),
  }),
  v.object({
    kind: v.literal('let_go'),
    at: v.number(),
    by: v.union(v.literal('operator'), v.literal('check')),
    contacted: v.union(contactedValidator, v.null()),
  }),
  v.object({ kind: v.literal('said_no'), at: v.number() })
)

/** A message the writer drafted for a backlink's site, in the account the operator picked. */
// A message drafted to a backlink's site: its text, its subject where it starts a thread (ADR 0016), and when. Messages
// drafted before ADR 0016 keep the account they were written as.
export const draftedMessageValidator = v.object({
  text: v.string(),
  subject: v.optional(v.string()),
  accountId: v.optional(v.id('accounts')),
  draftedAt: v.number(),
})

export const siteAnswerKindValidator = literals(SITE_ANSWER_KINDS)

export const backlinkMessagePurposeValidator = literals(BACKLINK_MESSAGE_PURPOSES)

/**
 * What a backlink's site wrote back, as the operator pasted it, with what
 * the session read it as, and the answer the writer drafted when asked.
 */
export const siteAnswerValidator = v.object({
  text: v.string(),
  kind: siteAnswerKindValidator,
  summary: v.string(),
  at: v.number(),
  answer: v.union(draftedMessageValidator, v.null()),
  // When the operator said they sent the answer; null until then, and while none is drafted.
  sentAt: v.union(v.number(), v.null()),
})

/** When the operator asked a lost backlink's site to put the sponsor back, and what the page had left then. */
export const askedBackValidator = v.object({ at: v.number(), left: v.union(liveFoundValidator, v.null()) })

/** Where a page stood on Google (shared `GooglePlace`): its best position for a backlink search, or among the pages an AI Overview cites for an AI question. */
export const googlePlaceValidator = v.object({ position: v.number(), query: v.string(), aiOverview: v.optional(v.literal(true)) })

/** A backlink as a pass keeps it (core/backlinks.ts `storeBacklinkPass`), before it has a status. */
export const keptBacklinkValidator = v.object({
  url: v.string(),
  title: v.string(),
  // The page's host, and the domain it is registered under (shared `registrableDomain`): a site is written to once.
  host: v.string(),
  domain: v.string(),
  // Its best position on Google's first page, and for which backlink search; or among the pages an AI Overview cites, for which AI question.
  google: googlePlaceValidator,
  trafficRank: trafficRankValidator,
  kind: backlinkKindValidator,
  // How likely its readers are to need the sponsor, from 0 to 1, and why, as the session read the page.
  fit: v.number(),
  why: v.string(),
  // Where the sponsor would sit on the page: a section, a step, an entry.
  where: v.string(),
  // The competitors it names, as the session read them.
  competitorsNamed: v.array(v.string()),
  // The profile's competitors its page names, as code read them: a page naming one is a round-up (shared `isRoundUp`).
  competitorsOnPage: v.array(v.string()),
  // Whether the page names the sponsor already, without linking it (a mention), as code read it.
  namesSponsor: v.boolean(),
  // When the page says it was last updated, as written; null when it says nothing.
  updated: v.union(v.string(), v.null()),
  // Whether the page says it earns commissions from the tools it names.
  earnsCommissions: v.boolean(),
  // Whether its owner sells no software (ADR 0019): an independent site comes first. Unset on backlinks kept before it was read.
  independent: v.optional(v.boolean()),
  // A directory anyone can add a listing to: the operator submits the sponsor there, and no message is drafted.
  selfServe: v.boolean(),
  // How to reach the site, as it publishes it, read once the backlink was kept.
  contacts: v.array(contactRouteValidator),
})

/** What became of a result a backlink pass read (core/backlinks.ts), so no pass reads it again for 90 days. */
export const backlinkResultOutcomeValidator = v.union(
  v.literal('kept'),
  // Read, and not a page to be listed on: its fit, its kind, or the session's read said no.
  v.literal('not_kept'),
  // A competitor of the sponsor owns it, or a vendor whose suite does the sponsor's job (ADR 0019).
  v.literal('rival'),
  // It already links the sponsor.
  v.literal('linked'),
  // It says the site takes no submissions; its domain is closed.
  v.literal('closed'),
  // Its robots.txt turns visitors away, or it could not be read.
  v.literal('unreadable')
)

/** A result a backlink pass read, and what became of it (core/backlinks.ts `ResultRead`). */
export const resultReadValidator = v.union(
  v.object({
    url: v.string(),
    host: v.string(),
    title: v.string(),
    outcome: v.union(v.literal('not_kept'), v.literal('rival'), v.literal('linked'), v.literal('closed'), v.literal('unreadable')),
    why: v.string(),
  }),
  v.object({
    url: v.string(),
    host: v.string(),
    title: v.string(),
    outcome: v.literal('kept'),
    why: v.string(),
    backlink: keptBacklinkValidator,
  })
)

/**
 * How the workspace's last backlink pass stands (ADR 0014, decision 7):
 * waiting on the extension's search of Google, read, with what it read and
 * kept, or failed with why, and the search it failed reading, when Google
 * had answered, so a retry reads that answer again instead of searching.
 */
export const backlinkPassValidator = v.union(
  v.object({ kind: v.literal('running'), startedAt: v.number(), requestId: v.id('requests') }),
  v.object({
    kind: v.literal('read'),
    at: v.number(),
    searched: v.number(),
    read: v.number(),
    kept: v.number(),
    unresolved: v.number(),
  }),
  v.object({
    kind: v.literal('failed'),
    at: v.number(),
    error: v.string(),
    refused: v.boolean(),
    requestId: v.union(v.id('requests'), v.null()),
  })
)

/** A page an AI Overview cites (shared `AiCitation`). */
export const aiCitationValidator = v.object({
  title: v.string(),
  link: v.union(v.object({ kind: v.literal('resolved'), url: v.string() }), v.object({ kind: v.literal('unresolved'), why: v.string() })),
})

/**
 * An AI answer as kept (ADR 0015, decision 1): Google showed no AI Overview,
 * or one with its text, what code read it naming, and the pages it cites.
 */
export const aiOverviewValidator = v.union(
  v.object({ kind: v.literal('none') }),
  v.object({
    kind: v.literal('shown'),
    text: v.string(),
    namesSponsor: v.boolean(),
    competitorsNamed: v.array(v.string()),
    citations: v.array(aiCitationValidator),
  })
)

/**
 * How the workspace's last AI answer pass stands (ADR 0015, decision 7):
 * waiting on the extension's read of Google, read, with how many questions
 * were asked, how many showed an AI Overview and how many named the sponsor,
 * or failed with why. A pass asks nothing of the session, so a failure keeps
 * no answer to read again.
 */
export const aiAnswerPassValidator = v.union(
  v.object({ kind: v.literal('running'), startedAt: v.number(), requestId: v.id('requests') }),
  v.object({ kind: v.literal('read'), at: v.number(), asked: v.number(), shown: v.number(), named: v.number() }),
  v.object({ kind: v.literal('failed'), at: v.number(), error: v.string() })
)

/** The forum a forum account takes part on (shared `Forum`). */
export const forumValidator = v.object({ origin: v.string(), name: v.string(), software: literals(FORUM_SOFTWARE) })
export const agentRoleValidator = literals(AGENT_ROLES)
export const jobStatusValidator = literals(JOB_STATUSES)
export const jobKindValidator = literals(JOB_KIND_LIST)
export const memoryKindValidator = literals(MEMORY_KINDS)
export const replyOriginValidator = literals(REPLY_ORIGINS)
export const skipWhyValidator = literals(SKIP_WHYS)
export const selfPromotionValidator = literals(SELF_PROMOTION)

/** The classifier's read of a heard post (shared `HeardFit`). */
export const heardFitValidator = v.object({
  relevant: v.boolean(),
  intent: literals(HEARD_INTENTS),
  replyWorthy: v.boolean(),
  score: v.number(),
  confidence: v.number(),
  reason: v.string(),
})
export const replyStatusValidator = literals(REPLY_STATUSES)

/** Where a thread the listener read was found (shared `ListenPlace`). */
export const listenPlaceValidator = v.union(
  v.object({ kind: v.literal('community'), name: v.string() }),
  v.object({ kind: v.literal('search'), query: v.string() })
)

/** The competitor someone is stuck with, and on what (shared `StuckWith`). */
export const stuckWithValidator = v.object({ competitor: v.string(), problem: v.string() })
export const switcherStatusValidator = literals(SWITCHER_STATUSES)

/** A competitor community Stepradar can read (shared `COMPETITOR_COMMUNITIES`). */
export const competitorSiteValidator = literals(COMPETITOR_SITES)
export const competitorQuestionOutcomeValidator = literals(COMPETITOR_QUESTION_OUTCOMES)

/** How a competitor community's last pass ended: what it read and kept, or why it failed (core/competitors.ts). */
export const competitorPassValidator = v.union(
  v.object({ kind: v.literal('read'), at: v.number(), read: v.number(), kept: v.number() }),
  v.object({ kind: v.literal('failed'), at: v.number(), error: v.string(), refused: v.boolean() })
)

const threadAuthorValidator = v.object({ handle: v.string(), name: v.string() })

/** The thread a reply answers (shared `ReplyThread`). */
const replyThreadFields = {
  url: v.string(),
  title: v.union(v.string(), v.null()),
  text: v.string(),
  postedAt: v.union(v.number(), v.null()),
  author: v.union(threadAuthorValidator, v.null()),
  reach: v.union(v.number(), v.null()),
  community: v.union(v.string(), v.null()),
}

export const replyThreadValidator = v.object(replyThreadFields)

/** One post of the discussion a reply joins (shared `DiscussionPost`), as the reply keeps it (shared `keptDiscussion`). */
export const discussionPostValidator = v.object({ author: v.string(), text: v.string(), accepted: v.boolean() })

/** A thread the listener heard (shared `HeardThread`), as the listen action hands it to the mutation that keeps it. */
export const heardThreadValidator = v.object({
  ...replyThreadFields,
  postedAt: v.number(),
  author: threadAuthorValidator,
  origin: replyOriginValidator,
  externalId: v.string(),
  names: v.optional(v.string()),
  google: v.optional(googlePlaceValidator),
})

/** A found thread the classifier dropped, as a pass hands it to the store (core/dropped.ts `DroppedRead`). */
export const droppedReadValidator = v.object({
  externalId: v.string(),
  thread: replyThreadValidator,
  names: v.optional(v.string()),
  fit: heardFitValidator,
  reason: v.string(),
  discussion: v.optional(v.array(discussionPostValidator)),
})

/** A comment the comment poll heard (core/comments.ts `HeardComment`). */
export const heardCommentValidator = v.object({
  ...replyThreadFields,
  postedAt: v.number(),
  author: threadAuthorValidator,
  origin: v.literal('comment'),
  externalId: v.string(),
})

/** What the writer made of a heard post (core/replies.ts `WrittenReply`). */
export const writtenReplyValidator = v.union(
  v.object({ kind: v.literal('reply'), text: v.string(), note: v.string() }),
  v.object({ kind: v.literal('skip'), reason: v.string() })
)

/** How a reply went out (shared `Posted`): said with no link, linked, or found by the match. */
export const postedValidator = v.union(
  v.object({ kind: v.literal('said'), at: v.number() }),
  v.object({ kind: v.literal('linked'), at: v.number(), url: v.string(), externalId: v.string() }),
  v.object({ kind: v.literal('found'), at: v.number(), url: v.optional(v.string()), externalId: v.string() })
)

/** One of the account's own items as its platform reader lists it (shared `AccountItem`). */
export const accountItemValidator = v.object({
  externalId: v.string(),
  parts: v.array(v.string()),
  postedAt: v.number(),
  parentId: v.union(v.string(), v.null()),
  url: v.union(v.string(), v.null()),
  community: v.union(v.string(), v.null()),
})

/** What a search of X or LinkedIn asks (shared `SearchFeedAsk`). */
const feedAskFields = { queries: v.array(v.string()), since: v.number(), limit: v.number(), known: v.array(v.string()) }

/** What the extension is asked to do (shared `RequestAsk`), by kind. */
export const requestAskValidator = v.union(
  v.object({
    kind: v.literal('read_subreddit'),
    subreddit: v.string(),
    since: v.number(),
    limit: v.number(),
    known: v.array(v.string()),
    rules: v.boolean(),
  }),
  v.object({
    kind: v.literal('search_reddit'),
    queries: v.array(v.string()),
    since: v.number(),
    limit: v.number(),
    known: v.array(v.string()),
    rulesFresh: v.array(v.string()),
  }),
  v.object({ kind: v.literal('search_x'), ...feedAskFields }),
  v.object({ kind: v.literal('search_linkedin'), ...feedAskFields }),
  v.object({ kind: v.literal('read_threads'), urls: v.array(v.string()), rulesFresh: v.array(v.string()) }),
  v.object({
    kind: v.literal('read_comments'),
    threadId: v.string(),
    subreddit: v.string(),
    items: v.array(v.object({ externalId: v.string(), url: v.string() })),
    rules: v.boolean(),
  }),
  v.object({
    kind: v.literal('search_google'),
    queries: v.array(v.string()),
    passOver: v.array(v.string()),
    known: v.array(v.object({ host: v.string(), title: v.string() })),
    // A prospect pass's search, asked in its segment's language and country (ADR 0020, decision 3).
    for: v.optional(v.literal('prospects')),
    locale: v.optional(v.object({ hl: v.string(), gl: v.string() })),
  }),
  v.object({ kind: v.literal('read_ai_overview'), questions: v.array(v.string()) }),
  v.object({ kind: v.literal('post_reply'), replyId: v.string(), threadUrl: v.string(), subreddit: v.string(), text: v.string() })
)

/** A result on Google's first page (shared `GoogleResult`). */
const googleResultValidator = v.object({
  position: v.number(),
  title: v.string(),
  host: v.string(),
  breadcrumb: v.string(),
  snippet: v.string(),
  dateShown: v.union(v.string(), v.null()),
  link: v.union(
    v.object({ kind: v.literal('resolved'), url: v.string() }),
    v.object({ kind: v.literal('skipped') }),
    v.object({ kind: v.literal('unresolved'), why: v.string() })
  ),
})

/** A Reddit post the extension read whole (shared `RedditPost`). */
const redditPostFields = {
  externalId: v.string(),
  url: v.string(),
  title: v.string(),
  text: v.string(),
  author: threadAuthorValidator,
  postedAt: v.number(),
  comments: v.number(),
  score: v.number(),
  community: v.string(),
  // Its first comments (shared `ThreadComment`); absent on an answer from before protocol 4, which carried none.
  discussion: v.optional(v.array(v.object({ externalId: v.string(), author: v.string(), text: v.string(), url: v.string() }))),
}
const redditPostValidator = v.object(redditPostFields)

/** A post the extension read on X's or LinkedIn's search (shared `FeedPost`). */
const feedPostValidator = v.object({
  externalId: v.string(),
  url: v.string(),
  text: v.string(),
  author: threadAuthorValidator,
  postedAt: v.number(),
  reach: v.number(),
  query: v.string(),
})

/** What the extension answered (shared `RequestAnswer`), checked by `checkRequestAnswer` before it is stored. */
export const requestAnswerValidator = v.union(
  v.object({ kind: v.literal('read_subreddit'), posts: v.array(redditPostValidator), rules: v.union(v.string(), v.null()) }),
  v.object({
    kind: v.literal('search_reddit'),
    posts: v.array(v.object({ ...redditPostFields, query: v.string() })),
    rules: v.array(v.object({ subreddit: v.string(), rules: v.string() })),
  }),
  v.object({ kind: v.literal('search_x'), posts: v.array(feedPostValidator) }),
  v.object({ kind: v.literal('search_linkedin'), posts: v.array(feedPostValidator) }),
  v.object({
    kind: v.literal('read_threads'),
    posts: v.array(v.object({ ...redditPostFields, closed: v.boolean() })),
    rules: v.array(v.object({ subreddit: v.string(), rules: v.string() })),
  }),
  v.object({
    kind: v.literal('read_comments'),
    replies: v.array(
      v.object({
        externalId: v.string(),
        parentId: v.string(),
        author: v.string(),
        text: v.string(),
        url: v.string(),
        postedAt: v.number(),
      })
    ),
    rules: v.union(v.string(), v.null()),
  }),
  v.object({
    kind: v.literal('search_google'),
    searches: v.array(v.object({ query: v.string(), results: v.array(googleResultValidator) })),
  }),
  v.object({
    kind: v.literal('read_ai_overview'),
    questions: v.array(
      v.object({
        question: v.string(),
        overview: v.union(v.object({ text: v.string(), citations: v.array(aiCitationValidator) }), v.null()),
      })
    ),
  }),
  v.object({ kind: v.literal('post_reply'), permalink: v.string(), externalId: v.string(), text: v.string(), already: v.boolean() })
)

/**
 * Where a request stands (shared `REQUEST_STATUSES`): waiting for the
 * extension, claimed by it at a time, answered with what it read, or failed
 * with its reason.
 */
export const requestStatusValidator = v.union(
  v.object({ kind: v.literal('queued') }),
  v.object({ kind: v.literal('claimed'), at: v.number() }),
  v.object({ kind: v.literal('answered'), at: v.number(), answer: requestAnswerValidator }),
  v.object({ kind: v.literal('failed'), at: v.number(), error: v.string() })
)

/** A question a competitor community's reader read whole (providers/competitors `CommunityQuestion`). */
const communityQuestionValidator = v.object({
  externalId: v.string(),
  url: v.string(),
  title: v.string(),
  text: v.string(),
  author: threadAuthorValidator,
  profileUrl: v.union(v.string(), v.null()),
  postedAt: v.number(),
})

/** What a pass made of one question (core/competitors.ts `QuestionRead`), as the action hands it to the store. */
export const questionReadValidator = v.union(
  v.object({ outcome: v.literal('kept'), question: communityQuestionValidator, problem: v.string(), quote: v.string() }),
  v.object({ outcome: v.union(v.literal('not_stuck'), v.literal('too_old'), v.literal('passed_over')), externalId: v.string() })
)

/** A brief on a reply draft (shared `DraftBrief`, CONTEXT.md "Brief"). */
export const draftBriefValidator = v.object({
  summary: v.string(),
  discussion: v.string(),
  rules: v.string(),
  verdict: literals(BRIEF_VERDICTS),
  why: v.string(),
  variants: v.array(v.object({ label: v.string(), text: v.string(), problems: v.array(v.string()) })),
  recommended: v.union(v.object({ kind: v.literal('draft') }), v.object({ kind: v.literal('variant'), index: v.number() })),
  recommendedWhy: v.string(),
  guidance: v.array(v.string()),
  draft: v.string(),
  at: v.number(),
})

/** Where an ask of the session about a draft stands while no answer is kept: asked, or failed with why (core/brief.ts). */
export const draftAskStatusValidator = v.union(
  v.object({ kind: v.literal('asking'), at: v.number() }),
  v.object({ kind: v.literal('failed'), at: v.number(), error: v.string() })
)

/**
 * Claude's answer to a turn of a draft chat: waiting for the session, given
 * (what it says, its questions back, and a revised draft with what in it
 * breaks a rule), or failed with why.
 */
export const draftChatAnswerValidator = v.union(
  v.object({ kind: v.literal('waiting') }),
  v.object({
    kind: v.literal('answered'),
    at: v.number(),
    message: v.string(),
    questions: v.array(v.string()),
    draft: v.optional(v.object({ text: v.string(), problems: v.array(v.string()) })),
  }),
  v.object({ kind: v.literal('failed'), at: v.number(), error: v.string() })
)

// The operator's own writing guides, one per kind of draft they replaced Stepradar's for (shared `WRITING_GUIDE_KINDS`;
// ADR 0016). A kind with none reads Stepradar's.
export const writingGuidesValidator = v.object({
  backlink_request: v.optional(v.string()),
  site_answer: v.optional(v.string()),
  switcher_message: v.optional(v.string()),
  prospect_message: v.optional(v.string()),
  reply: v.optional(v.string()),
  comment_answer: v.optional(v.string()),
} satisfies Record<WritingGuideKind, unknown>)

export const writingGuideKindValidator = literals(WRITING_GUIDE_KINDS)

/** A segment's text, as the operator writes it and a segment research proposes it (shared `SegmentText`). */
export const segmentTextValidator = v.object({
  who: v.string(),
  need: v.string(),
  language: v.string(),
  country: v.string(),
  searches: v.array(v.string()),
  signs: v.array(v.string()),
  writeTo: v.string(),
  approach: v.string(),
})

/** What the judge of a segment research said of a segment (shared `SegmentJudged`; ADR 0021, decision 1). */
export const segmentJudgedValidator = v.object({ likelihood: v.number(), why: v.string() })

/** A segment as a research proposes it (shared `ProposedSegment`). */
export const proposedSegmentValidator = v.object({ ...segmentTextValidator.fields, ...segmentJudgedValidator.fields })

/**
 * Claude's answer to one turn of the segment chat (CONTEXT.md, "Segment
 * chat"; ADR 0022, decisions 1 and 2): waiting; answered with what it said,
 * its questions back, the segments it proposed, each by who it names and the
 * proposed segment it was stored as, and the ones it dropped when asked; or
 * failed with why.
 */
export const segmentChatAnswerValidator = v.union(
  v.object({ kind: v.literal('waiting') }),
  v.object({
    kind: v.literal('answered'),
    at: v.number(),
    message: v.string(),
    questions: v.array(v.string()),
    proposed: v.array(v.object({ who: v.string(), proposalId: v.id('segmentProposals') })),
    // The proposed segments it dropped because the operator asked, by who each names; absent when none.
    dropped: v.optional(v.array(v.string())),
  }),
  v.object({ kind: v.literal('failed'), at: v.number(), error: v.string() })
)

/**
 * How the workspace's last segment research stands (ADR 0021, decisions 1
 * and 2): running since when, done with whether the product's website could
 * be read, or failed with why.
 */
export const segmentResearchValidator = v.union(
  v.object({ kind: v.literal('running'), startedAt: v.number() }),
  v.object({ kind: v.literal('done'), at: v.number(), siteRead: v.boolean() }),
  v.object({ kind: v.literal('failed'), at: v.number(), error: v.string() })
)

/** One of a prospect's people, as its own site publishes them, with why them (shared `ProspectPerson`; ADR 0021, decision 6). */
export const prospectPersonValidator = v.object({
  name: v.string(),
  role: v.string(),
  address: v.string(),
  foundOn: v.string(),
  why: v.string(),
})

/** Who a prospect's email goes to, as its own site publishes it (shared `ProspectContact`; ADR 0020, decision 5). */
export const prospectContactValidator = v.union(
  v.object({ kind: v.literal('person'), name: v.string(), role: v.string(), address: v.string(), foundOn: v.string() }),
  v.object({ kind: v.literal('address'), address: v.string(), foundOn: v.string() }),
  v.object({ kind: v.literal('form'), url: v.string() })
)

export const prospectContactWayValidator = literals(PROSPECT_CONTACT_WAYS)

export const prospectHeardKindValidator = literals(PROSPECT_HEARD)

/**
 * A prospect as written to: when, how, and what the operator heard from it
 * since (shared `PROSPECT_HEARD`; ADR 0022, decision 4), absent until they
 * mark it.
 */
const prospectContactedFields = {
  at: v.number(),
  way: prospectContactWayValidator,
  heard: v.optional(v.object({ kind: prospectHeardKindValidator, at: v.number() })),
}

/**
 * Where a prospect stands (shared `PROSPECT_STATUSES`; ADR 0020, decision 7):
 * new; contacted, when and how; let go, with when it was contacted if it was,
 * since a domain written to is not kept again for a year; or said no, which
 * closes its domain for backlinks too.
 */
export const prospectStatusValidator = v.union(
  v.object({ kind: v.literal('new') }),
  v.object({ kind: v.literal('contacted'), ...prospectContactedFields }),
  v.object({
    kind: v.literal('let_go'),
    at: v.number(),
    contacted: v.union(v.object(prospectContactedFields), v.null()),
  }),
  v.object({ kind: v.literal('said_no'), at: v.number() })
)

/** A prospect as a pass keeps it (core/prospects.ts `storeProspectPass`), before it has a status. */
export const keptProspectValidator = v.object({
  // The organization's page Google showed, at the address it ended on, and its title there.
  url: v.string(),
  title: v.string(),
  host: v.string(),
  domain: v.string(),
  // Its best position on Google's first page, and for which prospect search.
  google: googlePlaceValidator,
  // The organization as the session read it: its name, what it does, and why it may need the sponsor, from the page.
  name: v.string(),
  does: v.string(),
  fit: v.number(),
  why: v.string(),
  contact: prospectContactValidator,
  // What a pass keeps since ADR 0021, absent on a prospect kept before it: the words on its page that show the work
  // (decision 5), how to write to it (the judge's approach), and the people its site publishes, its contact first
  // (decision 6).
  evidence: v.optional(v.string()),
  approach: v.optional(v.string()),
  people: v.optional(v.array(prospectPersonValidator)),
})

/** What became of a result a prospect pass read (core/prospects.ts), so no pass reads it again for 90 days. */
export const prospectResultOutcomeValidator = v.union(
  v.literal('kept'),
  // Read, and not an organization that may need the sponsor: an article, a list, a vendor, or a poor fit.
  v.literal('not_kept'),
  // A competitor of the sponsor owns it.
  v.literal('rival'),
  // Kept by fit, but its site publishes no address and no contact form.
  v.literal('no_contact'),
  // Its robots.txt turns visitors away, or it could not be read.
  v.literal('unreadable')
)

/** A result a prospect pass read, and what became of it (core/prospects.ts `ProspectRead`). */
export const prospectReadValidator = v.union(
  v.object({
    url: v.string(),
    host: v.string(),
    title: v.string(),
    outcome: v.union(v.literal('not_kept'), v.literal('rival'), v.literal('no_contact'), v.literal('unreadable')),
    why: v.string(),
  }),
  v.object({
    url: v.string(),
    host: v.string(),
    title: v.string(),
    outcome: v.literal('kept'),
    why: v.string(),
    prospect: keptProspectValidator,
  })
)
