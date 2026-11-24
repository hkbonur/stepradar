import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import type { FunctionReturnType } from 'convex/server'
import { useNow } from './use-now'
import { useStableQuery } from './use-stable-query'

/** How often the inbox reads its clock again: a session or the extension gone quiet shows within a minute. */
const INBOX_CLOCK_MS = 60_000

export type Inbox = FunctionReturnType<typeof api.private.inbox.view>
export type InboxItem = Inbox['items'][number]

/**
 * The inbox (core/inbox.ts) at the studio's clock, a minute at a time. The
 * sidebar, the inbox page and an account's page read it with the same
 * arguments, so they share one subscription and read the same answer; the
 * last answer stays while the next minute's loads.
 */
export function useInbox(): Inbox | undefined {
  const now = useNow(INBOX_CLOCK_MS)
  return useStableQuery(api.private.inbox.view, { now: Math.floor(now / INBOX_CLOCK_MS) * INBOX_CLOCK_MS })
}

/**
 * What waits in the inbox for one account: its items, and the blockers that
 * name it (a job of its that failed, no subreddit to listen in). A blocker
 * about everything, the session's or the extension's, and a switcher found
 * in a competitor community, are no one account's.
 */
export function waitingFor(
  inbox: { items: readonly { account: { _id: Id<'accounts'> } | null }[]; blockers: Inbox['blockers'] },
  accountId: Id<'accounts'>
): number {
  const items = inbox.items.filter((item) => item.account?._id === accountId).length
  const blockers = inbox.blockers.filter((blocker) => 'accountId' in blocker && blocker.accountId === accountId).length
  return items + blockers
}
