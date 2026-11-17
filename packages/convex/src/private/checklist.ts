import { v } from 'convex/values'
import { mutation, query } from '../_generated/server'
import { accountRefOf } from '../core/accounts'
import { byChecklistRank, ticksOffByHand } from '@stepradar/shared'
import { refusal } from '../lib/errors'

export const list = query({
  args: {},
  handler: async (ctx) => {
    const open = await ctx.db
      .query('checklistItems')
      .withIndex('by_status', (q) => q.eq('status', 'open'))
      .collect()
    const done = await ctx.db
      .query('checklistItems')
      .withIndex('by_status', (q) => q.eq('status', 'done'))
      .order('desc')
      .take(10)
    const out = []
    for (const item of [...open, ...done]) {
      const account = await ctx.db.get(item.accountId)
      if (!account) throw new Error(`account ${item.accountId} of checklist item ${item._id} not found`)
      out.push({ ...item, account: accountRefOf(account) })
    }
    // Open first, what holds back most at the top (shared `byChecklistRank`); then the newest done.
    return out.sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1
      return a.status === 'open' ? byChecklistRank(a, b) : b.createdAt - a.createdAt
    })
  },
})

export const complete = mutation({
  args: { itemId: v.id('checklistItems') },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.itemId)
    if (!item) throw new Error('checklist item not found')
    if (item.status === 'done') return
    if (!ticksOffByHand(item)) throw refusal('Connect the account to tick this off; it closes once the account is connected.')
    await ctx.db.patch(item._id, { status: 'done', doneAt: Date.now() })
  },
})
