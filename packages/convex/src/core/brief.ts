import { askInFlight, type DraftBrief } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { refusal } from '../lib/errors'

/**
 * The brief on a reply draft (CONTEXT.md, "Brief", ADR 0012): Claude's read
 * of the thread, its comments and its rules, a call, alternatives and
 * guidance, kept on the reply. The writer asks for one as it writes a draft
 * (internal/replies.ts), and the operator asks again from the open item
 * (private/brief.ts); one ask at a time per draft. A brief changes nothing
 * on the reply but itself: the draft is the operator's to change.
 */

/** A reply the operator acts on; a missing one is a bug, since the studio only names replies it read. */
async function draftOf(ctx: MutationCtx, replyId: Id<'replies'>): Promise<Doc<'replies'>> {
  const reply = await ctx.db.get(replyId)
  if (reply === null) throw new Error(`reply ${replyId} not found`)
  if (reply.status !== 'draft') throw refusal('This draft no longer waits for you, so it takes no brief.')
  return reply
}

/** Marks a brief asked, unless one is asked already and may still be answered (shared `askInFlight`). */
export async function startBrief(ctx: MutationCtx, replyId: Id<'replies'>, now: number): Promise<void> {
  const reply = await draftOf(ctx, replyId)
  if (reply.briefAsk?.kind === 'asking' && askInFlight(reply.briefAsk.at, now))
    throw refusal('Claude is already briefing this draft: it shows here once answered.')
  await ctx.db.patch(replyId, { briefAsk: { kind: 'asking', at: now } })
}

/** Keeps a brief in place of the last one; a draft that left the inbox meanwhile keeps nothing. */
export async function keepBrief(ctx: MutationCtx, replyId: Id<'replies'>, brief: DraftBrief): Promise<void> {
  const reply = await ctx.db.get(replyId)
  if (reply === null || reply.status !== 'draft') return
  await ctx.db.patch(replyId, { brief, briefAsk: undefined })
}

/** Says why a brief could not be made; the last brief, if any, stays. */
export async function failBrief(ctx: MutationCtx, replyId: Id<'replies'>, error: string, now: number): Promise<void> {
  const reply = await ctx.db.get(replyId)
  if (reply === null || reply.status !== 'draft') return
  await ctx.db.patch(replyId, { briefAsk: { kind: 'failed', at: now, error } })
}
