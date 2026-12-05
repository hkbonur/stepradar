import { accountSearchQueries, type GooglePlace, type HeardThread } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { internalAction, internalQuery, type ActionCtx } from '../_generated/server'
import { listens } from '../core/budget'
import { sameCommunity } from '../core/communities'
import type { PlatformReader } from '../providers/platforms'
import { readCommunityRules } from './communities'
import { judgeAndStore, type HeardResult, type ReadBeside } from './replies'
import { asksDeadline } from '../core/model'
import { rankedPlaces } from '../core/rankedThreads'

/**
 * Listening through the extension (ADR 0009, decision 4): a listen job that
 * carries a request hears what the extension read, the way a sweep hears
 * what a reader found (internal/replies.ts `judgeAndStore`).
 */

/**
 * What the extension read for a sweep: one subreddit's new posts, what a
 * site's search found (Reddit, X, LinkedIn), or the ranked threads it was
 * asked to read (ADR 0018), as stored.
 */
type Answered = Extract<Doc<'requests'>['status'], { kind: 'answered' }>['answer']
type ReadPosts = Extract<Answered, { kind: 'read_subreddit' | 'search_reddit' | 'read_threads' | 'search_x' | 'search_linkedin' }>
type RedditPosts = Extract<ReadPosts, { kind: 'read_subreddit' | 'search_reddit' | 'read_threads' }>
type ReadPost = RedditPosts['posts'][number]
type FeedPost = Extract<ReadPosts, { kind: 'search_x' | 'search_linkedin' }>['posts'][number]

/**
 * A request the extension answered with posts it read, for the listen job
 * that hears them, with the rules it read beside them and, for ranked
 * threads, where Google shows each.
 */
export const answeredRequest = internalQuery({
  args: { requestId: v.id('requests') },
  handler: async (ctx, args): Promise<{ answer: ReadPosts; rules: RulesRead; google: { externalId: string; place: GooglePlace }[] }> => {
    const request = await ctx.db.get(args.requestId)
    if (request?.status.kind !== 'answered') throw new Error(`request ${args.requestId} is not answered`)
    const { ask } = request
    const answer = request.status.answer
    if (answer.kind === 'read_threads') {
      const places = await rankedPlaces(ctx, request._id)
      return { answer, rules: answer.rules, google: [...places].map(([externalId, place]) => ({ externalId, place })) }
    }
    if (answer.kind === 'search_reddit') return { answer, rules: answer.rules, google: [] }
    // A post on X or LinkedIn is in no community, so no rules come with it (ADR 0013).
    if (answer.kind === 'search_x' || answer.kind === 'search_linkedin') return { answer, rules: [], google: [] }
    if (ask.kind !== 'read_subreddit' || answer.kind !== 'read_subreddit') throw new Error(`request ${args.requestId} is no sweep`)
    return { answer, rules: answer.rules === null ? [] : [{ subreddit: ask.subreddit, rules: answer.rules }], google: [] }
  },
})

/**
 * A post the extension read, as the listener hears it: found by its sweep,
 * with the profile's name its search asked about, or a ranked thread, with
 * where Google shows it.
 */
function heardFromReddit(post: ReadPost, names: string | undefined, google: GooglePlace | undefined): HeardThread {
  const { externalId, url, title, text, author, postedAt, community, score } = post
  return {
    externalId,
    url,
    title,
    text,
    author,
    postedAt,
    community,
    reach: score,
    ...(google === undefined ? { origin: 'search' } : { origin: 'ranked', google }),
    ...(names === undefined ? {} : { names }),
  }
}

/**
 * A post the extension read on X's or LinkedIn's search, as the listener
 * hears it: no title and no community, since it stands alone, and its likes
 * or reactions for its reach.
 */
function heardFromFeed(post: FeedPost, names: string | undefined): HeardThread {
  const { externalId, url, text, author, postedAt, reach } = post
  return {
    externalId,
    url,
    title: null,
    text,
    author,
    postedAt,
    community: null,
    reach,
    origin: 'search',
    ...(names === undefined ? {} : { names }),
  }
}

/** The rules the extension read beside its posts, by subreddit: one sweep's subreddit, or each one Reddit's search led to. */
type RulesRead = { subreddit: string; rules: string }[]

/**
 * What stands in for Reddit's reader: the rules the extension read with the
 * request. Any other community's rules are unread, so its posts wait for a
 * sweep that reads them.
 */
export function extensionReader(account: Doc<'accounts'>, read: RulesRead): PlatformReader {
  return {
    platform: account.platform,
    name: 'extension',
    rules: async (community) => {
      const rules = read.find((entry) => sameCommunity(entry.subreddit, community))?.rules
      if (rules === undefined) throw new Error(`The extension did not read the rules of r/${community}.`)
      return rules
    },
  }
}

/**
 * Keeps the rules the extension brought, whatever its pass kept of the posts
 * or replies, so a thread dropped there can be drafted all the same; a no-op
 * when the pass kept something there and read them already. It runs after
 * the pass: with no Claude session, the pass's own ask fails it once, rather
 * than two asks each waiting out the session within one action.
 */
export async function keepRulesRead(ctx: ActionCtx, account: Doc<'accounts'>, read: RulesRead, asksBy: number): Promise<void> {
  if (read.length === 0) return
  // Rules that cannot be classified now are read again by the next pass that brings them.
  await readCommunityRules(
    ctx,
    { account, reader: extensionReader(account, read) },
    read.map((entry) => entry.subreddit),
    asksBy
  )
}

/**
 * Reddit's reader outside what the extension read: the extension reads a
 * subreddit's rules only with a sweep of it or the comments under a reply
 * there, so rules not read this week (a subreddit never swept) wait for one,
 * and the writer never answers there without them.
 */
export function rulesFromSweeps(account: Doc<'accounts'>): PlatformReader {
  return {
    platform: account.platform,
    name: 'extension',
    rules: async (community) => {
      throw new Error(`The extension has not read the rules of r/${community} this week: it reads them with a sweep of the subreddit.`)
    },
  }
}

/** What a search of X or LinkedIn found, as the listener hears it, each post under the query that found it. */
function heardOnFeed(
  posts: readonly FeedPost[],
  known: ReadonlySet<string>,
  nameOf: (query: string) => string | undefined
): { heard: HeardThread[]; beside: ReadBeside } {
  const fresh = posts.filter((post) => !known.has(post.externalId))
  const queryOf = new Map(fresh.map((post) => [post.externalId, post.query] as const))
  return { heard: fresh.map((post) => heardFromFeed(post, nameOf(post.query))), beside: { discussion: new Map(), queryOf } }
}

/**
 * What the extension read on Reddit, as the listener hears it: a search's
 * posts under their query, each with the comments read under it. Of ranked
 * threads, only those that still take replies, each with where Google shows
 * it (`google`); none is counted under a query, since no search of the
 * account found it.
 */
function heardOnReddit(
  answer: RedditPosts,
  known: ReadonlySet<string>,
  nameOf: (query: string | undefined) => string | undefined,
  google: ReadonlyMap<string, GooglePlace>
): { heard: HeardThread[]; beside: ReadBeside } {
  const open = answer.kind === 'read_threads' ? answer.posts.filter((post) => !post.closed) : answer.posts
  const posts = open.filter((post) => !known.has(post.externalId))
  const queryOf = new Map(answer.kind === 'search_reddit' ? answer.posts.map((post) => [post.externalId, post.query] as const) : [])
  // A post's comments are kept only where the extension read them: an older extension sent none.
  const commented = posts.flatMap((post) => (post.discussion === undefined ? [] : [[post.externalId, post.discussion] as const]))
  return {
    heard: posts.map((post) => heardFromReddit(post, nameOf(queryOf.get(post.externalId)), google.get(post.externalId))),
    beside: { discussion: new Map(commented), queryOf },
  }
}

/**
 * Hears what the extension read: one subreddit's new posts, or what a site's
 * search found (Reddit, X, LinkedIn), judged and kept like a sweep's, each
 * Reddit post with the comments read under it; a search's threads are
 * counted under the query that found them.
 */
export const hear = internalAction({
  args: { accountId: v.id('accounts'), requestId: v.id('requests') },
  handler: async (ctx, args): Promise<HeardResult | { skipped: string }> => {
    const asksBy = asksDeadline(Date.now())
    const { account, workspace } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: args.accountId })
    if (!listens(account)) return { skipped: 'replies are off' }
    const { answer, rules: read, google } = await ctx.runQuery(internal.internal.listening.answeredRequest, { requestId: args.requestId })
    const known = new Set(await ctx.runQuery(internal.internal.replies.droppedKnown, { accountId: args.accountId }))
    // What a search found is counted under its query, and said to the writer by the profile's name it asked about, as on a
    // forum's search (internal/replies.ts `heardOf`); never the sponsor's own name, nor anything for a search that names none.
    const queries = accountSearchQueries(workspace.sponsorName, workspace.sponsorProfile, account.searches)
    const nameOf = (query: string | undefined): string | undefined => {
      const name = queries.find((asked) => asked.q === query)?.name
      return name === null || name === workspace.sponsorName ? undefined : name
    }
    const { heard, beside } =
      answer.kind === 'search_x' || answer.kind === 'search_linkedin'
        ? heardOnFeed(answer.posts, known, nameOf)
        : heardOnReddit(answer, known, nameOf, new Map(google.map(({ externalId, place }) => [externalId, place])))
    const result = await judgeAndStore(ctx, { account, workspace, reader: extensionReader(account, read) }, heard, asksBy, beside)
    await keepRulesRead(ctx, account, read, asksBy)
    return result
  },
})
