import type { HeardThread, RedditPost, RequestAnswer } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { internalAction, internalQuery, type ActionCtx } from '../_generated/server'
import { listens } from '../core/budget'
import { sameCommunity } from '../core/communities'
import type { PlatformReader } from '../providers/platforms'
import { readCommunityRules } from './communities'
import { judgeAndStore, type HeardResult } from './replies'
import { asksDeadline } from '../core/model'

/**
 * Listening through the extension (ADR 0009, decision 4): a listen job that
 * carries a request hears what the extension read, the way a sweep hears
 * what a reader found (internal/replies.ts `judgeAndStore`).
 */

/** A subreddit's sweep the extension answered, with what it read. */
type Answered = {
  ask: Extract<Doc<'requests'>['ask'], { kind: 'read_subreddit' }>
  answer: Extract<RequestAnswer, { kind: 'read_subreddit' }>
}

/** A request the extension answered, with what it read. */
export const answeredRequest = internalQuery({
  args: { requestId: v.id('requests') },
  handler: async (ctx, args): Promise<Answered> => {
    const request = await ctx.db.get(args.requestId)
    if (request?.status.kind !== 'answered') throw new Error(`request ${args.requestId} is not answered`)
    const { ask } = request
    const answer = request.status.answer
    if (ask.kind !== 'read_subreddit' || answer.kind !== 'read_subreddit') throw new Error(`request ${args.requestId} is no sweep`)
    return { ask, answer }
  },
})

/** A post the extension read, as the listener hears it: found by its sweep. */
function heardFromReddit(post: RedditPost): HeardThread {
  const { score, comments: _comments, ...thread } = post
  return { ...thread, reach: score, origin: 'search' }
}

/** A subreddit the extension read, and its rules when the request asked for them and Reddit showed them. */
interface SubredditRead {
  subreddit: string
  rules: string | null
}

/**
 * What stands in for Reddit's reader: the subreddit's rules, when the
 * request asked for them and the extension could read them. Any other
 * community's rules are unread, so its posts wait for a sweep that reads them.
 */
export function extensionReader(account: Doc<'accounts'>, read: SubredditRead): PlatformReader {
  return {
    platform: account.platform,
    name: 'extension',
    rules: async (community) => {
      if (!sameCommunity(community, read.subreddit) || read.rules === null) {
        throw new Error(`The extension did not read the rules of r/${community}.`)
      }
      return read.rules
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
export async function keepRulesRead(ctx: ActionCtx, account: Doc<'accounts'>, read: SubredditRead, asksBy: number): Promise<void> {
  if (read.rules === null) return
  // Rules that cannot be classified now are read again by the next pass that brings them.
  await readCommunityRules(ctx, { account, reader: extensionReader(account, read) }, [read.subreddit], asksBy)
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

/** Hears what the extension read: one subreddit's new posts, judged and kept like a sweep's. */
export const hear = internalAction({
  args: { accountId: v.id('accounts'), requestId: v.id('requests') },
  handler: async (ctx, args): Promise<HeardResult | { skipped: string }> => {
    const asksBy = asksDeadline(Date.now())
    const { account, workspace } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: args.accountId })
    if (!listens(account)) return { skipped: 'replies are off' }
    const request = await ctx.runQuery(internal.internal.listening.answeredRequest, { requestId: args.requestId })
    const read = { subreddit: request.ask.subreddit, rules: request.answer.rules }
    const known = new Set(await ctx.runQuery(internal.internal.replies.droppedKnown, { accountId: args.accountId }))
    const heard = request.answer.posts.filter((post) => !known.has(post.externalId)).map(heardFromReddit)
    const result = await judgeAndStore(ctx, { account, workspace, reader: extensionReader(account, read) }, heard, asksBy)
    await keepRulesRead(ctx, account, read, asksBy)
    return result
  },
})
