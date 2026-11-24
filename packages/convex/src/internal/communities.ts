import { v } from 'convex/values'
import { placeLabel, placeOf } from '@stepradar/shared'
import type { Doc } from '../_generated/dataModel'
import { internal } from '../_generated/api'
import { internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import { communitiesToRead as communitiesToReadRule, storeCommunityRules } from '../core/communities'
import { selfPromotionValidator } from '../lib/validators'
import { classifierProvider } from '../providers/classifier'
import type { PlatformReader } from '../providers/platforms'

/** A community whose rules could not be read, and why. */
export interface UnreadCommunity {
  name: string
  error: string
}

/**
 * Reads the rules of the communities among `names` never read, or not within
 * the week, and has the classifier say what they allow; for the listener and
 * for a dropped thread the operator drafts alike. A community whose rules cannot be read is
 * returned with the reason, so its threads stay out of this sweep: the
 * writer never answers where it does not know the rules (docs/plan.md, ground
 * rule 3). So is one whose rules the session did not read by `asksBy`, the
 * action's deadline: the next pass that meets it reads them.
 */
export async function readCommunityRules(
  ctx: Pick<ActionCtx, 'runQuery' | 'runMutation'>,
  source: { account: Doc<'accounts'>; reader: PlatformReader },
  names: string[],
  asksBy: number
): Promise<{ unread: UnreadCommunity[] }> {
  const { account, reader } = source
  const rules = reader.rules
  if (!rules || names.length === 0) return { unread: [] }
  const toRead: string[] = await ctx.runQuery(internal.internal.communities.communitiesToRead, {
    accountId: account._id,
    names: [...new Set(names)],
  })
  const unread: UnreadCommunity[] = []
  for (const name of toRead) {
    try {
      const rulesText = await rules(name)
      const place = { platform: account.platform, placeName: placeLabel(placeOf(account)) }
      const read = await classifierProvider(ctx, asksBy).communityRules({ ...place, community: name, rules: rulesText })
      await ctx.runMutation(internal.internal.communities.storeCommunity, { accountId: account._id, name, rulesText, ...read })
    } catch (caught) {
      unread.push({ name, error: caught instanceof Error ? caught.message : String(caught) })
    }
  }
  return { unread }
}

export const communitiesToRead = internalQuery({
  args: { accountId: v.id('accounts'), names: v.array(v.string()) },
  handler: async (ctx, args): Promise<string[]> => communitiesToReadRule(ctx, args.accountId, args.names, Date.now()),
})

/** Stores a community's rules as just read. */
export const storeCommunity = internalMutation({
  args: { accountId: v.id('accounts'), name: v.string(), rulesText: v.string(), selfPromotion: selfPromotionValidator, reason: v.string() },
  handler: async (ctx, args): Promise<void> => {
    const { accountId, ...read } = args
    await storeCommunityRules(ctx, accountId, read, Date.now())
  },
})
