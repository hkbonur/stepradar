import { communityLabel, placeOf } from '@stepradar/shared'
import { v } from 'convex/values'
import type { Id } from '../_generated/dataModel'
import { mutation, query, action } from '../_generated/server'
import { draftAnyway as draftPassedAnyway, markReplyPosted, openReply, passedSince, skipReply } from '../core/replies'
import { droppedSince } from '../core/dropped'
import { refusal } from '../lib/errors'
import { skipWhyValidator } from '../lib/validators'
import { internal } from '../_generated/api'
import { readCommunityRules } from '../internal/communities'
import { platformReader } from '../providers/platforms'
import { readsThroughExtension } from '../core/requests'
import { rulesFromSweeps } from '../internal/listening'
import { startSweep } from '../core/listening'
import { asksDeadline } from '../core/model'

/** How far back an account's page lists the threads the listener read and did not keep. */
const DROPPED_SHOWN_MS = 7 * 86_400_000

/** The threads the classifier read and kept no reply for in the last DROPPED_SHOWN_MS, newest first, with why (core/dropped.ts). */
export const dropped = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) return null
    const rows = await droppedSince(ctx, account._id, Date.now() - DROPPED_SHOWN_MS)
    return rows.map((row) => ({ _id: row._id, thread: row.thread, reason: row.reason, droppedAt: row.droppedAt }))
  },
})

/**
 * The found threads the writer or the judge passed on in the last
 * DROPPED_SHOWN_MS, newest first, with why: kept by the listener, so the
 * operator may want a reply all the same (core `passedByWriter`).
 */
export const passed = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) return null
    const rows = await passedSince(ctx, account._id, Date.now() - DROPPED_SHOWN_MS)
    return rows.map((row) => ({ _id: row._id, thread: row.thread, reason: row.skipReason, passedAt: row.writtenAt }))
  },
})

/** The operator wants a reply to a thread the writer or the judge passed on: the writer answers it, first and outside the budget. */
export const draftAnyway = mutation({
  args: { replyId: v.id('replies') },
  handler: async (ctx, args): Promise<void> => {
    await draftPassedAnyway(ctx, args.replyId, Date.now())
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
    const asksBy = asksDeadline(Date.now())
    const row = await ctx.runQuery(internal.internal.replies.droppedRow, { droppedId: args.droppedId })
    const community = row.thread.community
    if (community !== null) {
      const { account } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: row.accountId })
      const reader = readsThroughExtension(account) ? rulesFromSweeps(account) : platformReader(placeOf(account))
      const [failed] = (await readCommunityRules(ctx, { account, reader }, [community], asksBy)).unread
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
