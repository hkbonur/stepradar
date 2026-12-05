import {
  affiliateProgramProblems,
  backlinkSearchesProblem,
  tidyAffiliateProgram,
  tidySearches,
  type AffiliateProgramText,
} from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { action, internalQuery, mutation, query } from '../_generated/server'
import { backlinksView, letBacklinkGo, markContacted, markSaidNo } from '../core/backlinkList'
import { markAnswered, markAskedBack, markFollowedUp } from '../core/backlinkOutreach'
import { asksDeadline } from '../core/model'
import { requireWorkspace } from '../core/workspace'
import { refusal } from '../lib/errors'
import { backlinkMessagePurposeValidator, contactWayValidator } from '../lib/validators'
import { draftBacklinkMessage, readSiteAnswer } from '../internal/backlinkMessage'
import { startBacklinkPass } from '../internal/backlinks'
import { llmProvider } from '../providers/llm'
import { siteProvider } from '../providers/site'

/**
 * The workspace's side of backlinks (ADR 0014) the operator edits on the
 * Backlinks page: its backlink searches, proposed by Claude and saved by
 * the operator, and the sponsor's affiliate program. The studio reads both
 * on the workspace (private/workspace.ts `get`).
 */

/** The backlink searches as the operator wrote them, each kept once (shared `tidySearches`, `backlinkSearchesProblem`). Returns how many it kept. */
export const setSearches = mutation({
  args: { searches: v.array(v.string()) },
  handler: async (ctx, args): Promise<number> => {
    const workspace = await requireWorkspace(ctx)
    const problem = backlinkSearchesProblem(args.searches)
    if (problem !== null) throw refusal(problem)
    const searches = tidySearches(args.searches)
    await ctx.db.patch(workspace._id, { backlinkSearches: searches })
    return searches.length
  },
})

/** What Claude reads of the workspace to propose its backlink searches. */
export const searchesContext = internalQuery({
  args: {},
  handler: async (ctx) => requireWorkspace(ctx),
})

/**
 * Claude's proposal for the backlink searches, from the product, its
 * website read once, its profile and the backlink searches saved now.
 * Nothing is stored: the operator edits the proposal and saves it.
 */
export const proposeSearches = action({
  args: {},
  handler: async (ctx): Promise<{ searches: string[]; siteRead: boolean }> => {
    const llm = llmProvider(ctx, asksDeadline(Date.now()))
    const workspace = await ctx.runQuery(internal.private.backlinks.searchesContext, {})
    const site = await siteProvider().read(workspace.sponsorUrl)
    const searches = await llm.proposeBacklinkSearches({
      sponsorName: workspace.sponsorName,
      sponsorUrl: workspace.sponsorUrl,
      sponsorPitch: workspace.sponsorPitch,
      profile: workspace.sponsorProfile,
      page: site.read ? site.text : null,
      saved: workspace.backlinkSearches ?? [],
    })
    return { searches, siteRead: site.read }
  },
})

const affiliateProgramTextArgs = {
  url: v.string(),
  commission: v.string(),
  offer: v.string(),
  linkDomain: v.string(),
} satisfies Record<keyof AffiliateProgramText, unknown>

/** The sponsor's affiliate program as the operator gave it, tidied (shared `tidyAffiliateProgram`), refused with the form's own words. */
export const setAffiliateProgram = mutation({
  args: affiliateProgramTextArgs,
  handler: async (ctx, args): Promise<void> => {
    const workspace = await requireWorkspace(ctx)
    const [problem] = affiliateProgramProblems(args, workspace.sponsorUrl)
    if (problem !== undefined) throw refusal(problem.message)
    await ctx.db.patch(workspace._id, { affiliateProgram: tidyAffiliateProgram(args) })
  },
})

/** The workspace keeps no affiliate program: a message to a backlink's site then offers nothing. */
export const removeAffiliateProgram = mutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    const workspace = await requireWorkspace(ctx)
    await ctx.db.patch(workspace._id, { affiliateProgram: undefined })
  },
})

/** The backlinks and the last pass, for the Backlinks page (core/backlinkList.ts), at the studio's clock. */
export const list = query({
  args: { now: v.number() },
  handler: async (ctx, args) => backlinksView(ctx, args.now),
})

/** Find backlinks: a backlink pass now, as the weekly one runs (internal/backlinks.ts `startBacklinkPass`); Retry on a failed one. */
export const find = mutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    await startBacklinkPass(ctx, Date.now())
  },
})

/** The operator wrote to a backlink's site, by email or its form, or submitted the product to its directory. */
export const contacted = mutation({
  args: { backlinkId: v.id('backlinks'), way: contactWayValidator },
  handler: async (ctx, args) => markContacted(ctx, args.backlinkId, args.way, Date.now()),
})

export const letGo = mutation({
  args: { backlinkId: v.id('backlinks') },
  handler: async (ctx, args) => letBacklinkGo(ctx, args.backlinkId, Date.now()),
})

export const saidNo = mutation({
  args: { backlinkId: v.id('backlinks') },
  handler: async (ctx, args) => markSaidNo(ctx, args.backlinkId, Date.now()),
})

/**
 * The operator asks the writer for a message to a backlink's site, in the
 * account they pick: the first, the follow-up, asking back, or an answer to
 * what the site wrote (internal/backlinkMessage.ts). They send it themselves.
 */
export const draftMessage = action({
  args: { backlinkId: v.id('backlinks'), accountId: v.id('accounts'), purpose: backlinkMessagePurposeValidator },
  handler: async (ctx, args): Promise<string> => draftBacklinkMessage(ctx, args, asksDeadline(Date.now())),
})

/** The operator pastes what a site wrote back; the session reads what it is, and an answer can then be drafted. */
export const siteAnswered = action({
  args: { backlinkId: v.id('backlinks'), text: v.string() },
  handler: async (ctx, args) => readSiteAnswer(ctx, args.backlinkId, args.text, asksDeadline(Date.now())),
})

/** The operator sent the answer drafted to what the site wrote back. */
export const answered = mutation({
  args: { backlinkId: v.id('backlinks') },
  handler: async (ctx, args) => markAnswered(ctx, args.backlinkId, Date.now()),
})

/** The operator sent the one follow-up. */
export const followedUp = mutation({
  args: { backlinkId: v.id('backlinks') },
  handler: async (ctx, args) => markFollowedUp(ctx, args.backlinkId, Date.now()),
})

/** The operator asked a site that lost the product to put it back, by email or its form. */
export const askedBack = mutation({
  args: { backlinkId: v.id('backlinks'), way: contactWayValidator },
  handler: async (ctx, args) => markAskedBack(ctx, args.backlinkId, args.way, Date.now()),
})
