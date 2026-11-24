import { v } from 'convex/values'
import { action, mutation } from '../_generated/server'
import { decideSwitcher } from '../core/switchers'
import { draftSwitcherMessage } from '../internal/switchers'
import { asksDeadline } from '../core/model'

/** The operator wrote to someone stuck with a competitor, by hand (ADR 0004). */
export const contacted = mutation({
  args: { switcherId: v.id('switchers') },
  handler: async (ctx, args) => decideSwitcher(ctx, args.switcherId, 'contacted', Date.now()),
})

/** The operator lets someone stuck with a competitor go. */
export const letGo = mutation({
  args: { switcherId: v.id('switchers') },
  handler: async (ctx, args) => decideSwitcher(ctx, args.switcherId, 'let_go', Date.now()),
})

/**
 * The operator asks the writer for a message to someone stuck with a
 * competitor; they send it by hand (ADR 0004). One found in a competitor
 * community takes the account whose tone it is in (`voiceId`).
 */
export const draftMessage = action({
  args: { switcherId: v.id('switchers'), voiceId: v.optional(v.id('accounts')) },
  handler: async (ctx, args): Promise<string> => draftSwitcherMessage(ctx, args, asksDeadline(Date.now())),
})
