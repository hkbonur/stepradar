import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import { action, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from '../_generated/server'
import { assertRepliesPerDay } from '../core/budget'
import { workingAccountIds } from '../core/jobs'
import { deleteAccountPage } from '../core/accounts'
import { workspaceOf } from '../core/workspace'
import { refusal } from '../lib/errors'
import { communitiesOf, listensWhere, subredditsToOffer } from '../core/communities'
import { listenCountsOf } from '../core/listenCounts'
import { asksDeadline } from '../core/model'
import { llmProvider } from '../providers/llm'
import { siteProvider } from '../providers/site'
import {
  LISTENS_IN_MAX,
  PROFILE_TEXT_FIELDS,
  accountSearchQueries,
  placeOf,
  profileFieldProblem,
  searchesProblem,
  subredditName,
  tidySearches,
  type ListenCount,
  type ProfileTextField,
  type SitePlatform,
  sameCommunity,
} from '@stepradar/shared'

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
 * for each query its site's search asks now (`askedSearches`).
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
    return {
      account,
      working,
      communities,
      asked: await askedSearches(ctx, account, counts.searches),
      offered: await subredditsToOffer(ctx, account, Date.now()),
    }
  },
})

/** Why a forum account keeps no searches of its own: its reader searches by the product profile. */
const FORUM_SEARCHES = 'A forum account searches by your product’s competitors and search terms, set in Settings.'

/** The site an account searches through the extension (Reddit, X, LinkedIn); null on a forum, whose reader searches by the profile's words. */
function searchedSite(account: Doc<'accounts'>): SitePlatform | null {
  const place = placeOf(account)
  return place.platform === 'forum' ? null : place.platform
}

/**
 * Each query the account's site search asks now, in the order the sweeps
 * take them (shared `accountSearchQueries`), with what it read and kept over
 * LISTEN_COUNTS_DAYS (a query never counted read and kept none), and whether
 * it is the sponsor's name, always asked and never the operator's to write.
 * None on a forum.
 */
async function askedSearches(
  ctx: QueryCtx,
  account: Doc<'accounts'>,
  counted: { query: string; count: ListenCount }[]
): Promise<{ query: string; count: ListenCount; always: boolean }[]> {
  if (searchedSite(account) === null) return []
  const { sponsorName, sponsorProfile } = await workspaceOf(ctx, account)
  return accountSearchQueries(sponsorName, sponsorProfile, account.searches).map(({ q, name }) => ({
    query: q,
    count: counted.find((entry) => entry.query === q)?.count ?? { read: 0, kept: 0 },
    always: name === sponsorName,
  }))
}

/**
 * The account's own searches of its site, as the operator wrote them, each
 * kept once (shared `tidySearches`, `searchesProblem`). Returns how many it kept.
 */
export const setSearches = mutation({
  args: { accountId: v.id('accounts'), searches: v.array(v.string()) },
  handler: async (ctx, args): Promise<number> => {
    const account = await searchingAccount(ctx, args.accountId)
    const problem = searchesProblem(args.searches)
    if (problem !== null) throw refusal(problem)
    const searches = tidySearches(args.searches)
    await ctx.db.patch(account._id, { searches })
    return searches.length
  },
})

/** The account searches by the product profile again: its own searches are forgotten. */
export const searchByProfile = mutation({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<void> => {
    const account = await searchingAccount(ctx, args.accountId)
    await ctx.db.patch(account._id, { searches: undefined })
  },
})

/** An account whose site's search it asks through the extension; a forum account is refused, since it searches by the profile. */
async function searchingAccount(ctx: MutationCtx, accountId: Id<'accounts'>): Promise<Doc<'accounts'>> {
  const account = await ctx.db.get(accountId)
  if (!account) throw new Error('account not found')
  if (searchedSite(account) === null) throw refusal(FORUM_SEARCHES)
  return account
}

/** What Claude reads of an account to propose its searches: the account, its product, and what its searches found so far. */
export const searchesContext = internalQuery({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error('account not found')
    const counts = await listenCountsOf(ctx, account._id, Date.now())
    // What each query asked now found, then every other query counted over the days: a search it gave up still says what it brought.
    const now = (await askedSearches(ctx, account, counts.searches)).map(({ query, count }) => ({ query, count }))
    const asked = [...now, ...counts.searches.filter((counted) => !now.some((entry) => entry.query === counted.query))]
    return { account, workspace: await workspaceOf(ctx, account), asked }
  },
})

/**
 * Claude's proposal for an account's own searches of its site, from the
 * product, its website read once, the account's niche and what its searches
 * found so far. Nothing is stored: the operator edits the proposal and saves it.
 */
export const proposeSearches = action({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<{ searches: string[]; siteRead: boolean }> => {
    const llm = llmProvider(ctx, asksDeadline(Date.now()))
    const { account, workspace, asked } = await ctx.runQuery(internal.private.accounts.searchesContext, { accountId: args.accountId })
    const platform = searchedSite(account)
    if (platform === null) throw refusal(FORUM_SEARCHES)
    const site = await siteProvider().read(workspace.sponsorUrl)
    const searches = await llm.proposeSearches({
      platform,
      sponsorName: workspace.sponsorName,
      sponsorUrl: workspace.sponsorUrl,
      sponsorPitch: workspace.sponsorPitch,
      profile: workspace.sponsorProfile,
      niche: account.niche,
      page: site.read ? site.text : null,
      asked: asked.map(({ query, count }) => ({ query, ...count })),
    })
    return { searches, siteRead: site.read }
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
