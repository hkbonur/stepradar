import { COMMUNITY_RULES_TTL_MS, type SelfPromotion } from '@stepradar/shared'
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

/** The communities the account's Reddit or forum search keeps to: the first it met, by name, at most SEARCHED_COMMUNITIES_MAX. */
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
