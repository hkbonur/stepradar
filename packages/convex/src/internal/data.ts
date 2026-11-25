import { v } from 'convex/values'
import type { Doc } from '../_generated/dataModel'
import { internalMutation, internalQuery } from '../_generated/server'
import { internal } from '../_generated/api'
import { deleteAccountPage as deleteAccountPageRule } from '../core/accounts'
import { workspaceOf } from '../core/workspace'
import { forumValidator } from '../lib/validators'

/**
 * Internal reads that more than one agent module uses, and the pages of an
 * account's deletion the scheduler runs. A read or write only one module
 * needs lives in that module. Domain rules stay in core/.
 */

export const getAccount = internalQuery({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<{ account: Doc<'accounts'>; workspace: Doc<'workspaces'> }> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    const workspace = await workspaceOf(ctx, account)
    return { account, workspace }
  },
})

/** The forum a sweep found the account's forum to be, now that a reader reads its software (providers/platforms `readsForumAgain`). */
export const setForum = internalMutation({
  args: { accountId: v.id('accounts'), forum: forumValidator },
  handler: async (ctx, args): Promise<void> => {
    await ctx.db.patch(args.accountId, { forum: args.forum })
  },
})

/** The pages of an account's deletion after the first (private/accounts.ts `remove`), each in its own mutation. */
export const deleteAccountPage = internalMutation({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<void> => {
    // The first page of a second click may have finished the deletion already.
    if ((await ctx.db.get(args.accountId)) === null) return
    const page = await deleteAccountPageRule(ctx, args.accountId)
    if (page.more) await ctx.scheduler.runAfter(0, internal.internal.data.deleteAccountPage, { accountId: args.accountId })
  },
})
