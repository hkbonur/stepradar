import { checkRequestAnswer, googleSearchFor, type RequestAsk } from '@stepradar/shared'
import { v } from 'convex/values'
import type { Id } from '../_generated/dataModel'
import { internal } from '../_generated/api'
import { internalMutation, internalQuery } from '../_generated/server'
import { aiOverviewReadFailed, aiOverviewsRead } from './aiAnswers'
import { googleSearchFailed } from './backlinks'
import { prospectSearchFailed } from './prospects'
import { holdsToken, markClaimed, replaceTokenHash } from '../core/extension'
import { answerRequest, claimNext, failRequest, requestAccountId } from '../core/requests'
import { refusal } from '../lib/errors'
import { enqueueJob } from '../jobs/queue'
import { heardPosted } from '../core/posting'
import { forgetUnread } from '../core/rankedThreads'

/** What the extension's routes (http.ts) do, once the call's token is known to be the studio's. */

/** The pass that hears a search of Google, and the one told when the extension's search failed, by which pass it is for. */
const GOOGLE_PASS = { backlinks: internal.internal.backlinks.pass, prospects: internal.internal.prospects.pass } as const
const GOOGLE_SEARCH_FAILED = { backlinks: googleSearchFailed, prospects: prospectSearchFailed } as const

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
    const checked = checkRequestAnswer(request.ask.kind, args.answer)
    if (checked.kind === 'invalid') return checked
    await answerRequest(ctx, request._id, checked.answer, Date.now())
    switch (checked.answer.kind) {
      case 'post_reply':
        await heardPosted(ctx, request, checked.answer, Date.now())
        break
      // What the extension read is heard by a job of its own, so it shows where every sweep and comment poll does.
      case 'read_subreddit':
      case 'search_reddit':
      case 'read_threads':
      case 'search_x':
      case 'search_linkedin':
        await enqueueJob(ctx, { kind: 'listen', accountId: requestAccountId(request), requestId: request._id })
        break
      case 'read_comments':
        await enqueueJob(ctx, { kind: 'poll_comments', accountId: requestAccountId(request), requestId: request._id })
        break
      // A backlink pass is no job, since it works for no account: it is heard by an action of its own (ADR 0014, decision 7).
      // So is a prospect pass, which asks Google in its segment's language (ADR 0020, decision 3).
      case 'search_google':
        if (request.ask.kind === 'search_google')
          await ctx.scheduler.runAfter(0, GOOGLE_PASS[googleSearchFor(request.ask)], { requestId: request._id })
        break
      // An AI answer pass keeps what was read at once: code reads it, and nothing asks the session (ADR 0015, decision 5).
      case 'read_ai_overview':
        await aiOverviewsRead(ctx, request, checked.answer, Date.now())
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
    const now = Date.now()
    await failRequest(ctx, requestId, args.error, now)
    const request = await ctx.db.get(requestId)
    if (request?.ask.kind === 'search_google') await GOOGLE_SEARCH_FAILED[googleSearchFor(request.ask)](ctx, request, args.error, now)
    if (request?.ask.kind === 'read_ai_overview') await aiOverviewReadFailed(ctx, request, args.error, now)
    if (request?.ask.kind === 'read_threads') await forgetUnread(ctx, request._id)
  },
})
