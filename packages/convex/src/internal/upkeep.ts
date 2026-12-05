import { v, type Infer } from 'convex/values'
import { internal } from '../_generated/api'
import { internalMutation, type MutationCtx } from '../_generated/server'
import { BACKLINK_RESULTS_KEPT_MS } from '@stepradar/shared'
import { forgetBacklinkResults } from '../core/backlinks'
import { forgetProspectResults } from '../core/prospects'
import { COMPETITOR_QUESTIONS_KEPT_MS, forgetCompetitorQuestions } from '../core/competitors'
import { failAbandonedJobs, forgetJobs, forgetJobsFrom } from '../core/jobs'
import { forgetAsks } from '../core/model'
import { REQUESTS_KEPT_MS, forgetFrom, forgetRequests } from '../core/requests'

/** Upkeep the crons run across every account: what no single agent's work would ever clear up. */

/** Fails the jobs whose action was stopped at Convex's limit, and those whose run never started (core/jobs.ts `failAbandonedJobs`). */
export const failStuckJobs = internalMutation({
  args: {},
  handler: async (ctx): Promise<number> => failAbandonedJobs(ctx, Date.now()),
})

/**
 * Forgets the requests and the asks of the session older than
 * REQUESTS_KEPT_MS, the finished jobs older than a month (but each
 * account's newest few of a kind), the competitor communities' questions read
 * before COMPETITOR_QUESTIONS_KEPT_MS, and the results backlink passes read
 * before BACKLINK_RESULTS_KEPT_MS, each table page by page.
 */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetRequestsPage, { cursor: forgetFrom(now) })
    await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetJobsPage, { cursor: forgetJobsFrom(now) })
    await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetPage, { rows: 'asks', before: now - REQUESTS_KEPT_MS })
    await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetPage, { rows: 'questions', before: now - COMPETITOR_QUESTIONS_KEPT_MS })
    await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetPage, {
      rows: 'backlinkResults',
      before: now - BACKLINK_RESULTS_KEPT_MS,
    })
    await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetPage, {
      rows: 'prospectResults',
      before: now - BACKLINK_RESULTS_KEPT_MS,
    })
  },
})

const forgottenRows = v.union(v.literal('asks'), v.literal('questions'), v.literal('backlinkResults'), v.literal('prospectResults'))

/** What each kind of row forgets a page of, before a time; whether more remain. */
const FORGET: Record<Infer<typeof forgottenRows>, (ctx: MutationCtx, before: number) => Promise<{ more: boolean }>> = {
  asks: forgetAsks,
  questions: forgetCompetitorQuestions,
  backlinkResults: forgetBacklinkResults,
  prospectResults: forgetProspectResults,
}

/** Forgets one page of the rows of a kind made before `before`, and the next page after it while more remain. */
export const forgetPage = internalMutation({
  args: { rows: forgottenRows, before: v.number() },
  handler: async (ctx, args) => {
    const { more } = await FORGET[args.rows](ctx, args.before)
    if (more) await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetPage, args)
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

export const forgetJobsPage = internalMutation({
  args: {
    cursor: v.object({
      before: v.number(),
      status: v.union(v.literal('done'), v.literal('failed')),
      page: v.union(v.string(), v.null()),
    }),
  },
  handler: async (ctx, args) => {
    const next = await forgetJobs(ctx, args.cursor)
    if (next !== null) await ctx.scheduler.runAfter(0, internal.internal.upkeep.forgetJobsPage, { cursor: next })
  },
})
