import { z } from 'zod'
import type { GoogleLocale } from './backlinks'

/**
 * Requests: the work only something outside the backend can do, stored for
 * it to claim once and answer (ADR 0009, decision 3). The extension reads
 * Reddit, X and LinkedIn in the operator's signed-in Chrome, since the backend cannot.
 */

/**
 * The protocol Stepradar's pieces speak: the backend, the studio, the
 * extension and the plugin; each refuses a peer that speaks another (ADR
 * 0009, decision 7). 5 since an inbox item may have no account (a competitor
 * community's switcher, ADR 0011), which an older plugin cannot list; 6
 * since the extension searches X and LinkedIn (ADR 0013), which an older
 * extension cannot; 7 since it searches Google in an incognito window for
 * backlinks (ADR 0014, decision 9); 8 since it reads Google's AI Overview
 * (ADR 0015) and reads a thread that ranks on Google whole, saying whether
 * it still takes replies (ADR 0018); 9 since it searches Google in a
 * segment's language and country for prospects (ADR 0020, decision 10).
 */
export const STEPRADAR_PROTOCOL = 9

/** The command that has a Claude Code session answer for Stepradar (the plugin's listen skill). */
export const LISTEN_COMMAND = '/stepradar:listen'

/**
 * The models an ask may name for the subagent that answers it (ADR 0021,
 * decision 7), as Claude Code's Agent tool takes them. An ask that names
 * none is answered on the session's own model. Sonnet reads and explores;
 * a first list.
 */
export const ASK_MODELS = ['sonnet'] as const
export type AskModel = (typeof ASK_MODELS)[number]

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
export const LISTENS_IN_MAX = 20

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

/**
 * A post the extension read on X's or LinkedIn's search (ADR 0013), with the
 * query that found it first: a post there stands alone, with no title and no
 * community, and its reach is its likes or reactions as the page showed them.
 */
function feedPostSchema(externalId: z.ZodString) {
  return z.object({
    externalId,
    url: z.url(),
    text: z.string(),
    author: z.object({ handle: z.string().min(1), name: z.string() }),
    postedAt: z.number(),
    reach: z.number().int().nonnegative(),
    query: z.string(),
  })
}

/** A post on X, by its status id. */
const xPostSchema = feedPostSchema(z.string().regex(/^\d+$/, 'a post on X is named by its status id, all digits'))

/** A post on LinkedIn, by its urn. */
const linkedinPostSchema = feedPostSchema(
  z.string().regex(/^urn:li:(?:activity|share|ugcPost):\d+$/, 'a LinkedIn post is named by its urn, urn:li:share:…')
)

export type FeedPost = z.infer<typeof xPostSchema>

/**
 * Where a Google result's address stands once the extension read its page
 * (ADR 0014, amendment of 2026-12-05): the address its `/goto` link
 * redirects to; skipped, since the ask passed over its host or knows it; or
 * unresolved, with why.
 */
const googleLinkSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('resolved'), url: z.url() }),
  z.object({ kind: z.literal('skipped') }),
  z.object({ kind: z.literal('unresolved'), why: z.string().min(1) }),
])

/**
 * A result on Google's first page, as an incognito window shows it: its
 * place among the page's results, its title, its host and breadcrumb from
 * the address line, its snippet, the date Google showed, and its address.
 */
const googleResultSchema = z.object({
  position: z.number().int().positive(),
  title: z.string().min(1),
  host: z.string().min(1),
  breadcrumb: z.string(),
  snippet: z.string(),
  dateShown: z.string().nullable(),
  link: googleLinkSchema,
})

export type GoogleResult = z.infer<typeof googleResultSchema>

/**
 * A page an AI Overview cites, as the extension read it (ADR 0015, amendment
 * of 2026-12-05): the title it is shown by, and the address its `/goto` link
 * redirects to, or why it was not followed, as a Google result's is.
 */
const aiCitationSchema = z.object({
  title: z.string().min(1),
  link: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('resolved'), url: z.url() }),
    z.object({ kind: z.literal('unresolved'), why: z.string().min(1) }),
  ]),
})

export type AiCitation = z.infer<typeof aiCitationSchema>

/**
 * Google's AI Overview for one AI question, as an incognito window shows it
 * (ADR 0015, decision 3): its text and the pages it cites; null when Google
 * showed none.
 */
const aiOverviewSchema = z.object({
  question: z.string(),
  overview: z.object({ text: z.string().min(1), citations: z.array(aiCitationSchema) }).nullable(),
})

export type AiOverviewRead = z.infer<typeof aiOverviewSchema>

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
  // What X's search found for the queries asked, the new posts on each page with the query that found them first.
  search_x: z.object({ posts: z.array(xPostSchema) }),
  // What LinkedIn's search of posts found for the queries asked, the same way.
  search_linkedin: z.object({ posts: z.array(linkedinPostSchema) }),
  // Threads that rank on Google (ADR 0018), each read whole with whether it still takes replies, and the rules of each
  // subreddit they were in whose rules were not fresh, where Reddit showed them.
  read_threads: z.object({
    posts: z.array(redditPostSchema.extend({ closed: z.boolean() })),
    rules: z.array(z.object({ subreddit: z.string(), rules: z.string() })),
  }),
  // The replies under the operator's comments in one thread, and its subreddit's rules when the request asked for them.
  read_comments: z.object({ replies: z.array(redditReplySchema), rules: z.string().nullable() }),
  // Google's first results page for each backlink search asked, in order (ADR 0014, decision 2).
  search_google: z.object({ searches: z.array(z.object({ query: z.string(), results: z.array(googleResultSchema) })) }),
  // Google's AI Overview for each AI question asked, in order (ADR 0015, decision 3).
  read_ai_overview: z.object({ questions: z.array(aiOverviewSchema) }),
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
 * What the extension is asked to search Reddit for (shared profile-search.ts):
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

/**
 * What the extension is asked to read of threads that rank on Google (ADR
 * 0018): each of `urls` whole on old.reddit, as a sweep reads a post, with
 * whether it still takes replies (archived or locked, it shows no comment
 * box to the signed-in operator), and the rules of its subreddit unless they
 * are among `rulesFresh`.
 */
export interface ReadThreadsAsk {
  urls: string[]
  rulesFresh: string[]
}

/**
 * What the extension is asked to search X or LinkedIn for (ADR 0013): by
 * each of `queries` in turn, the posts since `since`, at most `limit` new
 * ones over all queries, none of `known`, each as its search page shows it.
 */
export interface SearchFeedAsk {
  queries: string[]
  since: number
  limit: number
  known: string[]
}

/**
 * What the extension is asked to search Google for (ADR 0014, decision 2 and
 * its amendment): each of `queries` in turn, its first results page in an
 * incognito window, each result read as shown. A result whose host is one
 * of `passOver` or under one, or that is among `known` by host and title,
 * is skipped; every other result's `/goto` link is followed as far as the
 * address it redirects to. A prospect pass's search (`for: 'prospects'`) is
 * asked in its segment's `locale` (ADR 0020, decision 3); a backlink pass's
 * has neither and is asked in English.
 */
export interface SearchGoogleAsk {
  queries: string[]
  passOver: string[]
  known: { host: string; title: string }[]
  for?: 'prospects'
  locale?: GoogleLocale
}

/** Which pass a search of Google is for: a prospect pass marks its ask, and a backlink pass's carries no mark. */
export function googleSearchFor(ask: SearchGoogleAsk): 'backlinks' | 'prospects' {
  return ask.for ?? 'backlinks'
}

/**
 * What the extension is asked to read on Google for an AI answer pass (ADR
 * 0015, decision 3): each of `questions` in turn, its results page in an
 * incognito window, and the AI Overview on it, opened whole.
 */
export interface ReadAiOverviewAsk {
  questions: string[]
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
    case 'search_x': {
      const parsed = ANSWER_SCHEMAS.search_x.safeParse(body)
      return parsed.success ? { kind: 'valid', answer: { kind, ...parsed.data } } : invalid(parsed.error)
    }
    case 'search_linkedin': {
      const parsed = ANSWER_SCHEMAS.search_linkedin.safeParse(body)
      return parsed.success ? { kind: 'valid', answer: { kind, ...parsed.data } } : invalid(parsed.error)
    }
    case 'read_threads': {
      const parsed = ANSWER_SCHEMAS.read_threads.safeParse(body)
      return parsed.success ? { kind: 'valid', answer: { kind, ...parsed.data } } : invalid(parsed.error)
    }
    case 'read_comments': {
      const parsed = ANSWER_SCHEMAS.read_comments.safeParse(body)
      return parsed.success ? { kind: 'valid', answer: { kind, ...parsed.data } } : invalid(parsed.error)
    }
    case 'search_google': {
      const parsed = ANSWER_SCHEMAS.search_google.safeParse(body)
      return parsed.success ? { kind: 'valid', answer: { kind, ...parsed.data } } : invalid(parsed.error)
    }
    case 'read_ai_overview': {
      const parsed = ANSWER_SCHEMAS.read_ai_overview.safeParse(body)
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
  | ({ kind: 'search_x' } & SearchFeedAsk)
  | ({ kind: 'search_linkedin' } & SearchFeedAsk)
  | ({ kind: 'read_threads' } & ReadThreadsAsk)
  | ({ kind: 'read_comments' } & ReadCommentsAsk)
  | ({ kind: 'search_google' } & SearchGoogleAsk)
  | ({ kind: 'read_ai_overview' } & ReadAiOverviewAsk)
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
