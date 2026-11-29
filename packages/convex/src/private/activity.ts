import { v } from 'convex/values'
import { query } from '../_generated/server'
import { activityView } from '../core/activity'

/**
 * What Stepradar's agents do behind the scenes (core/activity.ts): now,
 * next, and what ran since `since`, the start of the operator's day. At the
 * studio's clock, read again every minute, so a claim taken back or a run
 * gone due shows without a row changing.
 */
export const view = query({
  args: { since: v.number(), now: v.number() },
  handler: async (ctx, args) => activityView(ctx, args),
})
