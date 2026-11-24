import { v } from 'convex/values'
import { query } from '../_generated/server'
import { setupProgress } from '../core/setup'

/**
 * The setup as Stepradar sees it (core/setup.ts), at the studio's clock, so
 * a session gone quiet reads as gone; `accountId` names the account the
 * last steps are about when the sidebar's Add account runs them.
 */
export const progress = query({
  args: { now: v.number(), accountId: v.optional(v.id('accounts')) },
  handler: async (ctx, args) => setupProgress(ctx, args.now, args.accountId ?? null),
})
