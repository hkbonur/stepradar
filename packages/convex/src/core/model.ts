import { JOB_KIND_LIST, LISTEN_COMMAND, type AskModel } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { ProvidersMode } from '../lib/env'
import { refusal } from '../lib/errors'
import { activeAccounts } from './accounts'
import { ACTION_LIMIT_MS, RUN_GAP_MS } from './jobs'
import { enqueueJob } from '../jobs/queue'

/**
 * The operator's Claude session as the language model (ADR 0010, decision
 * 2): an agent's ask is stored as a model request, the session claims it
 * through Stepradar's plugin and answers, and the action that asked waits on
 * the row (providers/llm/session.ts). A claim the session never answered is
 * taken back after CLAIM_MS.
 */

export const CLAIM_MS = 5 * 60_000

/**
 * How recently the session must have asked for an ask, or answered one, to
 * count as listening: model_wait asks every few seconds while it waits, so a
 * session gone this long is closed.
 */
const SESSION_SEEN_MS = 2 * 60_000

/** How often the session's visit is written down: often enough for SESSION_SEEN_MS, rarely enough to leave the inbox's query alone. */
const SEEN_EVERY_MS = 30_000

/**
 * Notes that the session asked for an ask or answered one (the `session`
 * row), at most every SEEN_EVERY_MS. A session back after SESSION_SEEN_MS
 * away finds what waited for it run again (`rerunWhatWaited`), so a thread
 * the extension read while it was away is read for customers now, not at the
 * next hourly look.
 */
export async function markSessionSeen(ctx: MutationCtx, now: number): Promise<void> {
  const session = await ctx.db.query('session').first()
  if (session === null) {
    await ctx.db.insert('session', { lastSeenAt: now })
    await rerunWhatWaited(ctx)
    return
  }
  if (now - session.lastSeenAt < SEEN_EVERY_MS) return
  await ctx.db.patch(session._id, { lastSeenAt: now })
  if (now - session.lastSeenAt > SESSION_SEEN_MS) await rerunWhatWaited(ctx)
}

/** How many of an account's newest jobs of one kind are read for the run that waited on the session. */
const WAITED_READ = 50

/**
 * Queues again, for every active account and kind, the newest run's jobs
 * that failed for want of a session (`waitedRun`). A job that heard the
 * extension hears the same read again, while it is kept (two weeks), so
 * nothing is read on Reddit twice; the newest read of a place carries the
 * posts the older ones did, since a post no agent read is never known.
 * Returns how many it queued.
 */
async function rerunWhatWaited(ctx: MutationCtx): Promise<number> {
  let queued = 0
  for (const account of await activeAccounts(ctx)) {
    for (const kind of JOB_KIND_LIST) {
      const newestFirst = await ctx.db
        .query('jobs')
        .withIndex('by_account_kind', (q) => q.eq('accountId', account._id).eq('kind', kind))
        .order('desc')
        .take(WAITED_READ)
      for (const job of waitedRun(newestFirst)) {
        if (job.requestId !== undefined && (await ctx.db.get(job.requestId)) === null) continue
        await enqueueJob(ctx, { kind: job.kind, accountId: job.accountId, requestId: job.requestId })
        queued += 1
      }
    }
  }
  return queued
}

/**
 * The jobs of the newest run that failed for want of a session, newest
 * first: those created within RUN_GAP_MS of the newest job. Nothing when the
 * newest job did not fail so, since something ran after the session left (or
 * it is already being run again).
 */
function waitedRun(newestFirst: readonly Doc<'jobs'>[]): Doc<'jobs'>[] {
  const [newest] = newestFirst
  if (newest === undefined || !waitedForSession(newest)) return []
  return newestFirst.filter((job) => newest.createdAt - job.createdAt <= RUN_GAP_MS && waitedForSession(job))
}

/** Whether a job failed for want of a session (`failedForNoSession`): the session's to say, not one of the job's own failures. */
export function waitedForSession(job: Pick<Doc<'jobs'>, 'status' | 'error'>): boolean {
  return job.status === 'failed' && failedForNoSession(job.error ?? '')
}

/**
 * Whether a session listens, and the asks that wait for one: queued, and
 * young enough that the action that asked still waits on them
 * (MODEL_ASK_WAIT_MS). A session seen lately listens; so does one working on
 * an ask it claimed within CLAIM_MS, however long it thinks.
 */
export async function sessionStatus(
  ctx: { db: QueryCtx['db'] },
  now: number
): Promise<{ listening: boolean; lastSeenAt: number | null; waiting: number }> {
  const session = await ctx.db.query('session').first()
  const of = (kind: 'queued' | 'claimed') =>
    ctx.db
      .query('modelRequests')
      .withIndex('by_status', (q) => q.eq('status.kind', kind).gte('createdAt', now - MODEL_ASK_WAIT_MS))
      .collect()
  const working = (await of('claimed')).some((request) => request.status.kind === 'claimed' && now - request.status.at <= CLAIM_MS)
  const seen = session !== null && now - session.lastSeenAt <= SESSION_SEEN_MS
  return { listening: seen || working, lastSeenAt: session?.lastSeenAt ?? null, waiting: (await of('queued')).length }
}

/** The refusal of an ask no session answered within its action's time (providers/llm/session.ts), with what to do. */
export const NO_SESSION_REFUSAL = `Claude Code did not answer in time: run ${LISTEN_COMMAND} with Stepradar's plugin installed.`

/** Whether a job failed for want of a session (NO_SESSION_REFUSAL): the inbox's session blocker says so, not one of the job's own. */
export function failedForNoSession(error: string): boolean {
  return error === NO_SESSION_REFUSAL
}

/** How long an action waits on the session for one ask (providers/llm/session.ts); an ask older than that waits for nobody. */
export const MODEL_ASK_WAIT_MS = 8 * 60_000

/**
 * How long an action's asks of the session may take in all, from its start:
 * a minute short of the action limit, since one reply takes several asks
 * (classify, write, judge, write again, judge again) and the action must
 * still fail its job itself rather than be stopped.
 */
const ACTION_ASKS_MS = ACTION_LIMIT_MS - 60_000

/** When the asks of an action that starts at `now` must be answered by: every ask it makes waits until then at most. */
export function asksDeadline(now: number): number {
  return now + ACTION_ASKS_MS
}

/**
 * How much of an action's asks' time a brief needs (core/brief.ts): the
 * writer briefs a draft it just wrote only while this much is left, and the
 * operator asks for it from the open item otherwise.
 */
const BRIEF_ASK_MS = 3 * 60_000

/** Whether the writer still has time to brief the draft it just wrote, before `asksBy`. */
export function timeToBrief(now: number, asksBy: number): boolean {
  return asksBy - now >= BRIEF_ASK_MS
}

/**
 * How many replies one writer run drafts: all it was given on the mock, one
 * on the session, since a reply takes up to five asks and they all share the
 * action's time (`asksDeadline`).
 */
export function repliesPerWrite(mode: ProvidersMode, heard: number): number {
  return mode === 'real' ? Math.min(1, heard) : heard
}

export async function askSession(
  ctx: MutationCtx,
  ask: { purpose: string; system: string; prompt: string; schema: string; model?: AskModel },
  now: number
): Promise<Id<'modelRequests'>> {
  return ctx.db.insert('modelRequests', { ...ask, status: { kind: 'queued' }, createdAt: now })
}

/** How many asks one page of the upkeep forgets. */
const FORGET_PAGE = 200

const MODEL_STATUSES = ['queued', 'claimed', 'answered', 'failed'] as const satisfies readonly Doc<'modelRequests'>['status']['kind'][]

/**
 * Forgets a page of the asks made before `before`, whatever their status:
 * nobody waits on an ask past MODEL_ASK_WAIT_MS, and nothing else reads one.
 * Says whether more are left.
 */
export async function forgetAsks(ctx: MutationCtx, before: number): Promise<{ more: boolean }> {
  let left = FORGET_PAGE
  for (const kind of MODEL_STATUSES) {
    const asks = await ctx.db
      .query('modelRequests')
      .withIndex('by_status', (q) => q.eq('status.kind', kind).lt('createdAt', before))
      .take(left)
    for (const ask of asks) await ctx.db.delete(ask._id)
    left -= asks.length
    if (left === 0) return { more: true }
  }
  return { more: false }
}

/** The oldest ask waiting, or claimed so long ago it is taken back, now claimed by the session; null when none waits. */
export async function claimModelRequest(ctx: MutationCtx, now: number): Promise<Doc<'modelRequests'> | null> {
  const of = (kind: 'queued' | 'claimed') =>
    ctx.db
      .query('modelRequests')
      .withIndex('by_status', (q) => q.eq('status.kind', kind))
      .collect()
  const abandoned = (await of('claimed')).filter((request) => request.status.kind === 'claimed' && now - request.status.at > CLAIM_MS)
  for (const request of [...(await of('queued')), ...abandoned].sort((a, b) => a.createdAt - b.createdAt)) {
    // The action that asked gave up on it (or died): an answer now would reach nobody.
    if (now - request.createdAt > MODEL_ASK_WAIT_MS) {
      await ctx.db.patch(request._id, { status: { kind: 'failed', at: now, error: 'nobody waits on it any more' } })
      continue
    }
    await ctx.db.patch(request._id, { status: { kind: 'claimed', at: now } })
    return request
  }
  return null
}

/** The session's answer, as text: the action that asked checks it against its schema. */
export async function answerModelRequest(ctx: MutationCtx, id: Id<'modelRequests'>, output: string, now: number): Promise<void> {
  const request = await ctx.db.get(id)
  if (request === null) throw refusal('This ask does not exist: it was answered or given up on.')
  if (request.status.kind !== 'claimed') throw refusal(`This ask is ${request.status.kind}: only one you claimed takes an answer.`)
  await ctx.db.patch(id, { status: { kind: 'answered', at: now, output } })
}

/** The action gave up waiting, or the session could not answer: nobody answers it later. */
export async function failModelRequest(ctx: MutationCtx, id: Id<'modelRequests'>, error: string, now: number): Promise<void> {
  const request = await ctx.db.get(id)
  if (request === null || request.status.kind === 'answered' || request.status.kind === 'failed') return
  await ctx.db.patch(id, { status: { kind: 'failed', at: now, error } })
}
