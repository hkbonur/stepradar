import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

/** What went out: the account's replies posted since a time, as the match looks at them and the account's page lists them. */

type Reader = { db: QueryCtx['db'] }

/** The account's replies posted since a time. */
export async function postedSince(ctx: Reader, accountId: Id<'accounts'>, since: number): Promise<Doc<'replies'>[]> {
  return ctx.db
    .query('replies')
    .withIndex('by_account_posted', (q) => q.eq('accountId', accountId).gte('posted.at', since))
    .collect()
}
