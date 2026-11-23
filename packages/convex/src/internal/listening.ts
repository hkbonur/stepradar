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

type Answered = { ask: Doc<'requests'>['ask']; answer: RequestAnswer }

/** A request the extension answered, with what it read. */
export const answeredRequest = internalQuery({
  args: { requestId: v.id('requests') },
  handler: async (ctx, args): Promise<Answered> => {
    const request = await ctx.db.get(args.requestId)
    if (request?.status.kind !== 'answered') throw new Error(`request ${args.requestId} is not answered`)
    return { ask: request.ask, answer: request.status.answer }
  },
})

/** A post the extension read whole, as the listener hears a found thread. */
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

/** Hears what the extension read for one subreddit: the posts not dropped before, judged and kept like a sweep's. */
export const hear = internalAction({
  args: { accountId: v.id('accounts'), requestId: v.id('requests') },
  handler: async (ctx, args): Promise<HeardResult | { skipped: string }> => {
    const { account, workspace } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: args.accountId })
    if (!listens(account)) return { skipped: 'replies are off' }
    const keys = await ctx.runQuery(internal.internal.keys.stored, {})
    const request = await ctx.runQuery(internal.internal.listening.answeredRequest, { requestId: args.requestId })
    const known = new Set(await ctx.runQuery(internal.internal.replies.droppedKnown, { accountId: args.accountId }))
    const heard = request.answer.posts.filter((post) => !known.has(post.externalId)).map(heardFromReddit)
    return judgeAndStore(ctx, { account, workspace, reader: extensionReader(account, request), keys }, heard)
  },
})
