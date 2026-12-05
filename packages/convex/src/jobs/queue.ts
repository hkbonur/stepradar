import { JOB_KINDS, type JobKind } from '@stepradar/shared'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

/** The kinds of job an account runs one of at a time: two writers at once would spend the reply budget twice. */
const ONE_AT_A_TIME: readonly JobKind[] = ['write_replies']

/**
 * The one place a job is created: every job works for one account, and is
 * scheduled right away. A kind the account runs one of at a time is not
 * queued again while one is queued or running: that one is returned, and it
 * answers what this one would have. `followUpOf` is the running job queueing
 * its own next run as it ends, which does not count.
 */
export async function enqueueJob(
  ctx: MutationCtx,
  args: { kind: JobKind; accountId: Id<'accounts'>; requestId?: Id<'requests'>; followUpOf?: Id<'jobs'> }
): Promise<Id<'jobs'>> {
  if (ONE_AT_A_TIME.includes(args.kind)) {
    const active = await activeJob(ctx, args.kind, args.accountId, args.followUpOf)
    if (active !== null) return active
  }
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

/** The account's job of `kind` queued or running, other than `besides`; null when none is. */
async function activeJob(ctx: MutationCtx, kind: JobKind, accountId: Id<'accounts'>, besides: Id<'jobs'> | undefined) {
  for (const status of ['queued', 'running'] as const) {
    // Through the status index: the jobs queued or running are few, the account's finished ones of a month many.
    const jobs = await ctx.db
      .query('jobs')
      .withIndex('by_status', (q) => q.eq('status', status))
      .collect()
    const active = jobs.find((job) => job.kind === kind && job.accountId === accountId && job._id !== besides)
    if (active !== undefined) return active._id
  }
  return null
}

/**
 * The job, now running; null when it is no longer queued: it ran already, or
 * the upkeep failed it for waiting too long (core/jobs.ts `failAbandonedJobs`),
 * and a second run of it would work beside the next one.
 */
export async function claimJob(ctx: MutationCtx, jobId: Id<'jobs'>): Promise<Doc<'jobs'> | null> {
  const job = await ctx.db.get(jobId)
  if (!job) throw new Error(`job ${jobId} not found`)
  if (job.status !== 'queued') return null
  const running: Pick<Doc<'jobs'>, 'status' | 'startedAt' | 'attempts'> = {
    status: 'running',
    startedAt: Date.now(),
    attempts: job.attempts + 1,
  }
  await ctx.db.patch(jobId, running)
  return { ...job, ...running }
}

export async function markDone(ctx: MutationCtx, jobId: Id<'jobs'>, result: unknown): Promise<void> {
  await ctx.db.patch(jobId, { status: 'done', result, finishedAt: Date.now(), error: undefined, refused: undefined })
}

export async function markFailed(ctx: MutationCtx, jobId: Id<'jobs'>, failure: { error: string; refused: boolean }): Promise<void> {
  await ctx.db.patch(jobId, { status: 'failed', ...failure, finishedAt: Date.now() })
}
