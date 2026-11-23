import { placeOf, webSiteOf } from '@stepradar/shared'
import { internalMutation } from '../_generated/server'
import { listens } from '../core/budget'
import { enqueueJob } from '../jobs/queue'
import { accountReader } from '../core/connections'
import { awaitsMatch } from '../core/match'
import { commentTargets } from '../core/comments'
import { activeAccounts } from '../core/accounts'
import { askToListen, listensThroughExtension } from '../core/listening'

/** One job per active account for each cron, so every run shows up in the jobs table. */

/**
 * The comment poll for every active account whose reader hears its mentions,
 * or reads comments and has something posted within COMMENT_WINDOW_MS to
 * read under.
 */
export const pollComments = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    for (const account of await activeAccounts(ctx)) {
      const reader = await accountReader(ctx, account)
      const under = reader.comments !== undefined && (await commentTargets(ctx, account._id, now)).length > 0
      if (!reader.mentions && !under) continue
      await enqueueJob(ctx, { kind: 'poll_comments', accountId: account._id })
    }
  },
})

/**
 * The listener's sweep for every active account that answers people (a reply
 * budget above zero): through the extension on Reddit (core/listening.ts),
 * else where the account's reader searches.
 */
export const listen = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const account of await activeAccounts(ctx)) {
      if (!listens(account)) continue
      if (listensThroughExtension(account)) {
        await askToListen(ctx, account, Date.now())
        continue
      }
      const reader = await accountReader(ctx, account)
      if (!reader.search) continue
      await enqueueJob(ctx, { kind: 'listen', accountId: account._id })
    }
  },
})

/** The daily web search for every active account that answers people where the web search looks (shared `webSiteOf`). */
export const webSearch = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const account of await activeAccounts(ctx)) {
      if (!listens(account) || webSiteOf(placeOf(account)) === null) continue
      await enqueueJob(ctx, { kind: 'web_search', accountId: account._id })
    }
  },
})

/** The match for every active account whose reader lists its posts and that has something to find (core `awaitsMatch`). */
export const match = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    for (const account of await activeAccounts(ctx)) {
      if (!(await accountReader(ctx, account)).activity) continue
      if (!(await awaitsMatch(ctx, account._id, now))) continue
      await enqueueJob(ctx, { kind: 'match', accountId: account._id })
    }
  },
})
