import { v } from 'convex/values'
import { query } from '../_generated/server'
import { pointersOf } from '../core/pointers'
import { requireWorkspace } from '../core/workspace'

/**
 * The pointers the inbox shows (core/pointers.ts), at the studio's clock by
 * the day: what counts as long ago moves with the days, never by the minute.
 */
export const list = query({
  args: { now: v.number() },
  handler: async (ctx, args) => pointersOf(ctx, (await requireWorkspace(ctx))._id, args.now),
})
