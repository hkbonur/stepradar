import { v } from 'convex/values'
import type { Id } from '../_generated/dataModel'
import { mutation, query } from '../_generated/server'
import { addMemory, memoryView } from '../core/memory'
import { refusal } from '../lib/errors'
import { memoryKindValidator } from '../lib/validators'

/** What the account's page of rules and facts reads: every entry, newest first. */
export const list = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) return null
    return memoryView(ctx, account._id)
  },
})

/** The operator adds a rule or a fact on the account's page. */
export const add = mutation({
  args: { accountId: v.id('accounts'), kind: memoryKindValidator, text: v.string() },
  handler: async (ctx, args): Promise<Id<'memories'>> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    return addMemory(ctx, account, { kind: args.kind, text: args.text, now: Date.now() })
  },
})

/** The operator removes a rule or a fact: it is deleted, and the writer no longer reads it. */
export const remove = mutation({
  args: { memoryId: v.id('memories') },
  handler: async (ctx, args): Promise<void> => {
    if (!(await ctx.db.get(args.memoryId))) throw refusal('This entry is already removed.')
    await ctx.db.delete(args.memoryId)
  },
})
