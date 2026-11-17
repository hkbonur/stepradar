import { accountInWords, staleAt } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { repliesWithStatus } from './replies'

/**
 * Next steps: what the operator does next, derived on read by rules, at most
 * three, each with where to do it. Today shows them; the morning digest
 * leads with the first after the counts it gives itself.
 */

type Reader = { db: QueryCtx['db'] }

/** How many steps Today shows. */
export const NEXT_STEPS_SHOWN = 3

/** A draft this close to going stale is worth a step. */
const DRAFT_STALE_SOON_MS = 6 * 3_600_000

export type NextStep =
  | { kind: 'comments'; accountId: Id<'accounts'>; text: string; url: string; waiting: number }
  | { kind: 'draft'; accountId: Id<'accounts'>; text: string; url: string; staleInHours: number }

/** What the rules read, gathered once (`nextStepsInput`). */
export interface NextStepsInput {
  comments: { account: Doc<'accounts'>; waiting: number }[]
  drafts: { account: Doc<'accounts'>; reply: Doc<'replies'>; staleAt: number }[]
}

/**
 * The steps, in the order the plan ranks them, the most pressing of each
 * kind first:
 *
 * 1. comments waiting on the operator;
 * 2. a draft about to go stale.
 *
 * Today shows the first NEXT_STEPS_SHOWN.
 */
export function nextSteps(input: NextStepsInput, now: number): NextStep[] {
  const steps: NextStep[] = []
  for (const { account, waiting } of [...input.comments].sort((a, b) => b.waiting - a.waiting)) {
    if (waiting === 0) continue
    steps.push({
      kind: 'comments',
      accountId: account._id,
      text: `Answer ${counted(waiting, 'comment', 'comments')} for ${accountInWords(account)}: the drafts wait under each.`,
      url: '/',
      waiting,
    })
  }
  const [soonest] = input.drafts.filter((draft) => draft.staleAt - now <= DRAFT_STALE_SOON_MS).sort((a, b) => a.staleAt - b.staleAt)
  if (soonest) {
    const hours = Math.max(0, Math.floor((soonest.staleAt - now) / 3_600_000))
    steps.push({
      kind: 'draft',
      accountId: soonest.account._id,
      text: `A draft for ${accountInWords(soonest.account)} goes stale ${hours === 0 ? 'within the hour' : `in ${counted(hours, 'hour', 'hours')}`}: post it or let it go.`,
      url: `/accounts/${soonest.account._id}/replies`,
      staleInHours: hours,
    })
  }
  return steps
}

/** What the next steps read of the accounts, from their indexes. */
export async function nextStepsInput(ctx: Reader, accounts: readonly Doc<'accounts'>[]): Promise<NextStepsInput> {
  const input: NextStepsInput = { comments: [], drafts: [] }
  for (const account of accounts) {
    const comments = await ctx.db
      .query('comments')
      .withIndex('by_account_status', (q) => q.eq('accountId', account._id).eq('status', 'new'))
      .collect()
    input.comments.push({ account, waiting: comments.length })
    for (const reply of await repliesWithStatus(ctx, account._id, 'draft'))
      input.drafts.push({ account, reply, staleAt: staleAt(reply, account.platform) })
  }
  return input
}

function counted(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}
