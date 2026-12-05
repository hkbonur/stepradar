import { SEGMENTS_MAX, segmentProblem, tidySegment, type ProspectStatusKind } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { action, internalQuery, mutation, query } from '../_generated/server'
import { nextPass } from '../core/backlinkList'
import { asksDeadline } from '../core/model'
import {
  letProspectGo,
  markProspectContacted,
  markProspectSaidNo,
  nextProspectMessageAt,
  segmentOf,
  segmentPassView,
  segmentsOf,
} from '../core/prospects'
import { requireWorkspace } from '../core/workspace'
import { refusal } from '../lib/errors'
import { prospectContactWayValidator } from '../lib/validators'
import { draftProspectMessage } from '../internal/prospectMessage'
import { startProspectPass } from '../internal/prospects'
import { prospectProvider } from '../providers/prospects'
import { siteProvider } from '../providers/site'

/**
 * The operator's side of prospects (ADR 0020) on the Prospects page: the
 * segments, proposed by Claude and saved by the operator, Find prospects,
 * the email drafted to each, and where each prospect stands.
 */

const segmentArgs = {
  who: v.string(),
  need: v.string(),
  language: v.string(),
  country: v.string(),
  searches: v.array(v.string()),
}

/** Saves a segment as the operator wrote it (shared `segmentProblem`): a new one, or one kept already with its pass. */
export const saveSegment = mutation({
  args: { segmentId: v.optional(v.id('segments')), ...segmentArgs },
  handler: async (ctx, args) => {
    const workspace = await requireWorkspace(ctx)
    const { segmentId, ...text } = args
    const problem = segmentProblem(text)
    if (problem !== null) throw refusal(problem)
    const segment = tidySegment(text)
    if (segmentId !== undefined) {
      await segmentOf(ctx, segmentId)
      await ctx.db.patch(segmentId, segment)
      return segmentId
    }
    if ((await segmentsOf(ctx, workspace._id)).length >= SEGMENTS_MAX) throw refusal(`Keep to ${SEGMENTS_MAX} segments.`)
    return ctx.db.insert('segments', { workspaceId: workspace._id, ...segment, createdAt: Date.now() })
  },
})

/** Removes a segment; its prospects stay, listed under no segment's searches. Refused while its pass runs. */
export const removeSegment = mutation({
  args: { segmentId: v.id('segments') },
  handler: async (ctx, args) => {
    const segment = await segmentOf(ctx, args.segmentId)
    if (segment.pass?.kind === 'running') throw refusal('Its prospect pass is running: remove it once the pass is done.')
    await ctx.db.delete(args.segmentId)
  },
})

export const segmentsContext = internalQuery({
  args: {},
  handler: async (ctx) => {
    const workspace = await requireWorkspace(ctx)
    return { workspace, segments: await segmentsOf(ctx, workspace._id) }
  },
})

/** Claude's proposal for segments, from the product, its website read once and the segments saved now. Nothing is stored. */
export const proposeSegments = action({
  args: {},
  handler: async (ctx) => {
    const { workspace, segments } = await ctx.runQuery(internal.private.prospects.segmentsContext, {})
    const site = await siteProvider().read(workspace.sponsorUrl)
    const proposed = await prospectProvider(ctx, asksDeadline(Date.now())).proposeSegments({
      sponsorName: workspace.sponsorName,
      sponsorUrl: workspace.sponsorUrl,
      sponsorPitch: workspace.sponsorPitch,
      profile: workspace.sponsorProfile,
      page: site.read ? site.text : null,
      saved: segments.map(({ who, need, language, country, searches }) => ({ who, need, language, country, searches })),
    })
    return { segments: proposed, siteRead: site.read }
  },
})

const STATUS_ORDER: Record<ProspectStatusKind, number> = { new: 0, contacted: 1, let_go: 2, said_no: 3 }

/** The segments with their passes, every prospect (the new ones best first, then the rest newest first), and when the next email may be drafted. */
export const list = query({
  args: { now: v.number() },
  handler: async (ctx, args) => {
    const workspace = await requireWorkspace(ctx)
    const segments = await Promise.all(
      (await segmentsOf(ctx, workspace._id)).map(async (segment) => {
        const pass = await segmentPassView(ctx, segment, args.now)
        return { ...segment, passView: pass, next: nextPass(pass, args.now) }
      })
    )
    const rows = await ctx.db.query('prospects').collect()
    const byStatus = (a: Doc<'prospects'>, b: Doc<'prospects'>) =>
      STATUS_ORDER[a.status.kind] - STATUS_ORDER[b.status.kind] ||
      (a.status.kind === 'new' ? b.fit - a.fit || a.google.position - b.google.position : b.foundAt - a.foundAt)
    return {
      segments: segments.sort((a, b) => a.createdAt - b.createdAt),
      prospects: rows.sort(byStatus),
      nextMessageAt: nextProspectMessageAt(rows, args.now),
    }
  },
})

/** Find prospects: a prospect pass for the segment now (internal/prospects.ts `startProspectPass`); Retry on a failed one. */
export const find = mutation({
  args: { segmentId: v.id('segments') },
  handler: async (ctx, args): Promise<void> => {
    await startProspectPass(ctx, args.segmentId, Date.now())
  },
})

/** The operator asks the writer for the one email to a prospect, written as them; they send it themselves. */
export const draftMessage = action({
  args: { prospectId: v.id('prospects') },
  handler: async (ctx, args): Promise<string> => draftProspectMessage(ctx, args.prospectId, asksDeadline(Date.now())),
})

export const contacted = mutation({
  args: { prospectId: v.id('prospects'), way: prospectContactWayValidator },
  handler: async (ctx, args) => markProspectContacted(ctx, args.prospectId, args.way, Date.now()),
})

export const letGo = mutation({
  args: { prospectId: v.id('prospects') },
  handler: async (ctx, args) => letProspectGo(ctx, args.prospectId, Date.now()),
})

export const saidNo = mutation({
  args: { prospectId: v.id('prospects') },
  handler: async (ctx, args) => markProspectSaidNo(ctx, args.prospectId, Date.now()),
})
