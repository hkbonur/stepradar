import type { HeardThread, StuckWith } from '@stepradar/shared'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { refusal } from '../lib/errors'

/**
 * Switchers (shared switchers.ts, ADR 0007): the people the listener found
 * stuck with one of the sponsor's competitors. Each thread is kept once per
 * account, whatever the listener made of it as a reply, and waits in the inbox
 * until the operator says they wrote to them or lets them go.
 */

/** Keeps each thread found stuck with a competitor once per account; how many were new. */
export async function storeSwitchers(
  ctx: MutationCtx,
  accountId: Id<'accounts'>,
  found: { post: HeardThread; stuckWith: StuckWith }[],
  at: { now: number; mock: boolean }
): Promise<number> {
  let stored = 0
  for (const { post, stuckWith } of found) {
    const known = await ctx.db
      .query('switchers')
      .withIndex('by_account_external', (q) => q.eq('accountId', accountId).eq('externalId', post.externalId))
      .first()
    if (known !== null) continue
    await ctx.db.insert('switchers', {
      accountId,
      externalId: post.externalId,
      url: post.url,
      title: post.title,
      text: post.text,
      author: post.author,
      community: post.community,
      stuckWith,
      postedAt: post.postedAt,
      foundAt: at.now,
      status: 'new',
      mock: at.mock,
    })
    stored += 1
  }
  return stored
}

/** The operator wrote to a switcher, or let them go; only one that waits can be either. */
export async function decideSwitcher(
  ctx: MutationCtx,
  switcherId: Id<'switchers'>,
  status: 'contacted' | 'let_go',
  now: number
): Promise<void> {
  const switcher = await ctx.db.get(switcherId)
  if (switcher === null) throw refusal('This person is no longer on the list.')
  if (switcher.status !== 'new') throw refusal(`You already marked ${switcher.author.handle} as ${switcher.status}.`)
  await ctx.db.patch(switcherId, { status, decidedAt: now })
}
