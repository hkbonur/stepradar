import type { Infer } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { checklistActionValidator } from '../lib/validators'

/**
 * Checklist items (CONTEXT.md, "Checklist item") that close once the step
 * they ask for is taken: a connection.
 * The bio and the voice are no items: a bio is a hint on the account's
 * profile, and the voice is learned on the voice page once the account has
 * posts enough.
 */

type Reader = { db: QueryCtx['db'] }

type ChecklistActionKind = Infer<typeof checklistActionValidator>['kind']

/** The account's open items that ask for one action. */
export async function openItemsWith(ctx: Reader, accountId: Id<'accounts'>, kind: ChecklistActionKind): Promise<Doc<'checklistItems'>[]> {
  const open = await ctx.db
    .query('checklistItems')
    .withIndex('by_account_status', (q) => q.eq('accountId', accountId).eq('status', 'open'))
    .collect()
  return open.filter((item) => item.action?.kind === kind)
}

/** The step an action asks for was taken: its open items are done. */
export async function closeItemsWith(ctx: MutationCtx, accountId: Id<'accounts'>, kind: ChecklistActionKind, now: number): Promise<void> {
  for (const item of await openItemsWith(ctx, accountId, kind)) await ctx.db.patch(item._id, { status: 'done', doneAt: now })
}
