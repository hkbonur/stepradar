import { v } from 'convex/values'
import { internalMutation } from '../_generated/server'
import { forgetHeldBack, keepRankedThreads } from '../core/rankedThreads'

/** Keeps the ranked threads a backlink pass's search of Google showed, and asks the extension to read the new ones (ADR 0018). */
export const keep = internalMutation({
  args: { requestId: v.id('requests') },
  handler: async (ctx, args): Promise<number> => {
    const request = await ctx.db.get(args.requestId)
    if (request === null) throw new Error(`request ${args.requestId} not found`)
    return keepRankedThreads(ctx, request, Date.now())
  },
})

/** Forgets the ranked threads a listen held back for unread rules, so a later pass reads them again (core `forgetHeldBack`). */
export const forget = internalMutation({
  args: { externalIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<void> => forgetHeldBack(ctx, args.externalIds),
})
