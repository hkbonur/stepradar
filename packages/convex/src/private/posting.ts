import { v } from 'convex/values'
import { mutation, query } from '../_generated/server'
import { claimStudioKey as claimKey, postingStates, submitReply, type PostingState } from '../core/posting'

/** Submit (ADR 0009, decision 5): the studio key, posting an approved draft, and where each submitted reply stands. */

/** The studio claims the key it keeps in its own browser storage; only the first to ask gets it. */
export const claimStudioKey = mutation({
  args: { key: v.string() },
  handler: async (ctx, args): Promise<void> => claimKey(ctx, args.key, Date.now()),
})

export const submit = mutation({
  args: { replyId: v.id('replies'), text: v.string(), key: v.string() },
  handler: async (ctx, args): Promise<void> => submitReply(ctx, args, Date.now()),
})

export const states = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<{ submits: boolean; posting: Record<string, PostingState> }> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    return postingStates(ctx, account, Date.now())
  },
})
