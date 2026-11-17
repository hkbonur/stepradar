import { v } from 'convex/values'
import type { Id } from '../_generated/dataModel'
import { mutation, query } from '../_generated/server'
import { addMemory, memoryView, retireMemory } from '../core/memory'
import { memoryKindValidator } from '../lib/validators'

/** What the account's page of rules and facts reads: every entry, newest first. */
export const list = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) return null
    return memoryView(ctx, account)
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

/** Forget a rule or a fact. The entry stays on the page, retired. */
export const retire = mutation({
  args: { memoryId: v.id('memories') },
  handler: async (ctx, args): Promise<void> => {
    await retireMemory(ctx, args.memoryId, Date.now())
  },
})
