import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { ProvidersMode } from '../lib/env'
import { refusal } from '../lib/errors'

/**
 * The operator's Claude session as the language model (ADR 0010, decision
 * 2): an agent's ask is stored as a model request, the session claims it
 * through Stepradar's plugin and answers, and the action that asked waits on
 * the row (providers/llm/session.ts). A claim the session never answered is
 * taken back after CLAIM_MS.
 */

const CLAIM_MS = 5 * 60_000

/**
 * How recently the session must have asked for an ask, or answered one, to
 * count as listening: model_wait asks every few seconds while it waits, so a
 * session gone this long is closed.
 */
export const SESSION_SEEN_MS = 2 * 60_000

/** How often the session's visit is written down: often enough for SESSION_SEEN_MS, rarely enough to leave the inbox's query alone. */
const SEEN_EVERY_MS = 30_000

/** Notes that the session asked for an ask or answered one (the `session` row), at most every SEEN_EVERY_MS. */
export async function markSessionSeen(ctx: MutationCtx, now: number): Promise<void> {
  const session = await ctx.db.query('session').first()
  if (session === null) {
    await ctx.db.insert('session', { lastSeenAt: now })
    return
  }
  if (now - session.lastSeenAt >= SEEN_EVERY_MS) await ctx.db.patch(session._id, { lastSeenAt: now })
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

/** The command that has a Claude Code session answer for Stepradar (the plugin's listen skill). */
export const LISTEN_COMMAND = '/stepradar:listen'

const NO_SESSION = 'No Claude session answered within'

/** The refusal of an ask no session answered in time (providers/llm/session.ts), with what to do. */
export function noSessionRefusal(minutes: number): string {
  return `${NO_SESSION} ${minutes} minutes: run ${LISTEN_COMMAND} in Claude Code with Stepradar's plugin.`
}

/** Whether a job failed for want of a session (`noSessionRefusal`): the inbox's session blocker says so, not one of the job's own. */
export function failedForNoSession(error: string): boolean {
  return error.startsWith(NO_SESSION)
}

/** How long an action waits on the session for one ask (providers/llm/session.ts); an ask older than that waits for nobody. */
export const MODEL_ASK_WAIT_MS = 8 * 60_000

/**
 * How many replies one writer run drafts: all it was given on the mock, one
 * on the session, since a reply takes up to four asks (a draft, its judge,
 * and once more with the problems named) and an action runs ten minutes at
 * most.
 */
export function repliesPerWrite(mode: ProvidersMode, heard: number): number {
  return mode === 'real' ? Math.min(1, heard) : heard
}

export async function askSession(
  ctx: MutationCtx,
  ask: { purpose: string; system: string; prompt: string; schema: string },
  now: number
): Promise<Id<'modelRequests'>> {
  return ctx.db.insert('modelRequests', { ...ask, status: { kind: 'queued' }, createdAt: now })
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
