import { plural, type JobStatus } from '@stepradar/shared'
import { z } from 'zod'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { droppedSince } from './dropped'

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

/** What a finished job did, in one line the job lists show (`jobOutcome`), or why it did nothing. */
export type JobOutcome = { kind: 'did'; line: string } | { kind: 'skipped'; why: string } | { kind: 'none' }

const skippedSchema = z.object({ skipped: z.string() })
const heardSchema = z.object({ read: z.number(), kept: z.number(), switchers: z.number().optional() })
const webSchema = z.object({
  asked: z.number(),
  found: z.number(),
  whole: z.object({ kept: z.number() }).optional(),
  snippets: z.object({ kept: z.number() }).optional(),
})
const writtenSchema = z.object({ drafts: z.number(), skipped: z.number() })

/**
 * A finished job's result, read for the operator: what a sweep read and kept,
 * what the web search asked and kept, what the writer drafted, or why the job
 * did nothing at all (a missing key, replies off), which is not a success.
 */
export function jobOutcome(job: Pick<Doc<'jobs'>, 'kind' | 'status' | 'result'>): JobOutcome {
  if (job.status !== 'done') return { kind: 'none' }
  const skipped = skippedSchema.safeParse(job.result)
  if (skipped.success) return { kind: 'skipped', why: skipped.data.skipped }
  if (job.kind === 'listen') {
    const heard = heardSchema.safeParse(job.result)
    if (!heard.success) return { kind: 'none' }
    const { read, kept, switchers = 0 } = heard.data
    const stuck = switchers > 0 ? `, ${switchers} stuck with a competitor` : ''
    return { kind: 'did', line: `read ${read} new ${plural(read, 'thread', 'threads')}, kept ${kept}${stuck}` }
  }
  if (job.kind === 'web_search') {
    const web = webSchema.safeParse(job.result)
    if (!web.success) return { kind: 'none' }
    const kept = web.data.whole?.kept ?? web.data.snippets?.kept ?? 0
    return { kind: 'did', line: `${web.data.asked} searches, ${web.data.found} threads found, kept ${kept}` }
  }
  if (job.kind === 'write_replies') {
    const written = writtenSchema.safeParse(job.result)
    if (!written.success) return { kind: 'none' }
    return { kind: 'did', line: `${written.data.drafts} drafted, ${written.data.skipped} passed on` }
  }
  return { kind: 'none' }
}

/** A job as the job lists show it: the row and what it did (`jobOutcome`). */
export function jobRowOf(job: Doc<'jobs'>): Doc<'jobs'> & { outcome: JobOutcome } {
  return { ...job, outcome: jobOutcome(job) }
}

const WEEK_MS = 7 * 86_400_000

/** The account's newest finished sweep, with what it did; null before its first. */
async function lastSweep(ctx: Reader, accountId: Id<'accounts'>) {
  const jobs = await ctx.db
    .query('jobs')
    .withIndex('by_account_kind', (q) => q.eq('accountId', accountId).eq('kind', 'listen'))
    .order('desc')
    .take(5)
  const job = jobs.find((row) => row.status === 'done' || row.status === 'failed')
  return job === undefined ? null : { at: job.finishedAt ?? job.createdAt, status: job.status, outcome: jobOutcome(job) }
}

/** What the account page says of listening: the last sweep, and how many threads were dropped this week. */
export async function listeningOf(ctx: Reader, accountId: Id<'accounts'>, now: number) {
  return { listen: await lastSweep(ctx, accountId), droppedThisWeek: await droppedSince(ctx, accountId, now - WEEK_MS) }
}
