import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { mutation, query } from '../_generated/server'
import { NO_SESSION_REFUSAL, sessionStatus } from '../core/model'
import { clearSegmentChat, segmentTurnsOf, sendSegmentMessage } from '../core/segmentChat'
import { requireWorkspace } from '../core/workspace'
import { providersMode } from '../lib/env'
import { refusal } from '../lib/errors'

/**
 * The segment chat on the Prospects page (core/segmentChat.ts; ADR 0022):
 * the operator's message is answered by the session in the background, and
 * the turns show over the segments. Refused while no session listens, since
 * nothing else answers.
 */
export const send = mutation({
  args: { message: v.string() },
  handler: async (ctx, args): Promise<void> => {
    const now = Date.now()
    const workspace = await requireWorkspace(ctx)
    if (providersMode() === 'real' && !(await sessionStatus(ctx, now)).listening) throw refusal(NO_SESSION_REFUSAL)
    const turnId = await sendSegmentMessage(ctx, workspace._id, args.message, now)
    await ctx.scheduler.runAfter(0, internal.internal.segmentChat.answer, { turnId })
  },
})

/** The chat's turns, oldest first. */
export const turns = query({
  args: {},
  handler: async (ctx): Promise<Doc<'segmentChatTurns'>[]> => segmentTurnsOf(ctx, (await requireWorkspace(ctx))._id),
})

/** Starts the chat over; the proposed segments it left stay. */
export const startOver = mutation({
  args: {},
  handler: async (ctx): Promise<void> => clearSegmentChat(ctx, (await requireWorkspace(ctx))._id),
})
