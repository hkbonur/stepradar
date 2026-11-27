import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { mutation, query } from '../_generated/server'
import { assertRepliesPerDay } from '../core/budget'
import { workingAccountIds } from '../core/jobs'
import { deleteAccountPage } from '../core/accounts'
import { workspaceOf } from '../core/workspace'
import { refusal } from '../lib/errors'
import { communitiesOf, listensWhere, sameCommunity, subredditsToOffer } from '../core/communities'
import { listenCountsOf } from '../core/listenCounts'
import { LISTENS_IN_MAX, PROFILE_TEXT_FIELDS, profileFieldProblem, subredditName, type ProfileTextField } from '@stepradar/shared'

/**
 * What an account's profile changes, each saved on its own: everything but its handle and its platform, which name it and
 * stay as it was made.
 */
const profileFields = {
  niche: v.optional(v.string()),
  tone: v.optional(v.string()),
  affiliationLine: v.optional(v.string()),
  // The daily reply budget (core/budget.ts checks its range).
  repliesPerDay: v.optional(v.number()),
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const accounts = await ctx.db.query('accounts').collect()
    const working = await workingAccountIds(ctx)
    // What waits on each is the inbox's to count (core/inbox.ts), so the sidebar and the inbox never disagree.
    return accounts.map((account) => ({ ...account, working: working.has(account._id) })).sort((a, b) => a.createdAt - b.createdAt)
  },
})

/**
 * One account's page: the account, whether its agents work, and where it
 * listens, each community with its rules as read (`listensWhere`) and what
 * the listener read and kept there over LISTEN_COUNTS_DAYS, with the same
 * for each query of Reddit's search (core/listenCounts.ts).
 */
export const get = query({
  // The id as the studio's address carries it: one that names no account (mistyped, or deleted since) reads as none.
  args: { accountId: v.string() },
  handler: async (ctx, args) => {
    const accountId = ctx.db.normalizeId('accounts', args.accountId)
    const account = accountId && (await ctx.db.get(accountId))
    if (!account) return null
    const working = (await workingAccountIds(ctx)).has(account._id)
    const counts = await listenCountsOf(ctx, account._id, Date.now())
    const communities = listensWhere(account, await communitiesOf(ctx, account._id)).map((community) => ({
      ...community,
      // A community the listener read nothing in over the window has read and kept none.
      heard: counts.communities.find((counted) => sameCommunity(counted.name, community.name))?.count ?? { read: 0, kept: 0 },
    }))
    return { account, working, communities, searches: counts.searches, offered: await subredditsToOffer(ctx, account, Date.now()) }
  },
})

/** Save the fields of the profile given, checked as the setup checks them (shared `profileFieldProblem`); the others stay. */
export const update = mutation({
  args: { accountId: v.id('accounts'), ...profileFields },
  handler: async (ctx, args): Promise<void> => {
    const { accountId, repliesPerDay, ...written } = args
    const account = await ctx.db.get(accountId)
    if (!account) throw new Error('account not found')
    const { sponsorName } = await workspaceOf(ctx, account)
    const fields: Partial<Record<ProfileTextField, string>> = {}
    for (const field of PROFILE_TEXT_FIELDS) {
      const text = written[field]
      if (text === undefined) continue
      const problem = profileFieldProblem(field, text, sponsorName)
      if (problem !== null) throw refusal(problem)
      fields[field] = text.trim()
    }
    if (repliesPerDay !== undefined) assertRepliesPerDay(repliesPerDay)
    await ctx.db.patch(accountId, { ...fields, ...(repliesPerDay === undefined ? {} : { repliesPerDay }) })
  },
})

/** The subreddits a Reddit account listens in, as the operator typed them: each kept once, by its name. Returns how many it kept. */
export const setListensIn = mutation({
  args: { accountId: v.id('accounts'), communities: v.array(v.string()) },
  handler: async (ctx, args): Promise<number> => {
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
    return listensIn.length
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
 * comments, switchers, items, rules and facts, and jobs. It is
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
