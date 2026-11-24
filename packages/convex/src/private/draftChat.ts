import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { mutation, query } from '../_generated/server'
import { sendDraftMessage, turnsOf } from '../core/draftChat'

/**
 * The draft chat on the open reply (core/draftChat.ts): the operator's
 * message, sent with the draft as their editor holds it, is answered by the
 * session in the background; the turns show under the draft.
 */
export const send = mutation({
  args: { replyId: v.id('replies'), message: v.string(), draft: v.string() },
  handler: async (ctx, args): Promise<void> => {
    const turnId = await sendDraftMessage(ctx, args, Date.now())
    await ctx.scheduler.runAfter(0, internal.internal.draftChat.answer, { turnId })
  },
})

/** The draft's turns, oldest first. */
export const turns = query({
  args: { replyId: v.id('replies') },
  handler: async (ctx, args): Promise<Doc<'draftChatTurns'>[]> => turnsOf(ctx, args.replyId),
})
