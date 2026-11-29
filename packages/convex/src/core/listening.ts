import { REPLY_FRESH_MS, accountInWords, accountSearchQueries, isFeedPlatform, placeOf, queriesOfSweep } from '@stepradar/shared'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { enqueueJob } from '../jobs/queue'
import { cannotRead, platformReader, readsForumAgain } from '../providers/platforms'
import { listens } from './budget'
import { communitiesOf, communitiesToRead } from './communities'
import { workspaceOf } from './workspace'
import { droppedIds } from './dropped'
import { answeredSince } from './replies'
import { askExtension, readsThroughExtension } from './requests'

/** How many threads one sweep keeps, over all its queries or, through the extension, one subreddit's new posts read whole. */
export const LISTEN_SEARCH_LIMIT = 10

/**
 * Asks the extension to read each subreddit the account listens in: its new
 * posts within the platform's freshness, none dropped or answered before, and its rules
 * where they were never read or not this week. Then it asks for a search of
 * all of Reddit by the account's next few queries (shared
 * `accountSearchQueries`, `queriesOfSweep`): its own searches, or the
 * product profile's while it has none, with the same posts known and the subreddits whose
 * rules are fresh. The search goes on while the operator lists no
 * subreddit, since the sponsor's name always makes a query. A subreddit, or
 * a search, already asked for and not yet answered is not asked twice
 * (core/requests.ts). On X and LinkedIn, which have no communities, it asks
 * only for a search of the site by the same queries.
 */
export async function askToListen(ctx: MutationCtx, account: Doc<'accounts'>, now: number): Promise<void> {
  const since = now - REPLY_FRESH_MS.search
  const known = [...new Set([...(await droppedIds(ctx, account._id, now)), ...(await answeredSince(ctx, account._id, since))])]
  const { sponsorName, sponsorProfile } = await workspaceOf(ctx, account)
  const queries = queriesOfSweep(accountSearchQueries(sponsorName, sponsorProfile, account.searches), now).map((query) => query.q)
  // X and LinkedIn have no communities to read: only their search, by the same queries (ADR 0013).
  if (isFeedPlatform(account.platform)) {
    const kind = account.platform === 'x' ? ('search_x' as const) : ('search_linkedin' as const)
    await askExtension(ctx, account._id, { kind, queries, since, limit: LISTEN_SEARCH_LIMIT, known }, now)
    return
  }
  const subreddits = account.listensIn ?? []
  const rulesToRead = await communitiesToRead(ctx, account._id, subreddits, now)
  for (const subreddit of subreddits) {
    const ask = {
      kind: 'read_subreddit' as const,
      subreddit,
      since,
      limit: LISTEN_SEARCH_LIMIT,
      known,
      rules: rulesToRead.includes(subreddit),
    }
    await askExtension(ctx, account._id, ask, now)
  }
  const met = (await communitiesOf(ctx, account._id)).map((community) => community.name)
  const stale = await communitiesToRead(ctx, account._id, met, now)
  const search = {
    kind: 'search_reddit' as const,
    queries,
    since,
    limit: LISTEN_SEARCH_LIMIT,
    known,
    rulesFresh: met.filter((name) => !stale.includes(name)),
  }
  await askExtension(ctx, account._id, search, now)
}

/**
 * Starts the account's sweep, for the hourly cron and Listen now alike:
 * through the extension on Reddit, X and LinkedIn, else as a listen job that searches with
 * the account's reader. Says why not when the account cannot listen, for
 * Listen now to show; the cron skips it.
 */
export async function startSweep(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  now: number
): Promise<{ kind: 'started' } | { kind: 'cannot'; why: string }> {
  if (!listens(account)) return { kind: 'cannot', why: `${accountInWords(account)} answers nobody: give it a reply budget above 0 first.` }
  if (readsThroughExtension(account)) {
    await askToListen(ctx, account, now)
    return { kind: 'started' }
  }
  // A forum on other software is looked at again by the listen job, which reads it if its software is one a reader reads now.
  if (!platformReader(placeOf(account)).search && !readsForumAgain(account))
    return { kind: 'cannot', why: cannotRead(placeOf(account), 'search') }
  await enqueueJob(ctx, { kind: 'listen', accountId: account._id })
  return { kind: 'started' }
}
