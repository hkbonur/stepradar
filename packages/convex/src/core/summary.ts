import type { MutationCtx, QueryCtx } from '../_generated/server'
import { dayKey, instantAt } from './dates'
import { inboxView } from './inbox'

/**
 * The daily summary (slice 70): once a day on the operator's clock, the
 * listening session tells them what waits in the inbox and what goes stale
 * before the day ends, so a draft is seen before it goes stale. The studio
 * still sends no notifications; this is said in Claude Code, where the
 * operator already is. Reading it is a query, so the inbox's large read stays
 * off the write path; marking it said is a one-row mutation the plugin makes
 * as it hands the summary to the session.
 */
export async function dailySummaryDue(ctx: { db: QueryCtx['db'] }, now: number) {
  const workspace = await ctx.db.query('workspaces').first()
  if (workspace === null) return null
  const session = await ctx.db.query('session').first()
  const today = dayKey(now, workspace.timezone)
  if (session?.summarySaidAt !== undefined && dayKey(session.summarySaidAt, workspace.timezone) === today) return null
  const inbox = await inboxView(ctx, now)
  // Midnight that ends today on the operator's clock: hour 24 of today rolls over to the next day.
  return { blockers: inbox.blockers, items: inbox.items, now, endOfDay: instantAt(today, 24, workspace.timezone) }
}

/** Notes that the daily summary was handed to the session; a second one the same day is then not due. */
export async function markDailySummarySaid(ctx: MutationCtx, now: number): Promise<void> {
  const session = await ctx.db.query('session').first()
  if (session === null) await ctx.db.insert('session', { lastSeenAt: now, summarySaidAt: now })
  else await ctx.db.patch(session._id, { summarySaidAt: now })
}
