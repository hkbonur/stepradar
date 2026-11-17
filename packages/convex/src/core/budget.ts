import { REPLIES_PER_DAY_MAX, REPLIES_PER_DAY_MIN } from '@stepradar/shared'
import type { Doc } from '../_generated/dataModel'
import { refusal } from '../lib/errors'

/** An account's daily reply budget (CONTEXT.md, "Reply budget"), on the account itself. */

type BudgetOwner = Pick<Doc<'accounts'>, 'repliesPerDay'>

/** The account's daily reply budget. */
export function replyBudget(account: BudgetOwner): number {
  return account.repliesPerDay
}

/** Whether the account listens at all: a reply budget above zero. */
export function listens(account: BudgetOwner): boolean {
  return replyBudget(account) > 0
}

/** What accounts.create and update accept: a whole reply budget in range. */
export function assertRepliesPerDay(repliesPerDay: number): void {
  if (!Number.isInteger(repliesPerDay) || repliesPerDay < REPLIES_PER_DAY_MIN || repliesPerDay > REPLIES_PER_DAY_MAX) {
    throw refusal(`Replies per day is ${REPLIES_PER_DAY_MIN} to ${REPLIES_PER_DAY_MAX}.`)
  }
}
