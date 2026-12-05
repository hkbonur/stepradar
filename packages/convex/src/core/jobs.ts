import type { JobStatus } from '@stepradar/shared'
import { z } from 'zod'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { markFailed } from '../jobs/queue'

type Reader = { db: QueryCtx['db'] }

/** A job in one of these statuses means one of the account's agents is at work. */
const ACTIVE_JOB_STATUSES = ['queued', 'running'] as const satisfies readonly JobStatus[]

/**
 * The accounts with a job queued or running. The roster and the account page
 * both read it here, so the sidebar and the page header never disagree. It
 * goes through the status index, because the jobs table keeps every finished
 * job forever and only the active ones are few.
 */
export async function workingAccountIds(ctx: Reader): Promise<Set<Id<'accounts'>>> {
  const ids = new Set<Id<'accounts'>>()
  for (const status of ACTIVE_JOB_STATUSES) {
    const jobs = await ctx.db
      .query('jobs')
      .withIndex('by_status', (q) => q.eq('status', status))
      .collect()
    for (const job of jobs) {
      // A job may belong to no account; it keeps nobody busy.
      ids.add(job.accountId)
    }
  }
  return ids
}

/**
 * Jobs of one account this far apart or closer belong to one run: a sweep's
 * places come back from the extension within minutes, an hour from the next.
 */
export const RUN_GAP_MS = 20 * 60_000

/** How long Convex lets one action run: a job still running past it lost its action, which nothing will finish. */
export const ACTION_LIMIT_MS = 10 * 60_000

/** How long past the action limit a running job is taken as stopped: room for the dispatcher's own writes around the action. */
const STOPPED_MARGIN_MS = 5 * 60_000

/** Why a job its action outlived failed, as the inbox shows it. */
const STOPPED_AT_LIMIT = 'It ran longer than the 10 minutes one run may take, so it was stopped: the next run tries again.'

/**
 * How long a job may stay queued: its run is scheduled the moment it is
 * queued (jobs/queue.ts `enqueueJob`), so one still queued this long after
 * lost its run, which nothing will start.
 */
const QUEUED_LIMIT_MS = 15 * 60_000

/** Why a job whose run never started failed, as the inbox shows it. */
const NEVER_STARTED = 'It waited 15 minutes for its run to start and it never did, so it was stopped: the next run tries again.'

/**
 * Fails every job nothing will ever finish: one still running past the
 * action limit and its margin, whose action was stopped, and one still
 * queued past QUEUED_LIMIT_MS, whose run never started. Left as they are,
 * the account would look busy for good, and a queued writer would keep every
 * later one from being queued (jobs/queue.ts `enqueueJob`). A refusal, so
 * the inbox shows it with Retry. Returns how many it failed.
 */
export async function failAbandonedJobs(ctx: MutationCtx, now: number): Promise<number> {
  const of = (status: 'queued' | 'running') =>
    ctx.db
      .query('jobs')
      .withIndex('by_status', (q) => q.eq('status', status))
      .collect()
  const stopped = (await of('running')).filter((job) => now - (job.startedAt ?? job.createdAt) > ACTION_LIMIT_MS + STOPPED_MARGIN_MS)
  const neverStarted = (await of('queued')).filter((job) => now - job.createdAt > QUEUED_LIMIT_MS)
  for (const job of stopped) await markFailed(ctx, job._id, { error: STOPPED_AT_LIMIT, refused: true })
  for (const job of neverStarted) await markFailed(ctx, job._id, { error: NEVER_STARTED, refused: true })
  return stopped.length + neverStarted.length
}

const heardSchema = z.object({ read: z.number(), kept: z.number(), switchers: z.number().optional() })

/** What a finished sweep read and kept; null for any other job, and for a sweep that read nothing itself (it asked the extension). */
export function sweepOf(job: Pick<Doc<'jobs'>, 'kind' | 'status' | 'result'>): { read: number; kept: number; switchers: number } | null {
  if (job.kind !== 'listen' || job.status !== 'done') return null
  const heard = heardSchema.safeParse(job.result)
  if (!heard.success) return null
  return { read: heard.data.read, kept: heard.data.kept, switchers: heard.data.switchers ?? 0 }
}
