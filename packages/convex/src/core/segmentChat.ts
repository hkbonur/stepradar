import { SEGMENT_CHAT_LIMITS, askInFlight, type ProposedSegment } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import { segmentsOf } from './prospects'
import { kindOf, proposalsOf } from './segmentResearch'

/**
 * The segment chat (CONTEXT.md, "Segment chat"; ADR 0022, decisions 1 to 3):
 * the operator talks with Claude about which kinds of organization to write
 * to, and the session answers each message (internal/segmentChat.ts). A turn
 * holds the message and the answer. One turn waits at a time. A segment an
 * answer proposes is stored as a proposed segment at once, so it is there
 * after the page is closed; nothing is searched for it until the operator
 * keeps it.
 */

type Reader = { db: QueryCtx['db'] }

/** The workspace's turns, oldest first. */
export function segmentTurnsOf(ctx: Reader, workspaceId: Id<'workspaces'>): Promise<Doc<'segmentChatTurns'>[]> {
  return ctx.db
    .query('segmentChatTurns')
    .withIndex('by_workspace', (q) => q.eq('workspaceId', workspaceId))
    .collect()
}

/**
 * The operator's message about segments, kept as a turn that waits for
 * Claude, unless it is empty or too long, or the last turn still waits for
 * an answer that may come.
 */
export async function sendSegmentMessage(
  ctx: MutationCtx,
  workspaceId: Id<'workspaces'>,
  written: string,
  now: number
): Promise<Id<'segmentChatTurns'>> {
  const message = written.trim()
  if (message === '') throw refusal('Write what you want to ask or propose first.')
  if (message.length > SEGMENT_CHAT_LIMITS.message)
    throw refusal(`A message is at most ${SEGMENT_CHAT_LIMITS.message} characters; this one is ${message.length}.`)
  const last = (await segmentTurnsOf(ctx, workspaceId)).at(-1)
  if (last?.answer.kind === 'waiting' && askInFlight(last.askedAt, now))
    throw refusal('Claude is still answering your last message: send this one once it has.')
  return ctx.db.insert('segmentChatTurns', { workspaceId, message, askedAt: now, answer: { kind: 'waiting' } })
}

/** A segment an answer proposed, with the proposed segment it replaces when the operator asked to change that one. */
export type ChatProposal = { segment: ProposedSegment; revises: Id<'segmentProposals'> | null }

/**
 * Keeps Claude's answer to a turn (ADR 0022, decision 2): the proposed
 * segments the operator asked to drop are dropped, and each segment the
 * answer proposed is stored as a proposed segment of this turn, in place of
 * the one it revises or of one that names the same kind, and left out when a
 * kept segment names that kind already. The turn keeps which were stored and
 * which were dropped.
 */
export async function keepSegmentAnswer(
  ctx: MutationCtx,
  turn: Doc<'segmentChatTurns'>,
  said: { message: string; questions: string[]; proposals: readonly ChatProposal[]; drop: readonly Id<'segmentProposals'>[] },
  now: number
): Promise<void> {
  const dropped: string[] = []
  for (const proposal of await proposalsOf(ctx, turn.workspaceId)) {
    if (!said.drop.includes(proposal._id)) continue
    await ctx.db.delete(proposal._id)
    dropped.push(proposal.who)
  }
  const kept = new Set((await segmentsOf(ctx, turn.workspaceId)).map((segment) => kindOf(segment.who)))
  const proposed: { who: string; proposalId: Id<'segmentProposals'> }[] = []
  for (const { segment, revises } of said.proposals) {
    if (kept.has(kindOf(segment.who))) continue
    const waiting = await proposalsOf(ctx, turn.workspaceId)
    const replaced =
      waiting.find((proposal) => proposal._id === revises) ?? waiting.find((proposal) => kindOf(proposal.who) === kindOf(segment.who))
    const stored = { ...segment, proposedAt: now, turnId: turn._id }
    if (replaced !== undefined) await ctx.db.patch(replaced._id, stored)
    const proposalId = replaced?._id ?? (await ctx.db.insert('segmentProposals', { workspaceId: turn.workspaceId, ...stored }))
    if (!proposed.some((entry) => entry.proposalId === proposalId)) proposed.push({ who: segment.who, proposalId })
  }
  const { message, questions } = said
  await ctx.db.patch(turn._id, {
    answer: { kind: 'answered', at: now, message, questions, proposed, ...(dropped.length > 0 ? { dropped } : {}) },
  })
}

/** Keeps why a turn got no answer. */
export async function failSegmentTurn(ctx: MutationCtx, turnId: Id<'segmentChatTurns'>, error: string, now: number): Promise<void> {
  await ctx.db.patch(turnId, { answer: { kind: 'failed', at: now, error } })
}

/** Starts the chat over: every turn is gone. The proposed segments it left stay until the operator keeps or drops them. */
export async function clearSegmentChat(ctx: MutationCtx, workspaceId: Id<'workspaces'>): Promise<void> {
  for (const turn of await segmentTurnsOf(ctx, workspaceId)) await ctx.db.delete(turn._id)
}
