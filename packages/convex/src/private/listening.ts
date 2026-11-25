import { v } from 'convex/values'
import { query } from '../_generated/server'
import { listeningSummary } from '../core/listenCounts'

/**
 * What the listener read and kept across the accounts that listen
 * (core/listenCounts.ts `listeningSummary`), for the empty inbox. Its own
 * query, so a counted thread does not run the inbox's again.
 */
export const summary = query({
  args: { now: v.number() },
  handler: async (ctx, args) => listeningSummary(ctx, await ctx.db.query('accounts').collect(), args.now),
})
