import { v } from 'convex/values'
import type { LanguageModel } from '@stepradar/shared'
import { mutation, query } from '../_generated/server'
import { answerModelRequest, claimModelRequest, failModelRequest, languageModelOf } from '../core/model'
import { requireWorkspace } from '../core/workspace'
import { languageModelValidator } from '../lib/validators'

/**
 * The operator's Claude session as the language model (ADR 0009, decision
 * 2): the plugin's tools claim an ask and answer it; the Providers page
 * chooses it, and says whether a session is answering.
 */

/** The oldest ask waiting, claimed for the session: what it is for, the prompt, and the JSON schema the answer must fit. */
export const claim = mutation({
  args: {},
  handler: async (ctx) => {
    const request = await claimModelRequest(ctx, Date.now())
    return request && { id: request._id, purpose: request.purpose, system: request.system, prompt: request.prompt, schema: request.schema }
  },
})

/** The session's answer, as JSON text; the agent that asked checks it against its schema. */
export const answer = mutation({
  args: { id: v.id('modelRequests'), output: v.string() },
  handler: async (ctx, args): Promise<void> => answerModelRequest(ctx, args.id, args.output, Date.now()),
})

/** The session cannot answer an ask (it declines it): the agent that asked fails that step with why. */
export const decline = mutation({
  args: { id: v.id('modelRequests'), why: v.string() },
  handler: async (ctx, args): Promise<void> => failModelRequest(ctx, args.id, `declined: ${args.why}`, Date.now()),
})

/** Chooses what answers the agents in real mode; neither falls back to the other. */
export const choose = mutation({
  args: { model: languageModelValidator },
  handler: async (ctx, args): Promise<void> => {
    const workspace = await requireWorkspace(ctx)
    await ctx.db.patch(workspace._id, { languageModel: args.model })
  },
})

/** What the Providers page says: the model chosen, how many asks wait for the session, and when it last answered one. */
export const status = query({
  args: {},
  handler: async (ctx): Promise<{ model: LanguageModel; waiting: number; lastAnsweredAt: number | null }> => {
    const waiting = await ctx.db
      .query('modelRequests')
      .withIndex('by_status', (q) => q.eq('status.kind', 'queued'))
      .collect()
    const answered = await ctx.db
      .query('modelRequests')
      .withIndex('by_status', (q) => q.eq('status.kind', 'answered'))
      .order('desc')
      .first()
    return {
      model: await languageModelOf(ctx),
      waiting: waiting.length,
      lastAnsweredAt: answered?.status.kind === 'answered' ? answered.status.at : null,
    }
  },
})
