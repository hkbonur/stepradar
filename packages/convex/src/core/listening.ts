import { accountInWords, placeOf, queriesOfSweep, redditSearchQueries, searchFreshMs } from '@stepradar/shared'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { enqueueJob } from '../jobs/queue'
import { cannotRead, platformReader } from '../providers/platforms'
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
 * all of Reddit by the product profile's next few queries (shared
 * `queriesOfSweep`), with the same posts known and the subreddits whose
 * rules are fresh. A subreddit, or a search, already asked for and not yet
 * answered is not asked twice (core/requests.ts). Returns how many
 * subreddits it asked about: none when the operator listed none, and then it
 * searches nothing either.
 */
export async function askToListen(ctx: MutationCtx, account: Doc<'accounts'>, now: number): Promise<number> {
  const subreddits = account.listensIn ?? []
  if (subreddits.length === 0) return 0
  const since = now - searchFreshMs('reddit')
  const known = [...new Set([...(await droppedIds(ctx, account._id, now)), ...(await answeredSince(ctx, account._id, since))])]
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
  const { sponsorName, sponsorProfile } = await workspaceOf(ctx, account)
  const met = (await communitiesOf(ctx, account._id)).map((community) => community.name)
  const stale = await communitiesToRead(ctx, account._id, met, now)
  const search = {
    kind: 'search_reddit' as const,
    queries: queriesOfSweep(redditSearchQueries(sponsorName, sponsorProfile), now).map((query) => query.q),
    since,
    limit: LISTEN_SEARCH_LIMIT,
    known,
    rulesFresh: met.filter((name) => !stale.includes(name)),
  }
  await askExtension(ctx, account._id, search, now)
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
  if (!listens(account)) return { kind: 'cannot', why: `${accountInWords(account)} answers nobody: give it a reply budget above 0 first.` }
  if (readsThroughExtension(account)) {
    if ((await askToListen(ctx, account, now)) > 0) return { kind: 'started' }
    return {
      kind: 'cannot',
      why: `Add the subreddits ${accountInWords(account)} listens in first: Stepradar reads them through its extension.`,
    }
  }
  if (!platformReader(placeOf(account)).search) return { kind: 'cannot', why: cannotRead(placeOf(account), 'search') }
  await enqueueJob(ctx, { kind: 'listen', accountId: account._id })
  return { kind: 'started' }
}
