import { COMMUNITY_RULES_TTL_MS, DAY_MS, LISTEN_COUNTS_DAYS, type SelfPromotion } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

type Reader = { db: QueryCtx['db'] }

/** The account's communities, by name. */
export async function communitiesOf(ctx: Reader, accountId: Id<'accounts'>): Promise<Doc<'communities'>[]> {
  return ctx.db
    .query('communities')
    .withIndex('by_account_name', (q) => q.eq('accountId', accountId))
    .collect()
}

/** What the listener knows of a community's rules: nothing yet, or the rules as read, what they say of self-promotion and why, and when it read them. */
export type CommunityRules = { kind: 'unread' } | { kind: 'read'; at: number; selfPromotion: SelfPromotion; reason: string; text: string }

/**
 * Where the account listens, as its page lists it: on Reddit the subreddits
 * the operator named, in their order, each with its rules once read; on a
 * forum the categories the listener met, by name.
 */
export function listensWhere(
  account: Pick<Doc<'accounts'>, 'platform' | 'listensIn'>,
  communities: readonly Doc<'communities'>[]
): { name: string; rules: CommunityRules }[] {
  const rulesOf = (community: Doc<'communities'> | undefined): CommunityRules =>
    community === undefined
      ? { kind: 'unread' }
      : {
          kind: 'read',
          at: community.rulesReadAt,
          selfPromotion: community.selfPromotion,
          reason: community.reason,
          text: community.rulesText,
        }
  if (account.platform === 'forum') return communities.map((community) => ({ name: community.name, rules: rulesOf(community) }))
  return (account.listensIn ?? []).map((name) => ({
    name,
    rules: rulesOf(communities.find((community) => sameCommunity(community.name, name))),
  }))
}

/** Whether two names are one community: a subreddit's name has no case (r/N8N is r/n8n). */
export function sameCommunity(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

/** The communities among `names` whose rules were never read, or not within the week. */
export async function communitiesToRead(ctx: Reader, accountId: Id<'accounts'>, names: string[], now: number): Promise<string[]> {
  const known = await communitiesOf(ctx, accountId)
  return names.filter((name) => {
    const community = known.find((candidate) => sameCommunity(candidate.name, name))
    return community === undefined || now - community.rulesReadAt > COMMUNITY_RULES_TTL_MS
  })
}

/** A community's rules as just read, and what they say of self-promotion. */
export async function storeCommunityRules(
  ctx: MutationCtx,
  accountId: Id<'accounts'>,
  read: { name: string; rulesText: string; selfPromotion: SelfPromotion; reason: string },
  now: number
): Promise<void> {
  const existing = (await communitiesOf(ctx, accountId)).find((community) => sameCommunity(community.name, read.name))
  if (existing) {
    await ctx.db.patch(existing._id, {
      rulesText: read.rulesText,
      selfPromotion: read.selfPromotion,
      reason: read.reason,
      rulesReadAt: now,
    })
    return
  }
  await ctx.db.insert('communities', { accountId, ...read, rulesReadAt: now })
}

/** How many of the account's communities its search keeps to at most. */
const SEARCHED_COMMUNITIES_MAX = 10

/** The communities the account's search keeps to (a forum's; Reddit's only in mock mode, where the mock reader stands in for the extension): the first it met, by name, at most SEARCHED_COMMUNITIES_MAX. */
export function searchedCommunities(communities: readonly Doc<'communities'>[]): string[] {
  return communities.slice(0, SEARCHED_COMMUNITIES_MAX).map((community) => community.name)
}

/**
 * A sweep's threads when the account has communities of its own to keep to
 * (`searchedCommunities`): half from those and the rest from everywhere, so
 * it still meets new ones; what one half lacks the other fills, and a thread
 * found by both counts once, as its own community's.
 */
export function mixSweep<T extends { externalId: string }>(inOwn: readonly T[], everywhere: readonly T[], limit: number): T[] {
  const elsewhere = everywhere.filter((thread) => !inOwn.some((found) => found.externalId === thread.externalId))
  const ownShare = Math.max(Math.ceil(limit / 2), limit - elsewhere.length)
  return [...inOwn.slice(0, ownShare), ...elsewhere].slice(0, limit)
}

/** How many subreddits the account page offers to add. */
const OFFERED_MAX = 3

/**
 * The subreddits a Reddit account does not listen in where its search of
 * all of Reddit found someone over the last LISTEN_COUNTS_DAYS (a found
 * thread kept for a reply there), the most found first: the account page
 * offers to add them. Only what was found; nothing is proposed beyond it.
 */
export async function subredditsToOffer(ctx: Reader, account: Doc<'accounts'>, now: number): Promise<{ name: string; found: number }[]> {
  if (account.platform !== 'reddit') return []
  const listensIn = account.listensIn ?? []
  const replies = await ctx.db
    .query('replies')
    .withIndex('by_account_target', (q) => q.eq('accountId', account._id))
    .collect()
  const offered: { name: string; found: number }[] = []
  for (const reply of replies) {
    const name = reply.thread.community
    if (reply.origin !== 'search' || name === null || reply.heardAt < now - LISTEN_COUNTS_DAYS * DAY_MS) continue
    if (listensIn.some((listened) => sameCommunity(listened, name))) continue
    const known = offered.find((entry) => sameCommunity(entry.name, name))
    if (known === undefined) offered.push({ name, found: 1 })
    else known.found += 1
  }
  return offered.sort((a, b) => b.found - a.found).slice(0, OFFERED_MAX)
}
