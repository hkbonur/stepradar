import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { mutation } from '../_generated/server'

export const retry = mutation({
  args: { jobId: v.id('jobs') },
  handler: async (ctx, args): Promise<Id<'jobs'>> => ctx.runMutation(internal.internal.dispatch.retryJob, { jobId: args.jobId }),
})
