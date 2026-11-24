import { internalMutation } from '../_generated/server'
import { failStoppedJobs } from '../core/jobs'

/** Upkeep the crons run across every account: what no single agent's work would ever clear up. */

/** Fails the jobs whose action was stopped at Convex's limit (core/jobs.ts `failStoppedJobs`). */
export const failStuckJobs = internalMutation({
  args: {},
  handler: async (ctx): Promise<number> => failStoppedJobs(ctx, Date.now()),
})
