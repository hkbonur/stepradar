import { accountTitle, searchFreshMs } from '@stepradar/shared'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { providersMode } from '../lib/env'
import { communitiesToRead } from './communities'
import { droppedIds } from './dropped'
import { askToRead } from './requests'

/** How many threads one sweep keeps, over all its queries or, through the extension, one subreddit's new posts read whole. */
export const LISTEN_SEARCH_LIMIT = 10

/**
 * Whether the account listens through the extension (ADR 0009, decision 4):
 * a Reddit account in real mode, since the backend cannot read Reddit. In
 * mock mode the mock reader's search stands in for it, as for every platform.
 */
export function listensThroughExtension(account: Doc<'accounts'>): boolean {
  return account.platform === 'reddit' && providersMode() === 'real'
}

/**
 * Asks the extension to read each subreddit the account listens in: its new
 * posts within the platform's freshness, none dropped before, and its rules
 * where they were never read or not this week. A subreddit already asked for
 * and not yet answered is not asked twice (core/requests.ts). Returns how
 * many subreddits it asked about: none when the operator listed none.
 */
export async function askToListen(ctx: MutationCtx, account: Doc<'accounts'>, now: number): Promise<number> {
  const subreddits = account.listensIn ?? []
  const known = [...(await droppedIds(ctx, account._id, now))]
  const rulesToRead = await communitiesToRead(ctx, account._id, subreddits, now)
  for (const subreddit of subreddits) {
    const ask = {
      subreddit,
      since: now - searchFreshMs('reddit'),
      limit: LISTEN_SEARCH_LIMIT,
      known,
      rules: rulesToRead.includes(subreddit),
    }
    await askToRead(ctx, account._id, ask, now)
  }
  return subreddits.length
}

/** Why a Reddit account with no subreddits listed cannot listen. */
export function noSubreddits(account: Doc<'accounts'>): string {
  return `Add the subreddits ${accountTitle(account)} listens in first: Stepradar reads them through its extension.`
}
