import { SEGMENT_ANGLES } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type MutationCtx } from '../_generated/server'
import { NO_SESSION_REFUSAL, asksDeadline, sessionStatus } from '../core/model'
import { savedSegmentsOf } from '../core/prospects'
import { proposalsFrom, proposalsOf, segmentResearchView, storeProposals } from '../core/segmentResearch'
import { requireWorkspace } from '../core/workspace'
import { providersMode } from '../lib/env'
import { failureOf, refusal } from '../lib/errors'
import { allSettledOrThrow } from '../lib/promises'
import { proposedSegmentValidator } from '../lib/validators'
import { prospectProvider } from '../providers/prospects'
import { siteProvider } from '../providers/site'

/**
 * A segment research (core/segmentResearch.ts; ADR 0021, decisions 1 and
 * 2): the product's website read once, one explorer for each of
 * SEGMENT_ANGLES asked at once, their candidates judged together, and the
 * most likely kept as proposed segments. A research that fails says why on
 * the workspace.
 */

/**
 * Starts a segment research now. Refused while one runs, and while no
 * session listens, since every step of it asks one.
 */
export async function startSegmentResearch(ctx: MutationCtx, workspace: Doc<'workspaces'>, now: number): Promise<void> {
  if (segmentResearchView(workspace, now).kind === 'running') throw refusal('Claude is researching segments already.')
  if (providersMode() === 'real' && !(await sessionStatus(ctx, now)).listening) throw refusal(NO_SESSION_REFUSAL)
  await ctx.db.patch(workspace._id, { segmentResearch: { kind: 'running', startedAt: now } })
  await ctx.scheduler.runAfter(0, internal.internal.segmentResearch.run, {})
}

/** What a research reads before it starts: the product, the segments saved now with what came of each, and the kinds the segment chat left proposed. */
export const brief = internalQuery({
  args: {},
  handler: async (ctx) => {
    const workspace = await requireWorkspace(ctx)
    const { sponsorName, sponsorUrl, sponsorPitch, sponsorProfile } = workspace
    const saved = await savedSegmentsOf(ctx, workspace._id)
    const fromChat = (await proposalsOf(ctx, workspace._id)).flatMap(({ turnId, who }) => (turnId === undefined ? [] : [{ who }]))
    return { sponsorName, sponsorUrl, sponsorPitch, profile: sponsorProfile, saved, fromChat }
  },
})

export const store = internalMutation({
  args: { proposals: v.array(proposedSegmentValidator), siteRead: v.boolean() },
  handler: async (ctx, args) => storeProposals(ctx, await requireWorkspace(ctx), args, Date.now()),
})

export const storeFailure = internalMutation({
  args: { error: v.string() },
  handler: async (ctx, args) => {
    const workspace = await requireWorkspace(ctx)
    await ctx.db.patch(workspace._id, { segmentResearch: { kind: 'failed', at: Date.now(), error: args.error } })
  },
})

export const run = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    const asksBy = asksDeadline(Date.now())
    try {
      const { fromChat, ...product } = await ctx.runQuery(internal.internal.segmentResearch.brief, {})
      const site = await siteProvider().read(product.sponsorUrl)
      const research = { ...product, page: site.read ? site.text : null }
      const provider = prospectProvider(ctx, asksBy)
      const explored = await allSettledOrThrow(SEGMENT_ANGLES.map((angle) => provider.exploreSegments({ ...research, angle })))
      const candidates = explored.flat()
      if (candidates.length === 0) throw refusal('The explorers proposed no segment that fits. Research again, or add your own.')
      const verdicts = await provider.judgeSegments({ ...research, candidates })
      await ctx.runMutation(internal.internal.segmentResearch.store, {
        proposals: proposalsFrom(candidates, verdicts, [...product.saved, ...fromChat]),
        siteRead: site.read,
      })
    } catch (error) {
      await ctx.runMutation(internal.internal.segmentResearch.storeFailure, { error: failureOf(error).error })
    }
  },
})
