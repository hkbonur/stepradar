import { v, type Validator } from 'convex/values'
import {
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
} from '@stepradar/shared'

/** One validator per shared enum, so the schema and the app read the same list. */
function literals<const T extends readonly string[]>(values: T): Validator<T[number]> {
  const [first, ...rest] = values.map((value) => v.literal(value))
  if (!first) throw new Error('literals() needs at least one value')
  if (rest.length === 0) return first as Validator<T[number]>
  return v.union(first, ...rest) as Validator<T[number]>
}

export const commentStatusValidator = literals(COMMENT_STATUSES)

/** The sponsor's profile (shared `SponsorProfile`): what a search asks for. */
export const sponsorProfileValidator = v.object({
  competitors: v.array(v.string()),
  searchTerms: v.array(v.string()),
})

export const platformValidator = literals(PLATFORMS)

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
  v.object({
    kind: v.literal('read_comments'),
    threadId: v.string(),
    subreddit: v.string(),
    items: v.array(v.object({ externalId: v.string(), url: v.string() })),
    rules: v.boolean(),
  }),
  v.object({ kind: v.literal('post_reply'), replyId: v.string(), threadUrl: v.string(), subreddit: v.string(), text: v.string() })
)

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
