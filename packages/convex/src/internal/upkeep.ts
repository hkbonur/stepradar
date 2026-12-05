import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { internalMutation } from '../_generated/server'
import { BACKLINK_RESULTS_KEPT_MS } from '@stepradar/shared'
import { forgetBacklinkResults } from '../core/backlinks'
import { COMPETITOR_QUESTIONS_KEPT_MS, forgetCompetitorQuestions } from '../core/competitors'
import { failStoppedJobs } from '../core/jobs'
import { forgetAsks } from '../core/model'
import { REQUESTS_KEPT_MS, forgetFrom, forgetRequests } from '../core/requests'

/** Upkeep the crons run across every account: what no single agent's work would ever clear up. */

/** Fails the jobs whose action was stopped at Convex's limit (core/jobs.ts `failStoppedJobs`). */
export const failStuckJobs = internalMutation({
  args: {},
  handler: async (ctx): Promise<number> => failStoppedJobs(ctx, Date.now()),
})

/**
 * Forgets the requests and the asks of the session older than
 * REQUESTS_KEPT_MS, the competitor communities' questions read before
 * COMPETITOR_QUESTIONS_KEPT_MS, and the results backlink passes read before
 * BACKLINK_RESULTS_KEPT_MS, each table page by page.
 */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetRequestsPage, { cursor: forgetFrom(now) })
    await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetAsksPage, { before: now - REQUESTS_KEPT_MS })
    await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetQuestionsPage, { before: now - COMPETITOR_QUESTIONS_KEPT_MS })
    await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetBacklinkResultsPage, { before: now - BACKLINK_RESULTS_KEPT_MS })
  },
})

export const forgetBacklinkResultsPage = internalMutation({
  args: { before: v.number() },
  handler: async (ctx, args) => {
    const { more } = await forgetBacklinkResults(ctx, args.before)
    if (more) await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetBacklinkResultsPage, { before: args.before })
  },
})

export const forgetQuestionsPage = internalMutation({
  args: { before: v.number() },
  handler: async (ctx, args) => {
    const { more } = await forgetCompetitorQuestions(ctx, args.before)
    if (more) await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetQuestionsPage, { before: args.before })
  },
})

export const forgetRequestsPage = internalMutation({
  args: {
    cursor: v.object({
      before: v.number(),
      status: v.union(v.literal('answered'), v.literal('failed')),
      page: v.union(v.string(), v.null()),
    }),
  },
  handler: async (ctx, args) => {
    const next = await forgetRequests(ctx, args.cursor)
    if (next !== null) await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetRequestsPage, { cursor: next })
  },
})

export const forgetAsksPage = internalMutation({
  args: { before: v.number() },
  handler: async (ctx, args) => {
    const { more } = await forgetAsks(ctx, args.before)
    if (more) await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetAsksPage, { before: args.before })
  },
})
