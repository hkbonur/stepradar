import { ConvexError, v } from 'convex/values'
import type { JobKind } from '@stepradar/shared'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import { enqueueJob, markDone, markFailed, markRunning } from '../jobs/queue'
import { refusal } from '../lib/errors'

/**
 * Runs one job. Every agent action is reached from here, so a job's row
 * carries what happened: running, done with a result, or failed with the
 * error.
 */

const RUNNERS: Record<JobKind, (ctx: ActionCtx, job: Doc<'jobs'>) => Promise<unknown>> = {
  // What the extension read carries its request (internal/listening.ts, internal/comments.ts); any other job reads through
  // the account's reader.
  poll_comments: (ctx, job) =>
    job.requestId === undefined
      ? ctx.runAction(internal.internal.comments.poll, { accountId: job.accountId })
      : ctx.runAction(internal.internal.comments.hear, { accountId: job.accountId, requestId: job.requestId }),
  listen: (ctx, job) =>
    job.requestId === undefined
      ? ctx.runAction(internal.internal.replies.listen, { accountId: job.accountId })
      : ctx.runAction(internal.internal.listening.hear, { accountId: job.accountId, requestId: job.requestId }),
  write_replies: (ctx, job) => ctx.runAction(internal.internal.replies.writeReplies, { accountId: job.accountId, jobId: job._id }),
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
      await ctx.runMutation(internal.internal.dispatch.setFailed, { jobId: args.jobId, ...failureOf(error) })
    }
  },
})

/**
 * What a failed job says: a refusal's own words (lib/errors.ts), which an
 * action called from here wraps in "Uncaught ConvexError" and its stack, and
 * that it is one, so the inbox shows it as a blocker; any other error's
 * message as it is, since that is a bug the operator reads raw.
 */
function failureOf(error: unknown): { error: string; refused: boolean } {
  if (error instanceof ConvexError && typeof error.data === 'string') return { error: error.data, refused: true }
  return { error: error instanceof Error ? error.message : String(error), refused: false }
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
  args: { jobId: v.id('jobs'), error: v.string(), refused: v.boolean() },
  handler: async (ctx, args) => markFailed(ctx, args.jobId, { error: args.error, refused: args.refused }),
})

/**
 * Retry a failed job: a fresh row of the same kind for the same account, so
 * the audit trail keeps the failure, hearing the same request when it heard
 * one, since the extension answered it already; refused once that request
 * is forgotten (core/requests.ts `forgetRequests`).
 */
export const retryJob = internalMutation({
  args: { jobId: v.id('jobs') },
  handler: async (ctx, args): Promise<Id<'jobs'>> => {
    const job = await ctx.db.get(args.jobId)
    if (!job) throw new Error(`job ${args.jobId} not found`)
    if (job.requestId !== undefined && (await ctx.db.get(job.requestId)) === null) {
      throw refusal('What the extension read for this run is kept only two weeks and is gone: the next run reads it again.')
    }
    return enqueueJob(ctx, { kind: job.kind, accountId: job.accountId, requestId: job.requestId })
  },
})
