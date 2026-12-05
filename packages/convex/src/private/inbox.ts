import { v } from 'convex/values'
import { mutation, query } from '../_generated/server'
import { inboxItem, inboxView } from '../core/inbox'
import { dailySummaryDue, markDailySummarySaid } from '../core/summary'

/**
 * The inbox (core/inbox.ts), at the studio's clock: the studio reads it
 * again every minute, so a blocker that waits on time (a session or the
 * extension gone quiet) opens and closes, and the drafts' freshness keeps
 * up, where the backend's own clock would only be read again when a row
 * changes.
 */
export const view = query({
  args: { now: v.number() },
  handler: async (ctx, args) => inboxView(ctx, args.now),
})

/** One item of the inbox, whole, for the open pane; null once it no longer waits. */
export const item = query({
  args: {
    item: v.union(
      v.object({ kind: v.literal('reply'), id: v.id('replies') }),
      v.object({ kind: v.literal('comment'), id: v.id('comments') }),
      v.object({ kind: v.literal('switcher'), id: v.id('switchers') }),
      v.object({ kind: v.literal('backlink'), id: v.id('backlinks') }),
      v.object({ kind: v.literal('prospect'), id: v.id('prospects') })
    ),
    now: v.number(),
  },
  handler: async (ctx, args) => inboxItem(ctx, args.item, args.now),
})

/**
 * The daily summary for the listening session (core/summary.ts): the inbox
 * once a day on the operator's clock, with when the day ends; null when it
 * was said today already, or before the setup made the workspace.
 */
export const dailySummary = query({
  args: { now: v.number() },
  handler: async (ctx, args) => dailySummaryDue(ctx, args.now),
})

/** Marks today's summary said, as the plugin hands it to the session. */
export const summarySaid = mutation({
  args: {},
  handler: async (ctx) => markDailySummarySaid(ctx, Date.now()),
})
