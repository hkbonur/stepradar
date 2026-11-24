import { z } from 'zod'

/**
 * Requests: the work only something outside the backend can do, stored for
 * it to claim once and answer (ADR 0009, decision 3). The extension reads
 * Reddit in the operator's signed-in Chrome, since the backend cannot.
 */

/**
 * The protocol Stepradar's pieces speak: the backend, the studio, the
 * extension and the plugin; each refuses a peer that speaks another (ADR
 * 0009, decision 7). 5 since an inbox item may have no account (a competitor
 * community's switcher, ADR 0011), which an older plugin cannot list.
 */
export const STEPRADAR_PROTOCOL = 5

/** The command that has a Claude Code session answer for Stepradar (the plugin's listen skill). */
export const LISTEN_COMMAND = '/stepradar:listen'

/** How long the extension may go without asking for work and still count as connected: it asks every minute while Chrome runs. */
export const EXTENSION_SEEN_MS = 15 * 60_000

/** Whether the extension asked for work within EXTENSION_SEEN_MS. */
export function extensionSeen(lastClaimAt: number | null, now: number): boolean {
  return lastClaimAt !== null && now - lastClaimAt <= EXTENSION_SEEN_MS
}

/** A request waits until the extension claims it, then is answered or failed; a claim the extension never answered is taken back. */
export const REQUEST_STATUSES = ['queued', 'claimed', 'answered', 'failed'] as const
export type RequestStatus = (typeof REQUEST_STATUSES)[number]

/** How many subreddits a Reddit account listens in at most: each is a page or more the extension reads every hour. */
export const LISTENS_IN_MAX = 10

/** A subreddit's name as Reddit allows it: 2 to 21 letters, digits or underscores. */
const SUBREDDIT_NAME = /^[A-Za-z0-9_]{2,21}$/

/**
 * The subreddit the operator means, from its name, `r/name` or a link to it,
 * as Reddit writes it; null when the input names no subreddit.
 */
export function subredditName(input: string): string | null {
  const path = input
    .trim()
    .replace(/^(?:https?:\/\/)?(?:[a-z]+\.)?reddit\.com/i, '')
    .replace(/^\/+/, '')
  const named = /^r\/([^/?#]*)/i.exec(path)
  const name = named ? named[1] : path
  if (name === undefined || !SUBREDDIT_NAME.test(name)) return null
  return name
}

/** How many of a thread's comments the extension brings with its post, in the page's order, and how long each may be. */
export const DISCUSSION_READ = { comments: 15, chars: 500 } as const

/** A comment under a Reddit post, as the extension read it with the post: the classifier reads the need in it too. */
const threadCommentSchema = z.object({
  externalId: z.string().regex(/^t1_[a-z0-9]+$/, 'a Reddit comment id starts with t1_'),
  author: z.string().min(1),
  text: z.string().max(DISCUSSION_READ.chars),
  url: z.url(),
})

export type ThreadComment = z.infer<typeof threadCommentSchema>

/** A Reddit post the extension read whole from its own page; the listener hears it like a forum's new topic. */
const redditPostSchema = z.object({
  externalId: z.string().regex(/^t3_[a-z0-9]+$/, 'a Reddit post id starts with t3_'),
  url: z.url(),
  title: z.string(),
  text: z.string(),
  author: z.object({ handle: z.string(), name: z.string() }),
  postedAt: z.number(),
  comments: z.number().int().nonnegative(),
  score: z.number().int(),
  community: z.string(),
  // Its first comments as the page shows them, at most DISCUSSION_READ.comments.
  discussion: z.array(threadCommentSchema).max(DISCUSSION_READ.comments),
})

export type RedditPost = z.infer<typeof redditPostSchema>

/** Someone's reply under one of the operator's Reddit comments, as the extension read it on the thread's page. */
const redditReplySchema = z.object({
  externalId: z.string().regex(/^t1_[a-z0-9]+$/, 'a Reddit comment id starts with t1_'),
  /** The comment it answers: one of the operator's, by the id the ask named. */
  parentId: z.string().regex(/^t1_[a-z0-9]+$/, 'a reply answers a Reddit comment, whose id starts with t1_'),
  author: z.string().min(1),
  text: z.string(),
  url: z.url(),
  postedAt: z.number(),
})

export type RedditReply = z.infer<typeof redditReplySchema>

/** What each kind of request is answered with, as the extension sends it. */
const ANSWER_SCHEMAS = {
  // A subreddit's newest posts it had not read before, each read whole, and its rules when the request asked for them.
  read_subreddit: z.object({ posts: z.array(redditPostSchema), rules: z.string().nullable() }),
  // What Reddit's search found for the queries asked, each new post read whole with the query that found it first, and
  // the rules of each subreddit they were in whose rules were not fresh, where Reddit showed them.
  search_reddit: z.object({
    posts: z.array(redditPostSchema.extend({ query: z.string() })),
    rules: z.array(z.object({ subreddit: z.string(), rules: z.string() })),
  }),
  // The replies under the operator's comments in one thread, and its subreddit's rules when the request asked for them.
  read_comments: z.object({ replies: z.array(redditReplySchema), rules: z.string().nullable() }),
  // A reply posted as the operator approved it (ADR 0009, decision 5): the comment as Reddit shows it, read back, and
  // whether it was there already, from a post whose outcome was not known.
  post_reply: z.object({
    permalink: z.url(),
    externalId: z.string().regex(/^t1_[a-z0-9]+$/, 'a Reddit comment id starts with t1_'),
    text: z.string(),
    already: z.boolean(),
  }),
}

export type RequestKind = keyof typeof ANSWER_SCHEMAS

export type RequestAnswer = { [K in RequestKind]: { kind: K } & z.infer<(typeof ANSWER_SCHEMAS)[K]> }[RequestKind]

/** An answer as the extension sends it: the kind is its request's, so the body leaves it out. */
export type AnswerBody = { [K in RequestKind]: z.infer<(typeof ANSWER_SCHEMAS)[K]> }[RequestKind]

/** What the extension is asked to read: one subreddit's posts since `since`, at most `limit` new ones, none of `known`, and its rules when `rules`. */
export interface ReadSubredditAsk {
  subreddit: string
  since: number
  limit: number
  known: string[]
  rules: boolean
}

/**
 * What the extension is asked to search Reddit for (shared reddit-search.ts):
 * all of Reddit, by each of `queries`, the posts since `since`, at most
 * `limit` new ones over all queries, none of `known`, each read whole with
 * the rules of its subreddit unless they are among `rulesFresh`.
 */
export interface SearchRedditAsk {
  queries: string[]
  since: number
  limit: number
  known: string[]
  rulesFresh: string[]
}

/** The answer to a request of `kind`, checked before anything reads it: the answer, or what is wrong with it, field by field. */
export function checkRequestAnswer(
  kind: RequestKind,
  body: unknown
): { kind: 'valid'; answer: RequestAnswer } | { kind: 'invalid'; error: string } {
  const invalid = (error: z.ZodError) => ({
    kind: 'invalid' as const,
    error: `The ${kind} answer is not what was asked: ${fieldsWrong(error)}`,
  })
  switch (kind) {
    case 'read_subreddit': {
      const parsed = ANSWER_SCHEMAS.read_subreddit.safeParse(body)
      return parsed.success ? { kind: 'valid', answer: { kind, ...parsed.data } } : invalid(parsed.error)
    }
    case 'search_reddit': {
      const parsed = ANSWER_SCHEMAS.search_reddit.safeParse(body)
      return parsed.success ? { kind: 'valid', answer: { kind, ...parsed.data } } : invalid(parsed.error)
    }
    case 'read_comments': {
      const parsed = ANSWER_SCHEMAS.read_comments.safeParse(body)
      return parsed.success ? { kind: 'valid', answer: { kind, ...parsed.data } } : invalid(parsed.error)
    }
    case 'post_reply': {
      const parsed = ANSWER_SCHEMAS.post_reply.safeParse(body)
      return parsed.success ? { kind: 'valid', answer: { kind, ...parsed.data } } : invalid(parsed.error)
    }
  }
}

/** What is wrong with a value a schema refused, field by field. */
export function fieldsWrong(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ')
}

/**
 * What the extension is asked to read under the operator's comments in one
 * thread, for a week after each went out (ADR 0010, decision 3): each
 * comment by its id and link, and the subreddit's rules when `rules`.
 */
export interface ReadCommentsAsk {
  /** The thread's post (`t3_…`): one ask per thread is open at a time. */
  threadId: string
  subreddit: string
  items: { externalId: string; url: string }[]
  rules: boolean
}

/** What the extension is asked to post: the approved text, as a comment on the thread, for the reply it answers. */
export interface PostReplyAsk {
  replyId: string
  threadUrl: string
  subreddit: string
  text: string
}

/** What the extension is asked, by kind, as a claim hands it out. */
export type RequestAsk =
  | ({ kind: 'read_subreddit' } & ReadSubredditAsk)
  | ({ kind: 'search_reddit' } & SearchRedditAsk)
  | ({ kind: 'read_comments' } & ReadCommentsAsk)
  | ({ kind: 'post_reply' } & PostReplyAsk)

/** How many replies Stepradar posts in one community a day for one account at most (ADR 0009, decision 5): a person's pace. */
export const POSTS_PER_COMMUNITY_PER_DAY = 2

/** What the extension sends to each of the backend's routes (ADR 0009, decision 3). */
export const EXTENSION_CALLS = {
  claim: z.object({}),
  answer: z.object({ requestId: z.string(), answer: z.unknown() }),
  fail: z.object({ requestId: z.string(), error: z.string().min(1) }),
}

export type ExtensionCall = keyof typeof EXTENSION_CALLS

/** What a claim sends back: the request to do, or none waiting. */
export interface ClaimResponse {
  request: { id: string; ask: RequestAsk } | null
}

/**
 * A markdown text as the words Reddit shows once it renders it: no emphasis,
 * list or heading marks, a link as its text, every run of space one space.
 * A posted reply is told apart from its draft, and found among a thread's
 * comments, by these words (ADR 0009, decision 5).
 */
export function plainWords(markdown: string): string {
  return markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(?:[-*+]|\d+[.)]|#{1,6}|>)\s+/gm, '')
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_\s][^*_]*?)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
