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
 * Fails every job still running past the action limit and its margin: its
 * action was stopped, so nothing else would ever mark it, and the account
 * would look busy for good. A refusal, so the inbox shows it with Retry.
 * Returns how many it failed.
 */
export async function failStoppedJobs(ctx: MutationCtx, now: number): Promise<number> {
  const running = await ctx.db
    .query('jobs')
    .withIndex('by_status', (q) => q.eq('status', 'running'))
    .collect()
  const stopped = running.filter((job) => now - (job.startedAt ?? job.createdAt) > ACTION_LIMIT_MS + STOPPED_MARGIN_MS)
  for (const job of stopped) await markFailed(ctx, job._id, { error: STOPPED_AT_LIMIT, refused: true })
  return stopped.length
}

const heardSchema = z.object({ read: z.number(), kept: z.number(), switchers: z.number().optional() })

/** What a finished sweep read and kept; null for any other job, and for a sweep that read nothing itself (it asked the extension). */
export function sweepOf(job: Pick<Doc<'jobs'>, 'kind' | 'status' | 'result'>): { read: number; kept: number; switchers: number } | null {
  if (job.kind !== 'listen' || job.status !== 'done') return null
  const heard = heardSchema.safeParse(job.result)
  if (!heard.success) return null
  return { read: heard.data.read, kept: heard.data.kept, switchers: heard.data.switchers ?? 0 }
}
