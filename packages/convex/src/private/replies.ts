import { communityLabel, placeOf } from '@stepradar/shared'
import { v } from 'convex/values'
import type { Id } from '../_generated/dataModel'
import { mutation, query, action } from '../_generated/server'
import { askForReply, markReplyPosted, openReply, repliesView, skipReply } from '../core/replies'
import { refusal } from '../lib/errors'
import { skipWhyValidator } from '../lib/validators'
import { accountRefOf } from '../core/accounts'
import { internal } from '../_generated/api'
import { readCommunityRules } from '../internal/communities'
import { platformReader } from '../providers/platforms'
import { readsThroughExtension } from '../core/requests'
import { rulesFromSweeps } from '../internal/listening'
import { startSweep } from '../core/listening'

/** The replies page: the account's replies by where they stand, and today's budget. */
export const list = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) return null
    return {
      account: { ...accountRefOf(account), paused: account.paused },
      ...(await repliesView(ctx, account, Date.now())),
    }
  },
})

/** The operator posted a draft by hand, in these words; the link, when given, names the item the comments under it are read from. */
export const markPosted = mutation({
  args: { replyId: v.id('replies'), text: v.string(), url: v.optional(v.string()) },
  handler: async (ctx, args): Promise<void> => {
    await markReplyPosted(ctx, args.replyId, { text: args.text, url: args.url }, Date.now())
  },
})

/** The operator passes on a draft. */
export const skip = mutation({
  // Why, on a found thread; an answer to a comment is let go with no reason.
  args: { replyId: v.id('replies'), why: v.optional(skipWhyValidator) },
  handler: async (ctx, args): Promise<void> => {
    await skipReply(ctx, args.replyId, args.why)
  },
})

/** The operator asks for a reply to a post the account passed on; the writer drafts one for them. */
export const ask = mutation({
  args: { replyId: v.id('replies') },
  handler: async (ctx, args): Promise<void> => {
    await askForReply(ctx, args.replyId)
  },
})

/** Listen now instead of at the next hourly sweep. */
export const listenNow = mutation({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<void> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    const sweep = await startSweep(ctx, account, Date.now())
    if (sweep.kind === 'cannot') throw refusal(sweep.why)
  },
})

/**
 * A reply to a thread the classifier dropped, which the operator wants all
 * the same (core/dropped.ts): the writer answers only where it knows the
 * community's rules, so they are read first.
 */
export const draftDropped = action({
  args: { droppedId: v.id('droppedThreads') },
  handler: async (ctx, args): Promise<Id<'replies'>> => {
    const row = await ctx.runQuery(internal.internal.replies.droppedRow, { droppedId: args.droppedId })
    const community = row.thread.community
    if (community !== null) {
      const { account } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: row.accountId })
      const reader = readsThroughExtension(account) ? rulesFromSweeps(account) : platformReader(placeOf(account))
      const [failed] = (await readCommunityRules(ctx, { account, reader }, [community])).unread
      if (failed) {
        const label = communityLabel(account.platform, failed.name)
        throw refusal(`Stepradar could not read the rules of ${label}: ${failed.error} Try again once they can be read.`)
      }
    }
    return ctx.runMutation(internal.internal.replies.replyFromDroppedMutation, { droppedId: args.droppedId })
  },
})

/** The operator copied a draft or opened the thread it answers. */
export const opened = mutation({
  args: { replyId: v.id('replies') },
  handler: async (ctx, args) => openReply(ctx, args.replyId, Date.now()),
})
