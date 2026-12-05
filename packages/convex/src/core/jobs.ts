import { DAY_MS, type JobStatus } from '@stepradar/shared'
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
 * goes through the status index, because the jobs table keeps a month of
 * finished jobs and only the active ones are few.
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

/**
 * How many of an account's newest jobs of one kind are read: the inbox reads
 * them for the last one that finished and the last sweep, so the upkeep
 * never forgets these, however old.
 */
export const JOBS_READ = 10

/** How long a finished job is kept: the Activity feed reads the operator's day, the inbox an account's newest few. */
export const JOBS_KEPT_MS = 30 * DAY_MS

/** How many finished jobs one page of forgetting reads. */
const FORGET_PAGE = 200

/** The statuses of a job that ended. */
const FINISHED_STATUSES = ['done', 'failed'] as const satisfies readonly JobStatus[]

/** Where forgetting old jobs goes on from: the status it reads and the page of it, and the age it forgets from. */
export interface JobsForgetCursor {
  before: number
  status: (typeof FINISHED_STATUSES)[number]
  page: string | null
}

/** Where forgetting starts: the jobs queued before JOBS_KEPT_MS ago, the done ones first. */
export function forgetJobsFrom(now: number): JobsForgetCursor {
  return { before: now - JOBS_KEPT_MS, status: 'done', page: null }
}

/**
 * Forgets one page of the jobs that finished and were queued before
 * `cursor.before`, except an account's JOBS_READ newest of a kind, which the
 * inbox reads however old they are. Returns where to go on from, null once
 * done.
 */
export async function forgetJobs(ctx: MutationCtx, cursor: JobsForgetCursor): Promise<JobsForgetCursor | null> {
  const { page, isDone, continueCursor } = await ctx.db
    .query('jobs')
    .withIndex('by_status', (q) => q.eq('status', cursor.status).lt('_creationTime', cursor.before))
    .paginate({ numItems: FORGET_PAGE, cursor: cursor.page })
  for (const job of page) {
    if (await amongNewestRead(ctx, job)) continue
    await ctx.db.delete(job._id)
  }
  if (!isDone) return { ...cursor, page: continueCursor }
  const next = FINISHED_STATUSES[FINISHED_STATUSES.indexOf(cursor.status) + 1]
  return next === undefined ? null : { before: cursor.before, status: next, page: null }
}

/** Whether the job is one of its account's JOBS_READ newest of its kind. */
async function amongNewestRead(ctx: Reader, job: Doc<'jobs'>): Promise<boolean> {
  const newer = await ctx.db
    .query('jobs')
    .withIndex('by_account_kind', (q) => q.eq('accountId', job.accountId).eq('kind', job.kind).gt('_creationTime', job._creationTime))
    .take(JOBS_READ)
  return newer.length < JOBS_READ
}

const heardSchema = z.object({ read: z.number(), kept: z.number(), switchers: z.number().optional() })

/** What a finished sweep read and kept; null for any other job, and for a sweep that read nothing itself (it asked the extension). */
export function sweepOf(job: Pick<Doc<'jobs'>, 'kind' | 'status' | 'result'>): { read: number; kept: number; switchers: number } | null {
  if (job.kind !== 'listen' || job.status !== 'done') return null
  const heard = heardSchema.safeParse(job.result)
  if (!heard.success) return null
  return { read: heard.data.read, kept: heard.data.kept, switchers: heard.data.switchers ?? 0 }
}
