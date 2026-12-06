import { v } from 'convex/values'
import type { Doc } from '../_generated/dataModel'
import { internalMutation, internalQuery } from '../_generated/server'
import { askSession, failModelRequest } from '../core/model'
import { askModelValidator } from '../lib/validators'

/** What the session model (providers/llm/session.ts) reads and writes while an action waits on the session. */

export const ask = internalMutation({
  args: { purpose: v.string(), system: v.string(), prompt: v.string(), schema: v.string(), model: v.optional(askModelValidator) },
  handler: async (ctx, args) => askSession(ctx, args, Date.now()),
})

export const status = internalQuery({
  args: { id: v.id('modelRequests') },
  handler: async (ctx, args): Promise<Doc<'modelRequests'>['status'] | null> => (await ctx.db.get(args.id))?.status ?? null,
})

/** The action stops waiting: an ask nobody answered fails; its status after, which may be an answer that just came. */
export const giveUp = internalMutation({
  args: { id: v.id('modelRequests'), error: v.string() },
  handler: async (ctx, args): Promise<Doc<'modelRequests'>['status'] | null> => {
    await failModelRequest(ctx, args.id, args.error, Date.now())
    return (await ctx.db.get(args.id))?.status ?? null
  },
})
