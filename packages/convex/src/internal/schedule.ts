import { internalMutation } from '../_generated/server'
import { enqueueJob } from '../jobs/queue'
import { placeOf } from '@stepradar/shared'
import { platformReader } from '../providers/platforms'
import { awaitsMatch } from '../core/match'
import { askToReadComments, commentTargets } from '../core/comments'
import { activeAccounts } from '../core/accounts'
import { startSweep } from '../core/listening'
import { readsThroughExtension } from '../core/requests'

/** One job per active account for each cron, so every run shows up in the jobs table. */

/**
 * The comment poll for every active account whose reader reads comments and
 * that has something posted within COMMENT_WINDOW_MS to read under.
 */
export const pollComments = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    for (const account of await activeAccounts(ctx)) {
      if (!platformReader(placeOf(account)).comments) continue
      if ((await commentTargets(ctx, account._id, now)).length === 0) continue
      await enqueueJob(ctx, { kind: 'poll_comments', accountId: account._id })
    }
  },
})

/**
 * The comments under the Reddit replies of every active account that reads
 * through the extension, asked of the extension (core/comments.ts
 * `askToReadComments`); every few hours, since each is a page or more it
 * reads in the operator's Chrome.
 */
export const redditComments = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const account of await activeAccounts(ctx)) {
      // The extension reads comments on Reddit only; on X and LinkedIn it only searches (ADR 0013).
      if (account.platform === 'reddit' && readsThroughExtension(account)) await askToReadComments(ctx, account, Date.now())
    }
  },
})

/**
 * The listener's sweep for every active account that can listen
 * (core/listening.ts `startSweep`); one that cannot is skipped.
 */
export const listen = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const account of await activeAccounts(ctx)) await startSweep(ctx, account, Date.now())
  },
})

/** The match for every active account whose reader lists its posts and that has something to find (core `awaitsMatch`). */
export const match = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    for (const account of await activeAccounts(ctx)) {
      if (!platformReader(placeOf(account)).activity) continue
      if (!(await awaitsMatch(ctx, account._id, now))) continue
      await enqueueJob(ctx, { kind: 'match', accountId: account._id })
    }
  },
})
