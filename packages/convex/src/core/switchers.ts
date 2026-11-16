import { handleOf, placeOf, profileLink, type HeardThread, type StuckWith } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import { accountRefOf, type AccountRef } from './accounts'

/**
 * Switchers (shared switchers.ts, ADR 0007): the people the listener found
 * stuck with one of the sponsor's competitors. Each thread is kept once per
 * account, whatever the listener made of it as a reply, and waits on Today
 * until the operator says they wrote to them or lets them go.
 */

type Reader = { db: QueryCtx['db'] }

/** How many switchers Today lists; the rest are counted. */
const SWITCHERS_SHOWN = 10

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

export interface SwitcherRow {
  switcher: Doc<'switchers'>
  account: AccountRef
  /** Who they are on the platform, as it writes a handle. */
  who: string
  /** Their public page, where the operator writes to them; null where Stepradar does not know it. */
  profileUrl: string | null
}

/** The switchers waiting on the operator, the newest found first, at most SWITCHERS_SHOWN, and how many wait. */
export async function waitingSwitchers(ctx: Reader): Promise<{ shown: SwitcherRow[]; total: number }> {
  const waiting = await ctx.db
    .query('switchers')
    .withIndex('by_status', (q) => q.eq('status', 'new'))
    .order('desc')
    .collect()
  const shown: SwitcherRow[] = []
  for (const switcher of waiting.slice(0, SWITCHERS_SHOWN)) {
    const account = await ctx.db.get(switcher.accountId)
    if (account === null) throw new Error(`switcher ${switcher._id} has no account`)
    shown.push({
      switcher,
      account: accountRefOf(account),
      who: handleOf({ platform: account.platform, handle: switcher.author.handle }),
      profileUrl: profileLink(placeOf(account), switcher.author.handle),
    })
  }
  return { shown, total: waiting.length }
}

/** The operator wrote to a switcher, or let them go; only one that waits can be either. */
export async function decideSwitcher(
  ctx: MutationCtx,
  switcherId: Id<'switchers'>,
  status: 'contacted' | 'dismissed',
  now: number
): Promise<void> {
  const switcher = await ctx.db.get(switcherId)
  if (switcher === null) throw refusal('This person is no longer on the list.')
  if (switcher.status !== 'new') throw refusal(`You already marked ${switcher.author.handle} as ${switcher.status}.`)
  await ctx.db.patch(switcherId, { status, decidedAt: now })
}
