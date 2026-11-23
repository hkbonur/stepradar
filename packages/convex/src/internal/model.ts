import { v } from 'convex/values'
import type { Doc } from '../_generated/dataModel'
import { internalMutation, internalQuery } from '../_generated/server'
import { askSession, failModelRequest, languageModelOf } from '../core/model'
import type { LanguageModel } from '@stepradar/shared'

/** What the session model (providers/llm/session.ts) reads and writes while an action waits on the session. */

export const languageModel = internalQuery({
  args: {},
  handler: async (ctx): Promise<LanguageModel> => languageModelOf(ctx),
})

export const ask = internalMutation({
  args: { purpose: v.string(), system: v.string(), prompt: v.string(), schema: v.string() },
  handler: async (ctx, args) => askSession(ctx, args, Date.now()),
})

export const status = internalQuery({
  args: { id: v.id('modelRequests') },
  handler: async (ctx, args): Promise<Doc<'modelRequests'>['status'] | null> => (await ctx.db.get(args.id))?.status ?? null,
})

export const giveUp = internalMutation({
  args: { id: v.id('modelRequests'), error: v.string() },
  handler: async (ctx, args): Promise<void> => failModelRequest(ctx, args.id, args.error, Date.now()),
})
