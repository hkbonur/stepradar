import { checkRequestAnswer, type RequestAsk } from '@stepradar/shared'
import { v } from 'convex/values'
import type { Id } from '../_generated/dataModel'
import { internalMutation, internalQuery } from '../_generated/server'
import { holdsToken, markClaimed, replaceTokenHash } from '../core/extension'
import { answerRequest, claimNext, currentAsk, failRequest } from '../core/requests'
import { refusal } from '../lib/errors'
import { enqueueJob } from '../jobs/queue'
import { heardPosted } from '../core/posting'

/** What the extension's routes (http.ts) do, once the call's token is known to be the studio's. */

export const storeTokenHash = internalMutation({
  args: { hash: v.string() },
  handler: async (ctx, args): Promise<void> => replaceTokenHash(ctx, args.hash, Date.now()),
})

export const holds = internalQuery({
  args: { hash: v.string() },
  handler: async (ctx, args): Promise<boolean> => holdsToken(ctx, args.hash),
})

export const claim = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ _id: Id<'requests'>; ask: RequestAsk } | null> => {
    const now = Date.now()
    await markClaimed(ctx, now)
    const request = await claimNext(ctx, now)
    return request && { _id: request._id, ask: request.ask }
  },
})

/** The answer as the extension sent it, checked against what its request asked; an answer that is not is returned with why, for a 400. */
export const answer = internalMutation({
  args: { requestId: v.string(), answer: v.any() },
  handler: async (ctx, args): Promise<{ kind: 'answered' } | { kind: 'invalid'; error: string }> => {
    const requestId = ctx.db.normalizeId('requests', args.requestId)
    const request = requestId && (await ctx.db.get(requestId))
    if (!request) throw refusal('This request does not exist.')
    const ask = currentAsk(request.ask)
    if (ask === null) throw refusal('Stepradar no longer reads a thread whole.')
    const checked = checkRequestAnswer(ask.kind, args.answer)
    if (checked.kind === 'invalid') return checked
    await answerRequest(ctx, request._id, checked.answer, Date.now())
    switch (checked.answer.kind) {
      case 'post_reply':
        await heardPosted(ctx, request, checked.answer, Date.now())
        break
      // What the extension read is heard by a job of its own, so it shows where every sweep and comment poll does.
      case 'read_subreddit':
        await enqueueJob(ctx, { kind: 'listen', accountId: request.accountId, requestId: request._id })
        break
      case 'read_comments':
        await enqueueJob(ctx, { kind: 'poll_comments', accountId: request.accountId, requestId: request._id })
        break
    }
    return { kind: 'answered' }
  },
})

export const fail = internalMutation({
  args: { requestId: v.string(), error: v.string() },
  handler: async (ctx, args): Promise<void> => {
    const requestId = ctx.db.normalizeId('requests', args.requestId)
    if (!requestId) throw refusal('This request does not exist.')
    await failRequest(ctx, requestId, args.error, Date.now())
  },
})
