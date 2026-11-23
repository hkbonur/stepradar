import { v, type Validator } from 'convex/values'
import {
  ACCOUNT_ITEM_SOURCES,
  AGENT_ROLES,
  CHECKLIST_STATUSES,
  HABITS,
  JOB_KIND_LIST,
  JOB_STATUSES,
  MEMORY_KINDS,
  MEMORY_STATUSES,
  PLATFORMS,
  PROVIDER_KEYS,
  FORUM_SOFTWARE,
  HEARD_INTENTS,
  REPLY_ORIGINS,
  SKIP_WHYS,
  SELF_PROMOTION,
  REPLY_STATUSES,
  COMMENT_STATUSES,
  NOTIFICATION_KINDS,
  NOTIFICATION_STATUSES,
  SWITCHER_STATUSES,
  LANGUAGE_MODELS,
} from '@stepradar/shared'

/** One validator per shared enum, so the schema and the app read the same list. */
function literals<const T extends readonly string[]>(values: T): Validator<T[number]> {
  const [first, ...rest] = values.map((value) => v.literal(value))
  if (!first) throw new Error('literals() needs at least one value')
  if (rest.length === 0) return first as Validator<T[number]>
  return v.union(first, ...rest) as Validator<T[number]>
}

export const commentStatusValidator = literals(COMMENT_STATUSES)
export const notificationKindValidator = literals(NOTIFICATION_KINDS)
export const notificationStatusValidator = literals(NOTIFICATION_STATUSES)

/** The sponsor's profile (shared `SponsorProfile`): what a search asks for. */
export const sponsorProfileValidator = v.object({
  competitors: v.array(v.string()),
  searchTerms: v.array(v.string()),
})

/** The operator's quiet hours (shared `QuietHours`). */
export const quietHoursValidator = v.object({ start: v.number(), end: v.number(), timezone: v.string() })

/** What one device made of a push (providers/notifier `PushOutcome`). */
export const pushOutcomeValidator = v.union(
  v.object({ kind: v.literal('sent') }),
  v.object({ kind: v.literal('recorded') }),
  v.object({ kind: v.literal('gone') }),
  v.object({ kind: v.literal('failed'), error: v.string() })
)
export const providerKeyValidator = literals(PROVIDER_KEYS)
export const platformValidator = literals(PLATFORMS)

/** The forum a forum account takes part on (shared `Forum`). */
export const forumValidator = v.object({ origin: v.string(), name: v.string(), software: literals(FORUM_SOFTWARE) })
export const agentRoleValidator = literals(AGENT_ROLES)
export const jobStatusValidator = literals(JOB_STATUSES)
export const jobKindValidator = literals(JOB_KIND_LIST)
export const checklistStatusValidator = literals(CHECKLIST_STATUSES)
export const habitValidator = literals(HABITS)
export const accountItemSourceValidator = literals(ACCOUNT_ITEM_SOURCES)
export const memoryKindValidator = literals(MEMORY_KINDS)
export const memoryStatusValidator = literals(MEMORY_STATUSES)
export const replyOriginValidator = literals(REPLY_ORIGINS)
/** Where a found thread came from (shared `FoundOrigin`). */
export const foundOriginValidator = v.union(v.literal('search'), v.literal('web'))
export const skipWhyValidator = literals(SKIP_WHYS)
export const selfPromotionValidator = literals(SELF_PROMOTION)

/** A link to a thread the operator pasted, as the paste action read it (shared `ThreadLink`). */
export const threadLinkValidator = v.object({
  kind: v.literal('link'),
  url: v.string(),
  externalId: v.string(),
  author: v.union(v.string(), v.null()),
  community: v.union(v.string(), v.null()),
})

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

/** The competitor someone is stuck with, and on what (shared `StuckWith`). */
export const stuckWithValidator = v.object({ competitor: v.string(), problem: v.string() })
export const switcherStatusValidator = literals(SWITCHER_STATUSES)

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

/** A thread the listener heard (shared `HeardThread`), as the listen action hands it to the mutation that keeps it. */
export const heardThreadValidator = v.object({
  ...replyThreadFields,
  postedAt: v.number(),
  author: threadAuthorValidator,
  origin: replyOriginValidator,
  externalId: v.string(),
  comments: v.union(v.number(), v.null()),
  names: v.optional(v.string()),
})

/** A found thread the classifier dropped, as a pass hands it to the store (core/dropped.ts `DroppedRead`). */
export const droppedReadValidator = v.object({
  externalId: v.string(),
  origin: foundOriginValidator,
  thread: replyThreadValidator,
  names: v.optional(v.string()),
  fit: heardFitValidator,
  reason: v.string(),
  snippet: v.boolean(),
})

/** A comment or a mention the comment poll heard (core/comments.ts `HeardComment`). */
export const heardCommentValidator = v.object({
  ...replyThreadFields,
  postedAt: v.number(),
  author: threadAuthorValidator,
  origin: v.union(v.literal('comment'), v.literal('mention')),
  externalId: v.string(),
  comments: v.union(v.number(), v.null()),
})

/** What the writer made of a heard post (core/replies.ts `WrittenReply`). */
export const writtenReplyValidator = v.union(
  v.object({ kind: v.literal('reply'), text: v.string(), note: v.string() }),
  v.object({ kind: v.literal('skip'), reason: v.string() })
)

/** How a reply went out (shared `Posted`): said with no link, linked, or found by the match. */
export const postedValidator = v.union(
  v.object({ kind: v.literal('said'), at: v.number(), editShare: v.optional(v.number()) }),
  v.object({ kind: v.literal('linked'), at: v.number(), url: v.string(), externalId: v.string(), editShare: v.optional(v.number()) }),
  v.object({
    kind: v.literal('found'),
    at: v.number(),
    url: v.optional(v.string()),
    externalId: v.string(),
    editShare: v.optional(v.number()),
  })
)

/** The share of each length among the account's originals (shared `LengthMix`). */
export const lengthMixValidator = v.object({ short: v.number(), medium: v.number(), long: v.number() })

/**
 * An X account's voice (shared `Voice`): the counted part from shared
 * `voiceStats`, the language, summary and traits the analyst wrote and the
 * operator edits (shared `voiceEditProblems` checks them).
 */
export const voiceValidator = v.object({
  language: v.string(),
  summary: v.string(),
  traits: v.array(v.string()),
  lengthMix: lengthMixValidator,
  emoji: habitValidator,
  hashtags: habitValidator,
  sampleSize: v.number(),
  learnedAt: v.number(),
})

/** Imported posts by where they came from (shared ACCOUNT_ITEM_SOURCES), every source present. */
export const accountSourceCountsValidator = v.object({ archive: v.number(), paste: v.number(), api: v.number(), mock: v.number() })

/** The voice counts over an account's originals (shared `VoiceCounts`): originals of each length, and those with an emoji or a hashtag. */
export const voiceCountsValidator = v.object({
  lengths: v.object({ short: v.number(), medium: v.number(), long: v.number() }),
  withEmoji: v.number(),
  withHashtag: v.number(),
})

/** One post of an account's history as the studio parsed it (shared `AccountItem`). */
export const accountItemValidator = v.object({
  externalId: v.string(),
  parts: v.array(v.string()),
  postedAt: v.number(),
  likes: v.number(),
  reposts: v.number(),
  replies: v.number(),
  parentId: v.union(v.string(), v.null()),
  url: v.union(v.string(), v.null()),
  community: v.union(v.string(), v.null()),
  lang: v.union(v.string(), v.null()),
})

/**
 * What a checklist item's button does: send the operator to the Providers
 * page for a key, link a page the operator reads and acts on by hand (the
 * studio opens it in a new tab), or connect the item's account.
 */
export const checklistActionValidator = v.union(
  v.object({ kind: v.literal('set_provider_key'), key: v.string() }),
  v.object({ kind: v.literal('visit'), url: v.string() }),
  // Connect the item's account to its platform (shared `CONNECTED_PLATFORMS`).
  v.object({ kind: v.literal('connect_account') }),
  // Bring the account's posts in and learn its voice, on its voice page (core/checklist.ts).
  v.object({ kind: v.literal('learn_voice') })
)

/**
 * Where an account's connection stands: waiting for the operator at the
 * platform's consent page (with the state the callback must bring back),
 * connected with the refresh token the reader reads with, or revoked with
 * the reason. Only internal functions read the token.
 */
export const connectionStatusValidator = v.union(
  v.object({ kind: v.literal('pending'), state: v.string(), startedAt: v.number() }),
  v.object({
    kind: v.literal('connected'),
    refreshToken: v.string(),
    scopes: v.array(v.string()),
    username: v.string(),
    connectedAt: v.number(),
  }),
  v.object({ kind: v.literal('revoked'), error: v.string(), at: v.number() })
)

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
  v.object({ kind: v.literal('read_thread'), externalId: v.string(), url: v.string(), subreddit: v.string(), rules: v.boolean() }),
  v.object({ kind: v.literal('post_reply'), replyId: v.string(), threadUrl: v.string(), subreddit: v.string(), text: v.string() })
)

/** A Reddit post the extension read whole (shared `RedditPost`). */
const redditPostValidator = v.object({
  externalId: v.string(),
  url: v.string(),
  title: v.string(),
  text: v.string(),
  author: threadAuthorValidator,
  postedAt: v.number(),
  comments: v.number(),
  score: v.number(),
  community: v.string(),
})

/** What the extension answered (shared `RequestAnswer`), checked by `checkRequestAnswer` before it is stored. */
export const requestAnswerValidator = v.union(
  v.object({ kind: v.literal('read_subreddit'), posts: v.array(redditPostValidator), rules: v.union(v.string(), v.null()) }),
  v.object({ kind: v.literal('read_thread'), post: v.union(redditPostValidator, v.null()), rules: v.union(v.string(), v.null()) }),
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

export const languageModelValidator = literals(LANGUAGE_MODELS)
