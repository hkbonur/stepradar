import { v } from 'convex/values'
import { placeOf } from '@stepradar/shared'
import { internal } from '../_generated/api'
import { internalAction, internalMutation } from '../_generated/server'
import { insertAccountPosts } from '../core/history'
import { refusal } from '../lib/errors'
import { providersMode } from '../lib/env'
import { cannotRead } from '../providers/platforms'
import { importedPostValidator } from '../lib/validators'
import { actionReader } from './connections'

/**
 * The researcher (CONTEXT.md, "Agent"): imports the account's own posts. The
 * listener's sweep and the comment poll are its too (internal/replies.ts,
 * internal/comments.ts). A thrown error fails the job in dispatch.ts.
 */

/**
 * The account's own posts become its history, through its platform reader.
 * Reading only; nothing is posted, liked or followed. A reader that cannot
 * read the account's posts fails the job by name (private/history.ts refuses
 * to queue it, so this is a reader that changed since).
 */
export const importHistory = internalAction({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<{ added: number; skipped: number }> => {
    const accountId = args.accountId
    const { account, connection } = await ctx.runQuery(internal.internal.data.getAccount, { accountId })
    const keys = await ctx.runQuery(internal.internal.keys.stored, {})
    const activity = actionReader(ctx, account, connection, keys).activity
    if (!activity) throw refusal(cannotRead(placeOf(account), 'activity'))
    const posts = await activity({ handle: account.handle, since: 0, niche: account.niche, pillars: account.pillars, now: Date.now() })
    return ctx.runMutation(internal.internal.researcher.storeAccountPosts, {
      accountId,
      source: providersMode() === 'mock' ? 'mock' : 'api',
      posts,
    })
  },
})

/** The reader's posts, through the same dedupe as the operator's import: a post already there is skipped. */
export const storeAccountPosts = internalMutation({
  args: {
    accountId: v.id('accounts'),
    source: v.union(v.literal('api'), v.literal('mock')),
    posts: v.array(importedPostValidator),
  },
  handler: async (ctx, args): Promise<{ added: number; skipped: number }> => {
    return insertAccountPosts(ctx, args)
  },
})
