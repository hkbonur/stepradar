import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { mutation, query } from '../_generated/server'
import { assertRepliesPerDay } from '../core/budget'
import { jobRowOf, listeningOf, workingAccountIds } from '../core/jobs'
import { replySummary } from '../core/replies'
import { assertAffiliation, createAccount, deleteAccountPage } from '../core/accounts'
import { accountReader, connectionOf, connectionViewOf } from '../core/connections'
import { requireWorkspace, workspaceOf } from '../core/workspace'
import { platformValidator } from '../lib/validators'
import { refusal } from '../lib/errors'
import { waitingCount, waitingOn } from '../core/waiting'
import { capabilitiesOf } from '../providers/platforms'
import { communitiesOf, sameCommunity } from '../core/communities'
import { LISTENS_IN_MAX, subredditName } from '@stepradar/shared'

/** What an account's settings change: everything but its handle and its platform, which name it and stay as it was made. */
const settingsFields = {
  name: v.string(),
  niche: v.string(),
  audience: v.optional(v.string()),
  tone: v.string(),
  bio: v.string(),
  bible: v.string(),
  affiliationLine: v.string(),
  sponsorDial: v.number(),
  // The daily reply budget (core/budget.ts checks its range).
  repliesPerDay: v.number(),
  timezone: v.string(),
}

/** An account as it is made: its settings, its handle and its platform. */
const accountFields = { ...settingsFields, handle: v.string(), platform: platformValidator }

export const list = query({
  args: {},
  handler: async (ctx) => {
    const accounts = await ctx.db.query('accounts').collect()
    const working = await workingAccountIds(ctx)
    const out = []
    for (const account of accounts) {
      const waiting = await waitingOn(ctx, account)
      out.push({
        ...account,
        working: working.has(account._id),
        counts: {
          replyDrafts: waiting.replyDrafts,
          checklist: waiting.checklist.length,
          // The sidebar's mark (core `waitingCount`).
          waitingTotal: waitingCount(waiting),
        },
      })
    }
    return out.sort((a, b) => a.createdAt - b.createdAt)
  },
})

export const get = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) return null
    const jobs = await ctx.db
      .query('jobs')
      .withIndex('by_account', (q) => q.eq('accountId', account._id))
      .order('desc')
      .take(12)
    // Not from `jobs` above: those are only the newest few, and a job queued for hours can sit behind them.
    const working = (await workingAccountIds(ctx)).has(account._id)
    const communities = await communitiesOf(ctx, account._id)
    return {
      account,
      // What waits on the operator (core `waitingOn`), as the side column's Waits on you lists it.
      waiting: await waitingOn(ctx, account),
      jobs: jobs.map(jobRowOf),
      // The last sweep, what it did, and how many threads the classifier dropped this week (core/dropped.ts).
      listening: await listeningOf(ctx, account._id, Date.now()),
      working,
      // Replies (core/replies.ts): the reply budget and what waits.
      replies: await replySummary(ctx, account, Date.now()),
      connection: connectionViewOf(account, await connectionOf(ctx, account._id)),
      // The communities the listener met, and what their rules say of self-promotion.
      communities: communities.map(({ name, selfPromotion, reason, rulesReadAt }) => ({
        name,
        selfPromotion,
        reason,
        rulesReadAt,
      })),
      // What the account's reader reads, so the studio offers only the steps it can take.
      reads: capabilitiesOf(await accountReader(ctx, account)),
    }
  },
})

export const create = mutation({
  args: accountFields,
  handler: async (ctx, args) => (await createAccount(ctx, await requireWorkspace(ctx), args))._id,
})

/** Save the settings. */
export const update = mutation({
  args: { accountId: v.id('accounts'), ...settingsFields },
  handler: async (ctx, args) => {
    const { accountId, ...fields } = args
    const account = await ctx.db.get(accountId)
    if (!account) throw new Error('account not found')
    assertRepliesPerDay(fields.repliesPerDay)
    assertAffiliation(fields.affiliationLine, (await workspaceOf(ctx, account)).sponsorName)
    await ctx.db.patch(accountId, fields)
  },
})

/** The subreddits a Reddit account listens in, as the operator typed them: each kept once, by its name. */
export const setListensIn = mutation({
  args: { accountId: v.id('accounts'), communities: v.array(v.string()) },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error('account not found')
    if (account.platform !== 'reddit') throw refusal('Only a Reddit account listens in subreddits.')
    const listensIn: string[] = []
    for (const typed of args.communities.filter((community) => community.trim() !== '')) {
      const name = subredditName(typed)
      if (name === null) throw refusal(`"${typed.trim()}" is no subreddit: write its name, r/name or a link to it.`)
      if (!listensIn.some((kept) => sameCommunity(kept, name))) listensIn.push(name)
    }
    if (listensIn.length > LISTENS_IN_MAX) throw refusal(`An account listens in ${LISTENS_IN_MAX} subreddits at most.`)
    await ctx.db.patch(account._id, { listensIn })
  },
})

export const setPaused = mutation({
  args: { accountId: v.id('accounts'), paused: v.boolean() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.accountId, { paused: args.paused })
  },
})

/**
 * Delete an account and everything Stepradar keeps of it: its replies,
 * comments, switchers, history, rules and facts, and jobs. It is
 * paused first, so no cron queues work for it, then deleted page by page
 * (core/accounts.ts `deleteAccountPage`). Nothing on its platform is touched,
 * and it cannot be undone.
 */
export const remove = mutation({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<void> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw refusal('This account is already deleted.')
    await ctx.db.patch(account._id, { paused: true })
    const page = await deleteAccountPage(ctx, account._id)
    if (page.more) await ctx.scheduler.runAfter(0, internal.internal.data.deleteAccountPage, { accountId: account._id })
  },
})
