import { api } from '@stepradar/convex/_generated/api'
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
 * arguments, so they share one subscription and never count differently;
 * the last answer stays while the next minute's loads.
 */
export function useInbox(): Inbox | undefined {
  const now = useNow(INBOX_CLOCK_MS)
  return useStableQuery(api.private.inbox.view, { now: Math.floor(now / INBOX_CLOCK_MS) * INBOX_CLOCK_MS })
}
