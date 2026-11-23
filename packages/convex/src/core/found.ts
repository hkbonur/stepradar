import { customerAsk, snippetVerdict, type HeardFit, type ReplyThread } from '@stepradar/shared'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { REPLY_SEARCH_PER_SWEEP, likeliestCustomer, readBefore, skipStale, type CustomerCandidate, type CustomerThread } from './replies'
import { storeDropped, type DroppedRead } from './dropped'
import { workspaceOf } from './workspace'

import { askExtension, readsThroughExtension } from './requests'
import { communitiesToRead } from './communities'
/**
 * Threads the web search found where no reader reads them whole (ADR 0008):
 * Reddit without its API, a forum on other software. Each is read from its
 * title and the engine's snippet, kept like a found thread (shared
 * `snippetVerdict`), and waits as `found` for the operator to paste it, since the
 * writer never drafts from a snippet.
 */

/** A thread the web search found, as the snippet tells it, with the classifier's read and the name of the profile its query asked about. */
export interface FoundOnWeb {
  externalId: string
  thread: ReplyThread
  names: string | null
  fit: HeardFit
}

/** What one pass kept, how many it dropped (core/dropped.ts keeps them, with why), and the likeliest customer to push. */
export interface FoundOutcome {
  kept: number
  stale: number
  dropped: number
  customer: CustomerThread | null
}

/**
 * Keeps the found threads a customer asks in, the likeliest first and at
 * most REPLY_SEARCH_PER_SWEEP a pass, as `found`; a post that offers or seeks
 * work, or that the classifier reads as no customer's, is dropped with why.
 */
export async function storeFound(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  args: { found: FoundOnWeb[]; now: number; mock: boolean }
): Promise<FoundOutcome> {
  const stale = await skipStale(ctx, account, args.now)
  const { sponsorName, sponsorProfile } = await workspaceOf(ctx, account)
  const read = await readBefore(
    ctx,
    account,
    args.found.map((found) => found.externalId),
    args.now
  )
  const dropped: DroppedRead[] = []
  const keep: FoundOnWeb[] = []
  for (const found of args.found) {
    if (read.has(found.externalId)) continue
    const verdict = snippetVerdict(found.thread, found.fit, sponsorName)
    if (verdict.kind === 'keep') keep.push(found)
    else
      dropped.push({
        externalId: found.externalId,
        origin: 'web',
        thread: found.thread,
        ...(found.names === null ? {} : { names: found.names }),
        fit: found.fit,
        reason: verdict.reason,
        snippet: true,
      })
  }
  await storeDropped(ctx, account, dropped, args)
  const customers: CustomerCandidate[] = []
  const kept = keep.sort((a, b) => b.fit.score - a.fit.score).slice(0, REPLY_SEARCH_PER_SWEEP)
  for (const found of kept) {
    const replyId = await ctx.db.insert('replies', {
      accountId: account._id,
      origin: 'web',
      inReplyTo: found.externalId,
      thread: found.thread,
      ...(found.names === null ? {} : { names: found.names }),
      fit: found.fit,
      status: 'unread',
      text: '',
      operatorAsked: false,
      heardAt: args.now,
      mock: args.mock,
    })
    // On Reddit the extension reads the thread whole, so it needs no paste (ADR 0009).
    if (readsThroughExtension(account) && found.thread.community !== null) {
      const subreddit = found.thread.community
      const rules = (await communitiesToRead(ctx, account._id, [subreddit], args.now)).length > 0
      const ask = { kind: 'read_thread' as const, externalId: found.externalId, url: found.thread.url, subreddit, rules }
      await askExtension(ctx, account._id, ask, args.now)
    }
    const why = customerAsk(found.thread, found.fit, { name: sponsorName, competitors: sponsorProfile.competitors })
    if (why !== null) customers.push({ replyId, thread: found.thread, score: found.fit.score, why })
  }
  return { kept: kept.length, stale, dropped: dropped.length, customer: likeliestCustomer(customers) }
}
