import { v } from 'convex/values'
import { mutation } from '../_generated/server'
import { answerModelRequest, claimModelRequest, failModelRequest, markSessionSeen } from '../core/model'

/**
 * The operator's Claude session as the language model (ADR 0010, decision
 * 2): the plugin's tools claim an ask and answer it.
 */

/** The oldest ask waiting, claimed for the session: what it is for, the prompt, and the JSON schema the answer must fit. */
export const claim = mutation({
  args: {},
  handler: async (ctx) => {
    await markSessionSeen(ctx, Date.now())
    const request = await claimModelRequest(ctx, Date.now())
    return request && { id: request._id, purpose: request.purpose, system: request.system, prompt: request.prompt, schema: request.schema }
  },
})

/** The session's answer, as JSON text; the agent that asked checks it against its schema. */
export const answer = mutation({
  args: { id: v.id('modelRequests'), output: v.string() },
  handler: async (ctx, args): Promise<void> => {
    await markSessionSeen(ctx, Date.now())
    await answerModelRequest(ctx, args.id, args.output, Date.now())
  },
})

/** The session cannot answer an ask (it declines it): the agent that asked fails that step with why. */
export const decline = mutation({
  args: { id: v.id('modelRequests'), why: v.string() },
  handler: async (ctx, args): Promise<void> => {
    await markSessionSeen(ctx, Date.now())
    await failModelRequest(ctx, args.id, `declined: ${args.why}`, Date.now())
  },
})
