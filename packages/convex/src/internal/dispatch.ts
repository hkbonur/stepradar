import { ConvexError, v } from 'convex/values'
import type { JobKind } from '@stepradar/shared'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import { enqueueJob, markDone, markFailed, markRunning } from '../jobs/queue'

/**
 * Runs one job. Every agent action is reached from here, so a job's row
 * carries what happened: running, done with a result, or failed with the
 * error.
 */

const RUNNERS: Record<JobKind, (ctx: ActionCtx, job: Doc<'jobs'>) => Promise<unknown>> = {
  poll_comments: (ctx, job) => ctx.runAction(internal.internal.comments.poll, { accountId: job.accountId }),
  import_history: (ctx, job) => ctx.runAction(internal.internal.researcher.importHistory, { accountId: job.accountId }),
  learn_voice: (ctx, job) => ctx.runAction(internal.internal.analyst.learnVoice, { accountId: job.accountId }),
  // A sweep the extension read carries its request (internal/listening.ts); any other searches through the account's reader.
  listen: (ctx, job) =>
    job.requestId === undefined
      ? ctx.runAction(internal.internal.replies.listen, { accountId: job.accountId })
      : ctx.runAction(internal.internal.listening.hear, { accountId: job.accountId, requestId: job.requestId }),
  web_search: (ctx, job) => ctx.runAction(internal.internal.webSearch.search, { accountId: job.accountId }),
  write_replies: (ctx, job) => ctx.runAction(internal.internal.replies.writeReplies, { accountId: job.accountId }),
  match: (ctx, job) => ctx.runAction(internal.internal.match.match, { accountId: job.accountId }),
}

export const runJob = internalAction({
  args: { jobId: v.id('jobs') },
  handler: async (ctx, args): Promise<void> => {
    const job = await ctx.runQuery(internal.internal.dispatch.getJob, { jobId: args.jobId })
    if (!job) throw new Error(`job ${args.jobId} not found`)
    if (job.status !== 'queued') return
    const run = RUNNERS[job.kind]
    await ctx.runMutation(internal.internal.dispatch.setRunning, { jobId: args.jobId })
    try {
      const result = await run(ctx, job)
      await ctx.runMutation(internal.internal.dispatch.setDone, { jobId: args.jobId, result })
    } catch (error) {
      await ctx.runMutation(internal.internal.dispatch.setFailed, { jobId: args.jobId, error: failureOf(error) })
    }
  },
})

/**
 * What a failed job says: a refusal's own words (lib/errors.ts), which an
 * action called from here wraps in "Uncaught ConvexError" and its stack; any
 * other error's message as it is, since that is a bug the operator reads raw.
 */
function failureOf(error: unknown): string {
  if (error instanceof ConvexError && typeof error.data === 'string') return error.data
  return error instanceof Error ? error.message : String(error)
}

export const getJob = internalQuery({
  args: { jobId: v.id('jobs') },
  handler: async (ctx, args): Promise<Doc<'jobs'> | null> => ctx.db.get(args.jobId),
})

export const setRunning = internalMutation({
  args: { jobId: v.id('jobs') },
  handler: async (ctx, args) => markRunning(ctx, args.jobId),
})

export const setDone = internalMutation({
  args: { jobId: v.id('jobs'), result: v.any() },
  handler: async (ctx, args) => markDone(ctx, args.jobId, args.result),
})

export const setFailed = internalMutation({
  args: { jobId: v.id('jobs'), error: v.string() },
  handler: async (ctx, args) => markFailed(ctx, args.jobId, args.error),
})

/** Retry a failed job: a fresh row of the same kind for the same account, so the audit trail keeps the failure. */
export const retryJob = internalMutation({
  args: { jobId: v.id('jobs') },
  handler: async (ctx, args): Promise<Id<'jobs'>> => {
    const job = await ctx.db.get(args.jobId)
    if (!job) throw new Error(`job ${args.jobId} not found`)
    return enqueueJob(ctx, { kind: job.kind, accountId: job.accountId })
  },
})
