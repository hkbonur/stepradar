import type { LanguageModel } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'

/**
 * The operator's Claude session as the language model (ADR 0009, decision
 * 2): an agent's ask is stored as a model request, the session claims it
 * through Stepradar's plugin and answers, and the action that asked waits on
 * the row (providers/llm/session.ts). A claim the session never answered is
 * taken back after CLAIM_MS.
 */

type Reader = { db: QueryCtx['db'] }

const CLAIM_MS = 5 * 60_000

/** What answers the agents in real mode: absent is the Anthropic key, as before ADR 0009. */
export async function languageModelOf(ctx: Reader): Promise<LanguageModel> {
  return (await ctx.db.query('workspaces').first())?.languageModel ?? 'anthropic'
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
  const next = [...(await of('queued')), ...abandoned].sort((a, b) => a.createdAt - b.createdAt)[0]
  if (next === undefined) return null
  await ctx.db.patch(next._id, { status: { kind: 'claimed', at: now } })
  return next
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
