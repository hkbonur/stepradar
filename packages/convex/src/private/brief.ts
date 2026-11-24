import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { mutation } from '../_generated/server'
import { startBrief } from '../core/brief'

/**
 * The operator asks Claude for a brief on a draft (core/brief.ts): "Brief me"
 * where none was made, "Brief again" on the draft as their editor holds it.
 * The ask waits for the session in the background; the open item shows it
 * asked, then the brief or why it failed.
 */
export const ask = mutation({
  args: { replyId: v.id('replies'), draft: v.string() },
  handler: async (ctx, args): Promise<void> => {
    await startBrief(ctx, args.replyId, Date.now())
    await ctx.scheduler.runAfter(0, internal.internal.brief.brief, args)
  },
})
