import { v } from 'convex/values'
import { COMMENT_WINDOW_MS } from '@stepradar/shared'
import { query } from '../_generated/server'
import { accountRefOf } from '../core/accounts'
import { itemsWithoutDraft, postedItems, postedSince } from '../core/posted'

/**
 * The Posted page (docs/plan.md, "Studio screens"): what the account posted
 * within the comment window, newest first, each with the comments under it
 * and where their answers stand. What the operator posted without a draft
 * is listed too. A comment notification opens the page at the item the
 * comment is under.
 */
export const forAccount = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) return null
    const since = Date.now() - COMMENT_WINDOW_MS
    const replies = await postedSince(ctx, account._id, since)
    const posted = [...postedItems(replies), ...(await itemsWithoutDraft(ctx, account._id, since, replies))].sort(
      (a, b) => b.postedAt - a.postedAt
    )
    const items = []
    for (const item of posted) {
      const parent = item.externalId
      const comments =
        parent === null
          ? []
          : await ctx.db
              .query('comments')
              .withIndex('by_account_parent', (q) => q.eq('accountId', account._id).eq('inReplyTo', parent))
              .collect()
      items.push({ item, comments: comments.sort((a, b) => a.postedAt - b.postedAt) })
    }
    return { account: accountRefOf(account), days: COMMENT_WINDOW_MS / 86_400_000, items }
  },
})
