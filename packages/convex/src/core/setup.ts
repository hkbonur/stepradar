import { REQUEST_STATUSES, type JobStatus, type RequestStatus } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { providersMode } from '../lib/env'
import { accountRefOf } from './accounts'
import { sweepOf } from './jobs'
import { sessionStatus } from './model'

/**
 * The setup as Stepradar sees it (CONTEXT.md, Setup): whether the product
 * is set up, when a session and the extension were last seen, and for the
 * account the last steps are about, where it listens
 * and how its first listen goes. The studio works out the step from it, so a
 * setup left halfway resumes where it stopped.
 */

type Reader = { db: QueryCtx['db'] }

/** How far back a first listen is read: a sweep's reads and the jobs that hear them start within the hour. */
const FIRST_LISTEN_MS = 60 * 60_000

/** One subreddit the extension was asked to read in the first listen, or (null) Reddit's search, and where that read stands. */
export interface FirstListenRead {
  subreddit: string | null
  status: RequestStatus
  error: string | null
}

/** One listen job of the first listen: where it stands, what it read and kept once done, and why it failed. */
export interface FirstListenJob {
  status: JobStatus
  read: number | null
  kept: number | null
  error: string | null
}

/** The account the last steps are about: the first run's, the oldest, or the one the studio names (none when its id names none). */
export type SetupAccountChoice = { kind: 'oldest' } | { kind: 'named'; id: Id<'accounts'> | null }

export async function setupProgress(ctx: Reader, now: number, choice: SetupAccountChoice) {
  const workspace = await ctx.db.query('workspaces').first()
  const accounts = (await ctx.db.query('accounts').collect()).sort((a, b) => a.createdAt - b.createdAt)
  const session = await sessionStatus(ctx, now)
  const extension = await ctx.db.query('extension').first()
  const account = choice.kind === 'oldest' ? accounts[0] : accounts.find((candidate) => candidate._id === choice.id)
  return {
    product: workspace !== null,
    // Only real mode asks the session anything; the tests and the demo seed run on the mock.
    session: {
      needed: providersMode() === 'real',
      listening: session.listening,
      lastSeenAt: session.lastSeenAt,
      waiting: session.waiting,
    },
    extension: { lastClaimAt: extension?.lastClaimAt ?? null },
    account: account === undefined ? null : await setupAccount(ctx, account, now),
  }
}

async function setupAccount(ctx: Reader, account: Doc<'accounts'>, now: number) {
  const since = now - FIRST_LISTEN_MS
  return {
    ...accountRefOf(account),
    listensIn: account.listensIn ?? [],
    listened: await listenedEver(ctx, account._id),
    reads: await recentReads(ctx, account._id, since),
    jobs: await recentListens(ctx, account._id, since),
  }
}

/**
 * Whether the account was ever swept: a listen job, or a request to the
 * extension, which reads a subreddit before it reads anything else of the
 * account's.
 */
async function listenedEver(ctx: Reader, accountId: Id<'accounts'>): Promise<boolean> {
  const job = await ctx.db
    .query('jobs')
    .withIndex('by_account_kind', (q) => q.eq('accountId', accountId).eq('kind', 'listen'))
    .first()
  const request = await ctx.db
    .query('requests')
    .withIndex('by_account_status', (q) => q.eq('accountId', accountId))
    .first()
  return job !== null || request !== null
}

/**
 * The subreddits the extension was asked to read lately, and its search of
 * the account's site (Reddit, X, LinkedIn), the newest ask of each: those answered or failed within the hour,
 * and every one still waiting or claimed, however old, since it still waits
 * on the extension. The search comes last.
 */
async function recentReads(ctx: Reader, accountId: Id<'accounts'>, since: number): Promise<FirstListenRead[]> {
  const byStatus = await Promise.all(
    REQUEST_STATUSES.map((status) =>
      ctx.db
        .query('requests')
        .withIndex('by_account_status', (q) => {
          const ofStatus = q.eq('accountId', accountId).eq('status.kind', status)
          return status === 'queued' || status === 'claimed' ? ofStatus : ofStatus.gte('_creationTime', since)
        })
        .collect()
    )
  )
  const requests = byStatus.flat()
  const newest = new Map<string | null, Doc<'requests'>>()
  for (const request of requests) {
    const { ask } = request
    // A site's search (Reddit's, X's, LinkedIn's) is kept as the read of no subreddit; comments and posts are no sweep.
    if (ask.kind === 'read_comments' || ask.kind === 'post_reply') continue
    const subreddit = ask.kind === 'read_subreddit' ? ask.subreddit : null
    const kept = newest.get(subreddit)
    if (kept === undefined || kept.createdAt < request.createdAt) newest.set(subreddit, request)
  }
  const order = ([a]: [string | null, unknown], [b]: [string | null, unknown]) => {
    if (a === null || b === null) return a === null ? 1 : -1
    return a.localeCompare(b)
  }
  return [...newest].sort(order).map(([subreddit, request]) => ({
    subreddit,
    status: request.status.kind,
    error: request.status.kind === 'failed' ? request.status.error : null,
  }))
}

/** The account's listen jobs of the last hour, oldest first. */
async function recentListens(ctx: Reader, accountId: Id<'accounts'>, since: number): Promise<FirstListenJob[]> {
  const jobs = await ctx.db
    .query('jobs')
    .withIndex('by_account_kind', (q) => q.eq('accountId', accountId).eq('kind', 'listen').gte('_creationTime', since))
    .collect()
  return jobs.map((job) => {
    const sweep = sweepOf(job)
    return { status: job.status, read: sweep?.read ?? null, kept: sweep?.kept ?? null, error: job.error ?? null }
  })
}
