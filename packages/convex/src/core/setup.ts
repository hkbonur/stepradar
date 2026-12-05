import { REQUEST_STATUSES, type JobStatus, type RequestStatus } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { providersMode } from '../lib/env'
import { accountRefOf } from './accounts'
import { sweepOf } from './jobs'
import { sessionStatus } from './model'

/**
 * The setup as Stepradar sees it (CONTEXT.md, Setup): whether the product
 * is set up, whether the providers are real or the demo's mock (ADR 0002),
 * when a session and the extension were last seen, and for the account the
 * last steps are about, where it listens, how its first listen goes and the
 * drafts it came to. The studio works out the step from it, so a setup left
 * halfway resumes where it stopped.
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

/** One write of replies after the first listen: where it stands, and why it failed. */
export interface FirstListenWrite {
  status: JobStatus
  error: string | null
}

/**
 * How many of the account's replies a first listen shows by status, at most:
 * enough to say "3 drafts", while the query, read again every 15 seconds,
 * stays small. The inbox lists them all.
 */
const REPLIES_COUNTED = 25

/** The account the last steps are about: the first run's, the oldest, or the one the studio names (none when its id names none). */
export type SetupAccountChoice = { kind: 'oldest' } | { kind: 'named'; id: Id<'accounts'> | null }

export async function setupProgress(ctx: Reader, now: number, choice: SetupAccountChoice) {
  const workspace = await ctx.db.query('workspaces').first()
  const accounts = (await ctx.db.query('accounts').collect()).sort((a, b) => a.createdAt - b.createdAt)
  const session = await sessionStatus(ctx, now)
  const extension = await ctx.db.query('extension').first()
  const account = choice.kind === 'oldest' ? accounts[0] : accounts.find((candidate) => candidate._id === choice.id)
  const mode = providersMode()
  return {
    product: workspace !== null,
    mode,
    // Only real mode asks the session anything; the tests and the demo seed run on the mock.
    session: {
      needed: mode === 'real',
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
    writes: await recentWrites(ctx, account._id, since),
    replies: await repliesSoFar(ctx, account._id),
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
    // A site's search (Reddit's, X's, LinkedIn's) is kept as the read of no subreddit; comments, ranked threads and posts are no sweep.
    if (ask.kind === 'read_comments' || ask.kind === 'read_threads' || ask.kind === 'post_reply') continue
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

/** The account's writes of replies of the last hour, oldest first: what the first listen kept, being drafted. */
async function recentWrites(ctx: Reader, accountId: Id<'accounts'>, since: number): Promise<FirstListenWrite[]> {
  const jobs = await ctx.db
    .query('jobs')
    .withIndex('by_account_kind', (q) => q.eq('accountId', accountId).eq('kind', 'write_replies').gte('_creationTime', since))
    .collect()
  return jobs.map((job) => ({ status: job.status, error: job.error ?? null }))
}

/**
 * What the account's listening came to so far: the threads heard and not yet
 * written, and the drafts that wait for the operator, with the newest, which
 * the setup opens in the inbox. Each counted up to REPLIES_COUNTED.
 */
async function repliesSoFar(ctx: Reader, accountId: Id<'accounts'>) {
  const of = (status: 'heard' | 'draft') =>
    ctx.db
      .query('replies')
      .withIndex('by_account_status', (q) => q.eq('accountId', accountId).eq('status', status))
      .order('desc')
      .take(REPLIES_COUNTED)
  const [heard, drafts] = await Promise.all([of('heard'), of('draft')])
  return { heard: heard.length, drafts: drafts.length, newestDraft: drafts[0]?._id ?? null }
}
