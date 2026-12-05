import { DAY_MS, type RequestAnswer, type RequestAsk, type RequestStatus } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { providersMode } from '../lib/env'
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
export const CLAIM_MS = 10 * 60_000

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

/**
 * Whether the account reads through the extension (ADR 0009, decision 4;
 * ADR 0013): a Reddit, X or LinkedIn account in real mode, since the backend
 * cannot read those sites. In mock mode the mock reader stands in for it,
 * as for every platform.
 */
export function readsThroughExtension(account: Doc<'accounts'>): boolean {
  return account.platform !== 'forum' && providersMode() === 'real'
}

/**
 * Whether the extension posts the account's replies on Submit (ADR 0009,
 * decision 5): on Reddit only. On X and LinkedIn it only searches, and the
 * operator posts by hand (ADR 0013).
 */
export function postsThroughExtension(account: Doc<'accounts'>): boolean {
  return account.platform === 'reddit' && providersMode() === 'real'
}

/** Whether two asks are the same work: one subreddit's sweep, a search of one site (one at a time, Google's too), or the comments read in one thread. */
function sameAsk(a: Doc<'requests'>['ask'], b: RequestAsk): boolean {
  if (a.kind === 'read_subreddit' && b.kind === 'read_subreddit') return sameCommunity(a.subreddit, b.subreddit)
  // A backlink pass and a prospect pass each search Google once at a time (ADR 0020, decision 3).
  if (a.kind === 'search_google' && b.kind === 'search_google') return a.for === b.for
  if (a.kind === 'search_reddit' || a.kind === 'search_x' || a.kind === 'search_linkedin' || a.kind === 'read_ai_overview')
    return a.kind === b.kind
  if (a.kind === 'read_comments' && b.kind === 'read_comments') return a.threadId === b.threadId
  return false
}

/** Asks the extension to do something for the account; while the same ask is open, that request is the one returned. */
export async function askExtension(ctx: MutationCtx, accountId: Id<'accounts'>, ask: RequestAsk, now: number): Promise<Id<'requests'>> {
  const open = await openRequestsOf(ctx, accountId)
  const waiting = open.find((request) => sameAsk(request.ask, ask))
  if (waiting) return waiting._id
  return ctx.db.insert('requests', { accountId, ask, status: { kind: 'queued' }, createdAt: now })
}

/**
 * Asks the extension to do something for the workspace (a backlink pass's
 * search of Google, ADR 0014), working for no account; while the same ask is
 * open, that request is the one returned.
 */
export async function askExtensionForWorkspace(ctx: MutationCtx, ask: RequestAsk, now: number): Promise<Id<'requests'>> {
  const open = (await Promise.all(OPEN_STATUSES.map((status) => withStatus(ctx, status)))).flat()
  const waiting = open.find((request) => request.accountId === undefined && sameAsk(request.ask, ask))
  if (waiting) return waiting._id
  return ctx.db.insert('requests', { ask, status: { kind: 'queued' }, createdAt: now })
}

/** The account an account's request works for; a workspace's request has none, and asking it for one is a bug in the caller. */
export function requestAccountId(request: Doc<'requests'>): Id<'accounts'> {
  if (request.accountId === undefined) throw new Error(`request ${request._id} (${request.ask.kind}) works for no account`)
  return request.accountId
}

/** How long a post may wait for the extension after Submit: past it, the operator presses Submit again rather than it going out late. */
const POST_WAITS_MS = 30 * 60_000

/** Why a post that waited past POST_WAITS_MS does not go out, as the studio shows it. */
export const POST_TOO_LATE =
  'It was not posted within 30 minutes of Submit, since Chrome or the extension was not running: press Post to Reddit again.'

/** Whether a post still waiting for the extension waited past POST_WAITS_MS: claimed or not, it no longer goes out. */
export function postTooLate(request: Pick<Doc<'requests'>, 'status' | 'createdAt'>, now: number): boolean {
  const open = request.status.kind === 'queued' || request.status.kind === 'claimed'
  return open && now - request.createdAt > POST_WAITS_MS
}

/**
 * Why a waiting post must not go out any more: its draft no longer waits
 * (skipped, gone stale, posted by hand), or it waited too long for the
 * extension; null when it may.
 */
async function postNoLonger(ctx: Reader, request: Doc<'requests'>, now: number): Promise<string | null> {
  if (request.ask.kind !== 'post_reply') return null
  if (postTooLate(request, now)) return POST_TOO_LATE
  const replyId = ctx.db.normalizeId('replies', request.ask.replyId)
  const reply = replyId && (await ctx.db.get(replyId))
  return reply?.status === 'draft' ? null : 'The draft no longer waits, so nothing was posted.'
}

/**
 * The next request, now claimed: a post before any read, since the operator
 * pressed Submit and waits for it, then the oldest; a claim never answered is
 * taken back. A request that must not be handed out any more fails with why
 * instead. Null when nothing waits.
 */
export async function claimNext(ctx: MutationCtx, now: number): Promise<Doc<'requests'> | null> {
  const queued = await withStatus(ctx, 'queued')
  const abandoned = (await withStatus(ctx, 'claimed')).filter(
    (request) => request.status.kind === 'claimed' && now - request.status.at > CLAIM_MS
  )
  const first = (request: Doc<'requests'>) => (request.ask.kind === 'post_reply' ? 0 : 1)
  for (const request of [...queued, ...abandoned].sort((a, b) => first(a) - first(b) || a.createdAt - b.createdAt)) {
    const why = await postNoLonger(ctx, request, now)
    if (why !== null) {
      await ctx.db.patch(request._id, { status: { kind: 'failed', at: now, error: why } })
      continue
    }
    const status = { kind: 'claimed' as const, at: now }
    await ctx.db.patch(request._id, { status })
    return { ...request, status }
  }
  return null
}

/** How long a finished request, or an ask of the session, is kept before the daily upkeep forgets it (internal/upkeep.ts). */
export const REQUESTS_KEPT_MS = 14 * DAY_MS

/** How many requests one page of the upkeep reads. */
const FORGET_PAGE = 200

/** The statuses of a request the extension is done with. */
const FINISHED_STATUSES = ['answered', 'failed'] as const satisfies readonly RequestStatus[]

/** Where forgetting old requests goes on from: the status it reads and the page of it, and the age it forgets from. */
export interface ForgetCursor {
  before: number
  status: (typeof FINISHED_STATUSES)[number]
  page: string | null
}

/** Where forgetting starts: the requests finished before REQUESTS_KEPT_MS ago, the answered ones first. */
export function forgetFrom(now: number): ForgetCursor {
  return { before: now - REQUESTS_KEPT_MS, status: 'answered', page: null }
}

/**
 * Forgets one page of the requests finished before `cursor.before`: nothing
 * reads them any more, except a post whose reply still waits as a draft,
 * since the inbox shows why its Submit failed (core/posting.ts), however long
 * the operator keeps it open. Returns where to go on from, null once done.
 */
export async function forgetRequests(ctx: MutationCtx, cursor: ForgetCursor): Promise<ForgetCursor | null> {
  const { page, isDone, continueCursor } = await ctx.db
    .query('requests')
    .withIndex('by_status', (q) => q.eq('status.kind', cursor.status).lt('createdAt', cursor.before))
    .paginate({ numItems: FORGET_PAGE, cursor: cursor.page })
  for (const request of page) {
    if (await showsForDraft(ctx, request)) continue
    await ctx.db.delete(request._id)
  }
  if (!isDone) return { ...cursor, page: continueCursor }
  const next = FINISHED_STATUSES[FINISHED_STATUSES.indexOf(cursor.status) + 1]
  return next === undefined ? null : { before: cursor.before, status: next, page: null }
}

/** Whether a request is a post whose reply still waits as a draft. */
async function showsForDraft(ctx: Reader, request: Doc<'requests'>): Promise<boolean> {
  if (request.ask.kind !== 'post_reply') return false
  const replyId = ctx.db.normalizeId('replies', request.ask.replyId)
  const reply = replyId && (await ctx.db.get(replyId))
  return reply?.status === 'draft'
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
