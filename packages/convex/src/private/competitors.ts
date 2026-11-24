import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { mutation, query } from '../_generated/server'
import { competitorCommunitiesView, competitorCommunityOf, setCompetitorCommunity } from '../core/competitors'
import { refusal } from '../lib/errors'
import { competitorSiteValidator } from '../lib/validators'

/** The competitor communities for Settings (core/competitors.ts), at the studio's clock, so the 30 days move on. */
export const list = query({
  args: { now: v.number() },
  handler: async (ctx, args) => competitorCommunitiesView(ctx, args.now),
})

/** The operator turns a competitor community on, once its competitor is in the product profile, or off. */
export const setEnabled = mutation({
  args: { site: competitorSiteValidator, enabled: v.boolean() },
  handler: async (ctx, args): Promise<void> => {
    await setCompetitorCommunity(ctx, args.site, args.enabled)
  },
})

/** Reads a community that is on now, instead of at its next pass: Read now in Settings, and Retry on its blocker. */
export const readNow = mutation({
  args: { site: competitorSiteValidator },
  handler: async (ctx, args): Promise<void> => {
    const community = await competitorCommunityOf(ctx, args.site)
    if (community?.enabled !== true) throw refusal('Turn it on in Settings first.')
    await ctx.scheduler.runAfter(0, internal.internal.competitors.pass, { communityId: community._id })
  },
})
