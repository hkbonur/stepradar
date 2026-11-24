import { v } from 'convex/values'
import { query } from '../_generated/server'
import { setupProgress } from '../core/setup'

/**
 * The setup as Stepradar sees it (core/setup.ts), at the studio's clock, so
 * a session gone quiet reads as gone. `accountId` names the account the
 * last steps are about, as the studio's address carries it: an id that
 * names no account (mistyped, or deleted since) is about none.
 */
export const progress = query({
  args: { now: v.number(), accountId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (args.accountId === undefined) return setupProgress(ctx, args.now, { kind: 'oldest' })
    return setupProgress(ctx, args.now, { kind: 'named', id: ctx.db.normalizeId('accounts', args.accountId) })
  },
})
