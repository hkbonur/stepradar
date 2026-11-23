import { accountTitle, placeOf, searchFreshMs } from '@stepradar/shared'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { enqueueJob } from '../jobs/queue'
import { providersMode } from '../lib/env'
import { cannotRead } from '../providers/platforms'
import { listens } from './budget'
import { accountReader } from './connections'
import { communitiesToRead } from './communities'
import { droppedIds } from './dropped'
import { answeredSince } from './replies'
import { askToRead } from './requests'

/** How many threads one sweep keeps, over all its queries or, through the extension, one subreddit's new posts read whole. */
export const LISTEN_SEARCH_LIMIT = 10

/**
 * Whether the account listens through the extension (ADR 0009, decision 4):
 * a Reddit account in real mode, since the backend cannot read Reddit. In
 * mock mode the mock reader's search stands in for it, as for every platform.
 */
function listensThroughExtension(account: Doc<'accounts'>): boolean {
  return account.platform === 'reddit' && providersMode() === 'real'
}

/**
 * Asks the extension to read each subreddit the account listens in: its new
 * posts within the platform's freshness, none dropped or answered before, and its rules
 * where they were never read or not this week. A subreddit already asked for
 * and not yet answered is not asked twice (core/requests.ts). Returns how
 * many subreddits it asked about: none when the operator listed none.
 */
export async function askToListen(ctx: MutationCtx, account: Doc<'accounts'>, now: number): Promise<number> {
  const subreddits = account.listensIn ?? []
  const since = now - searchFreshMs('reddit')
  const known = [...new Set([...(await droppedIds(ctx, account._id, now)), ...(await answeredSince(ctx, account._id, since))])]
  const rulesToRead = await communitiesToRead(ctx, account._id, subreddits, now)
  for (const subreddit of subreddits) {
    const ask = {
      subreddit,
      since,
      limit: LISTEN_SEARCH_LIMIT,
      known,
      rules: rulesToRead.includes(subreddit),
    }
    await askToRead(ctx, account._id, ask, now)
  }
  return subreddits.length
}

/**
 * Starts the account's sweep, for the hourly cron and Listen now alike:
 * through the extension on Reddit, else as a listen job that searches with
 * the account's reader. Says why not when the account cannot listen, for
 * Listen now to show; the cron skips it.
 */
export async function startSweep(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  now: number
): Promise<{ kind: 'started' } | { kind: 'cannot'; why: string }> {
  if (!listens(account)) return { kind: 'cannot', why: `${accountTitle(account)} answers nobody: give it a reply budget above 0 first.` }
  if (listensThroughExtension(account)) {
    if ((await askToListen(ctx, account, now)) > 0) return { kind: 'started' }
    return {
      kind: 'cannot',
      why: `Add the subreddits ${accountTitle(account)} listens in first: Stepradar reads them through its extension.`,
    }
  }
  if (!(await accountReader(ctx, account)).search) return { kind: 'cannot', why: cannotRead(placeOf(account), 'search') }
  await enqueueJob(ctx, { kind: 'listen', accountId: account._id })
  return { kind: 'started' }
}
