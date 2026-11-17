import { v } from 'convex/values'
import type { Doc } from '../_generated/dataModel'
import { internalMutation, internalQuery } from '../_generated/server'
import { internal } from '../_generated/api'
import { deleteAccountPage as deleteAccountPageRule } from '../core/accounts'
import { deleteHistoryPage as deleteHistoryPageRule } from '../core/history'
import { requireWorkspace, workspaceOf } from '../core/workspace'
import { readerConnectionFor } from '../core/connections'
import type { ReaderConnection } from '../providers/platforms'

/**
 * Internal reads that more than one agent module uses, and the pages of Clear
 * history the scheduler runs. A read or write only one module needs lives in
 * that module. Domain rules stay in core/.
 */

export const getAccount = internalQuery({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<{ account: Doc<'accounts'>; workspace: Doc<'workspaces'>; connection: ReaderConnection | null }> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    const workspace = await workspaceOf(ctx, account)
    // What the account's platform reader reads with; internal, so the grant never reaches the studio.
    return { account, workspace, connection: await readerConnectionFor(ctx, account._id) }
  },
})

/** The workspace, for what runs before any account exists (the community finder on the setup). */
export const getWorkspace = internalQuery({
  args: {},
  handler: async (ctx): Promise<Doc<'workspaces'>> => requireWorkspace(ctx),
})

/**
 * The pages of Clear history after the first (private/history.ts,
 * clearHistory): each deletes one page in its own mutation, so a history of
 * any size stays inside a mutation's write limit, and queues the next until
 * none is left.
 */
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

export const deleteHistoryPage = internalMutation({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<void> => {
    const page = await deleteHistoryPageRule(ctx, args.accountId)
    if (page.more) await ctx.scheduler.runAfter(0, internal.internal.data.deleteHistoryPage, { accountId: args.accountId })
  },
})
