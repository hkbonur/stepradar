import { v } from 'convex/values'
import { internalMutation } from '../_generated/server'
import { keepRankedThreads } from '../core/rankedThreads'

/** Keeps the ranked threads a backlink pass's search of Google showed, and asks the extension to read the new ones (ADR 0018). */
export const keep = internalMutation({
  args: { requestId: v.id('requests') },
  handler: async (ctx, args): Promise<number> => {
    const request = await ctx.db.get(args.requestId)
    if (request === null) throw new Error(`request ${args.requestId} not found`)
    return keepRankedThreads(ctx, request, Date.now())
  },
})
