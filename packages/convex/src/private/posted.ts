import { v } from 'convex/values'
import { postedItemOf, wentOutAt } from '@stepradar/shared'
import { query } from '../_generated/server'
import { postedSince } from '../core/posted'

/** How far back an account's page lists what it posted. */
const POSTED_SHOWN_MS = 14 * 86_400_000

/**
 * What the account's page lists of what went out: each reply posted in the
 * last POSTED_SHOWN_MS, newest first, with where, what it answers, its link
 * and how many comments came under it.
 */
export const forAccount = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) return null
    const replies = (await postedSince(ctx, account._id, Date.now() - POSTED_SHOWN_MS)).sort((a, b) => wentOutAt(b) - wentOutAt(a))
    const rows = []
    for (const reply of replies) {
      const item = postedItemOf(reply.posted)
      const comments =
        item === null
          ? []
          : await ctx.db
              .query('comments')
              .withIndex('by_account_parent', (q) => q.eq('accountId', account._id).eq('inReplyTo', item.externalId))
              .collect()
      rows.push({
        _id: reply._id,
        community: reply.thread.community,
        answers: reply.thread.title ?? reply.thread.text,
        url: item?.url ?? null,
        postedAt: wentOutAt(reply),
        comments: comments.length,
      })
    }
    return { days: POSTED_SHOWN_MS / 86_400_000, replies: rows }
  },
})
