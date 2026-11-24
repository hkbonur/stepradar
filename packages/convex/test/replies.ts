import type { ReplyStatus } from '@stepradar/shared'
import type { Doc } from '../src/_generated/dataModel'
import { replyRowsOf, repliesDraftedToday, repliesWithStatus } from '../src/core/replies'
import type { setup } from './setup'

/**
 * An account's replies by where they stand, and the threads it dropped,
 * read straight from the tables: what the tests check the agents did, now
 * that no page lists replies by status (the inbox holds the drafts).
 */
export async function repliesOf(t: ReturnType<typeof setup>, account: Doc<'accounts'>) {
  return t.run(async (ctx) => {
    const now = Date.now()
    const of = async (status: ReplyStatus) => replyRowsOf(await repliesWithStatus(ctx, account._id, status), now)
    return {
      waiting: await of('draft'),
      beingWritten: await of('heard'),
      posted: await of('posted'),
      skipped: await of('skipped'),
      draftedToday: await repliesDraftedToday(ctx, account, now),
      dropped: await ctx.db
        .query('droppedThreads')
        .withIndex('by_account_dropped', (q) => q.eq('accountId', account._id))
        .order('desc')
        .collect(),
    }
  })
}
