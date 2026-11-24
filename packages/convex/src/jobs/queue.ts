import { JOB_KINDS, type JobKind } from '@stepradar/shared'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

/** The one place a job is created: every job works for one account, and is scheduled right away. */
export async function enqueueJob(
  ctx: MutationCtx,
  args: { kind: JobKind; accountId: Id<'accounts'>; requestId?: Id<'requests'> }
): Promise<Id<'jobs'>> {
  const jobId = await ctx.db.insert('jobs', {
    kind: args.kind,
    role: JOB_KINDS[args.kind].role,
    status: 'queued',
    accountId: args.accountId,
    ...(args.requestId === undefined ? {} : { requestId: args.requestId }),
    attempts: 0,
    createdAt: Date.now(),
  })
  await ctx.scheduler.runAfter(0, internal.internal.dispatch.runJob, { jobId })
  return jobId
}

export async function markRunning(ctx: MutationCtx, jobId: Id<'jobs'>): Promise<void> {
  const job = await ctx.db.get(jobId)
  if (!job) throw new Error(`job ${jobId} not found`)
  await ctx.db.patch(jobId, { status: 'running', startedAt: Date.now(), attempts: job.attempts + 1 })
}

export async function markDone(ctx: MutationCtx, jobId: Id<'jobs'>, result: unknown): Promise<void> {
  await ctx.db.patch(jobId, { status: 'done', result, finishedAt: Date.now(), error: undefined, refused: undefined })
}

export async function markFailed(ctx: MutationCtx, jobId: Id<'jobs'>, failure: { error: string; refused: boolean }): Promise<void> {
  await ctx.db.patch(jobId, { status: 'failed', ...failure, finishedAt: Date.now() })
}
