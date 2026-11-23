import type { HeardThread, RedditPost, RequestAnswer } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { internalAction, internalQuery } from '../_generated/server'
import { listens } from '../core/budget'
import { sameCommunity } from '../core/communities'
import type { PlatformReader } from '../providers/platforms'
import { judgeAndStore, type HeardResult } from './replies'

/**
 * Listening through the extension (ADR 0009, decision 4): a listen job that
 * carries a request hears what the extension read, the way a sweep hears
 * what a reader found (internal/replies.ts `judgeAndStore`).
 */

/** A request to read, answered: a post is heard where it is answered (core/posting.ts), never by a listen job. */
type Answered = {
  ask: Exclude<Doc<'requests'>['ask'], { kind: 'post_reply' }>
  answer: Exclude<RequestAnswer, { kind: 'post_reply' }>
}

/** A request the extension answered, with what it read. */
export const answeredRequest = internalQuery({
  args: { requestId: v.id('requests') },
  handler: async (ctx, args): Promise<Answered> => {
    const request = await ctx.db.get(args.requestId)
    if (request?.status.kind !== 'answered') throw new Error(`request ${args.requestId} is not answered`)
    const { ask } = request
    const answer = request.status.answer
    if (ask.kind === 'post_reply' || answer.kind === 'post_reply') throw new Error(`request ${args.requestId} is a post, not a read`)
    return { ask, answer }
  },
})

/** A post the extension read, as the listener hears it: found by its sweep. */
function heardFromReddit(post: RedditPost): HeardThread {
  const { score, ...thread } = post
  return { ...thread, reach: score, origin: 'search' }
}

/**
 * What stands in for Reddit's reader: the subreddit's rules, when the
 * request asked for them and the extension could read them. Any other
 * community's rules are unread, so its posts wait for a sweep that reads them.
 */
function extensionReader(account: Doc<'accounts'>, request: Answered): PlatformReader {
  return {
    platform: account.platform,
    name: 'extension',
    rules: async (community) => {
      if (!sameCommunity(community, request.ask.subreddit) || request.answer.rules === null) {
        throw new Error(`The extension did not read the rules of r/${community}.`)
      }
      return request.answer.rules
    },
  }
}

/**
 * Reddit's reader outside a sweep: the extension reads a subreddit's rules
 * only with its new posts, so rules not read this week wait for a sweep of
 * the subreddit, and the writer never answers there without them.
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
    const { account, workspace } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: args.accountId })
    if (!listens(account)) return { skipped: 'replies are off' }
    const request = await ctx.runQuery(internal.internal.listening.answeredRequest, { requestId: args.requestId })
    // No pass asks for a thread read whole since the web search went (ADR 0010); a later slice reads the comments under
    // posted replies this way.
    if (request.answer.kind === 'read_thread') throw new Error(`request ${args.requestId} read a thread whole, which no pass hears`)
    const known = new Set(await ctx.runQuery(internal.internal.replies.droppedKnown, { accountId: args.accountId }))
    const heard = request.answer.posts.filter((post) => !known.has(post.externalId)).map(heardFromReddit)
    return judgeAndStore(ctx, { account, workspace, reader: extensionReader(account, request) }, heard)
  },
})
