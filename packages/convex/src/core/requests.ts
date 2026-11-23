import type { ReadSubredditAsk, RequestAnswer, RequestStatus } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import { sameCommunity } from './communities'

/**
 * Requests (shared requests.ts, ADR 0009, decision 3): what only the
 * extension can do, stored for it to claim once and answer. A request waits
 * until claimed; a claim the extension never answered is taken back after
 * CLAIM_MS, since the extension died or Chrome closed under it.
 */

type Reader = { db: QueryCtx['db'] }

/** How long the extension may hold a request it claimed before it is handed out again. */
const CLAIM_MS = 10 * 60_000

/** The statuses of a request still in the extension's hands or waiting for them. */
const OPEN_STATUSES = ['queued', 'claimed'] as const satisfies readonly RequestStatus[]

async function withStatus(ctx: Reader, status: RequestStatus): Promise<Doc<'requests'>[]> {
  return ctx.db
    .query('requests')
    .withIndex('by_status', (q) => q.eq('status.kind', status))
    .collect()
}

/** The account's requests still waiting or claimed. */
async function openRequestsOf(ctx: Reader, accountId: Id<'accounts'>): Promise<Doc<'requests'>[]> {
  const open = await Promise.all(
    OPEN_STATUSES.map((status) =>
      ctx.db
        .query('requests')
        .withIndex('by_account_status', (q) => q.eq('accountId', accountId).eq('status.kind', status))
        .collect()
    )
  )
  return open.flat()
}

/** Asks the extension to read a subreddit for the account; while one such request is open, it is the one returned. */
export async function askToRead(ctx: MutationCtx, accountId: Id<'accounts'>, ask: ReadSubredditAsk, now: number): Promise<Id<'requests'>> {
  const open = await openRequestsOf(ctx, accountId)
  const waiting = open.find((request) => sameCommunity(request.ask.subreddit, ask.subreddit))
  if (waiting) return waiting._id
  return ctx.db.insert('requests', { accountId, ask: { kind: 'read_subreddit', ...ask }, status: { kind: 'queued' }, createdAt: now })
}

/** The oldest request waiting, or claimed so long ago that its claim is taken back, now claimed; null when none is. */
export async function claimNext(ctx: MutationCtx, now: number): Promise<Doc<'requests'> | null> {
  const queued = await withStatus(ctx, 'queued')
  const abandoned = (await withStatus(ctx, 'claimed')).filter(
    (request) => request.status.kind === 'claimed' && now - request.status.at > CLAIM_MS
  )
  const next = [...queued, ...abandoned].sort((a, b) => a.createdAt - b.createdAt)[0]
  if (next === undefined) return null
  const status = { kind: 'claimed' as const, at: now }
  await ctx.db.patch(next._id, { status })
  return { ...next, status }
}

/** The request the extension answers or fails: one it claimed and has not finished. */
async function claimedRequest(ctx: MutationCtx, requestId: Id<'requests'>): Promise<Doc<'requests'>> {
  const request = await ctx.db.get(requestId)
  if (request === null) throw refusal('This request does not exist.')
  if (request.status.kind === 'queued') throw refusal('This request is not claimed: claim it before answering it.')
  if (request.status.kind !== 'claimed') throw refusal(`This request was ${request.status.kind} already.`)
  return request
}

/** What the extension read, checked against the kind's schema (shared `checkRequestAnswer`) before it got here. */
export async function answerRequest(
  ctx: MutationCtx,
  requestId: Id<'requests'>,
  answer: RequestAnswer,
  now: number
): Promise<Doc<'requests'>> {
  const request = await claimedRequest(ctx, requestId)
  const status = { kind: 'answered' as const, at: now, answer }
  await ctx.db.patch(request._id, { status })
  return { ...request, status }
}

/** Why the extension could not do what it claimed; the next sweep asks again. */
export async function failRequest(ctx: MutationCtx, requestId: Id<'requests'>, error: string, now: number): Promise<void> {
  const request = await claimedRequest(ctx, requestId)
  await ctx.db.patch(request._id, { status: { kind: 'failed', at: now, error } })
}
