import { SEGMENTS_MAX, segmentProblem, tidySegment, type ProspectStatusKind } from '@stepradar/shared'
import { v } from 'convex/values'
import type { Doc } from '../_generated/dataModel'
import { action, mutation, query } from '../_generated/server'
import { nextPass } from '../core/backlinkList'
import { asksDeadline } from '../core/model'
import {
  letProspectGo,
  markProspectContacted,
  markProspectHeard,
  markProspectSaidNo,
  nextProspectMessageAt,
  resultsBySegment,
  segmentOf,
  segmentPassView,
  segmentTextOf,
  segmentsOf,
} from '../core/prospects'
import { proposalOf, proposalsOf, segmentResearchView } from '../core/segmentResearch'
import { requireWorkspace } from '../core/workspace'
import { refusal } from '../lib/errors'
import { prospectContactWayValidator, prospectHeardKindValidator, segmentTextValidator } from '../lib/validators'
import { draftProspectMessage } from '../internal/prospectMessage'
import { startProspectPass } from '../internal/prospects'
import { startSegmentResearch } from '../internal/segmentResearch'

/**
 * The operator's side of prospects (ADR 0020, ADR 0021) on the Prospects
 * page: the segment research and its proposed segments, the segments the
 * operator keeps, Find prospects, the email drafted to each, and where each
 * prospect stands.
 */

/**
 * Saves a segment as the operator wrote it (shared `segmentProblem`): one
 * kept already, with its pass; a new one; or a proposed one kept, as it is
 * or edited, with the judge's likelihood and reason, which leaves the
 * proposals (ADR 0021, decision 2).
 */
export const saveSegment = mutation({
  args: { segmentId: v.optional(v.id('segments')), proposalId: v.optional(v.id('segmentProposals')), ...segmentTextValidator.fields },
  handler: async (ctx, args) => {
    const workspace = await requireWorkspace(ctx)
    const { segmentId, proposalId, ...text } = args
    const problem = segmentProblem(text)
    if (problem !== null) throw refusal(problem)
    const segment = tidySegment(text)
    if (segmentId !== undefined) {
      await segmentOf(ctx, segmentId)
      await ctx.db.patch(segmentId, segment)
      return segmentId
    }
    if ((await segmentsOf(ctx, workspace._id)).length >= SEGMENTS_MAX) throw refusal(`Keep to ${SEGMENTS_MAX} segments.`)
    const kept = { workspaceId: workspace._id, ...segment, createdAt: Date.now() }
    if (proposalId === undefined) return ctx.db.insert('segments', kept)
    const { likelihood, why } = await proposalOf(ctx, proposalId)
    await ctx.db.delete(proposalId)
    return ctx.db.insert('segments', { ...kept, judged: { likelihood, why } })
  },
})

/** Drops a proposed segment the operator does not want. */
export const dropProposal = mutation({
  args: { proposalId: v.id('segmentProposals') },
  handler: async (ctx, args) => {
    await proposalOf(ctx, args.proposalId)
    await ctx.db.delete(args.proposalId)
  },
})

/** Research segments: Claude's explorers and judge read the product now (internal/segmentResearch.ts), and what they propose replaces the proposals left. */
export const research = mutation({
  args: {},
  handler: async (ctx): Promise<void> => startSegmentResearch(ctx, await requireWorkspace(ctx), Date.now()),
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

const STATUS_ORDER: Record<ProspectStatusKind, number> = { new: 0, contacted: 1, let_go: 2, said_no: 3 }

/**
 * The segments with their text, their passes and what came of their
 * prospects so far (ADR 0022, decision 4), the ones that answer first and
 * then the oldest, the segment research, the
 * proposed segments that wait (the most likely first), every prospect
 * (the new ones best first, then the rest newest first), and when the next
 * email may be drafted.
 */
export const list = query({
  args: { now: v.number() },
  handler: async (ctx, args) => {
    const workspace = await requireWorkspace(ctx)
    const rows = await ctx.db.query('prospects').collect()
    const results = resultsBySegment(rows)
    const segments = await Promise.all(
      (await segmentsOf(ctx, workspace._id)).map(async (segment) => {
        const pass = await segmentPassView(ctx, segment, args.now)
        return {
          ...segment,
          text: segmentTextOf(segment),
          passView: pass,
          next: nextPass(pass, args.now),
          results: results(segment._id),
        }
      })
    )
    const byStatus = (a: Doc<'prospects'>, b: Doc<'prospects'>) =>
      STATUS_ORDER[a.status.kind] - STATUS_ORDER[b.status.kind] ||
      (a.status.kind === 'new' ? b.fit - a.fit || a.google.position - b.google.position : b.foundAt - a.foundAt)
    return {
      segments: segments.sort(
        (a, b) => b.results.signedUp - a.results.signedUp || b.results.wroteBack - a.results.wroteBack || a.createdAt - b.createdAt
      ),
      research: segmentResearchView(workspace, args.now),
      proposals: await proposalsOf(ctx, workspace._id),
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

/** What the operator heard from a prospect they wrote to: it wrote back, it signed up, or null to take that back. */
export const heard = mutation({
  args: { prospectId: v.id('prospects'), heard: v.union(prospectHeardKindValidator, v.null()) },
  handler: async (ctx, args) => markProspectHeard(ctx, args.prospectId, args.heard, Date.now()),
})

export const letGo = mutation({
  args: { prospectId: v.id('prospects') },
  handler: async (ctx, args) => letProspectGo(ctx, args.prospectId, Date.now()),
})

export const saidNo = mutation({
  args: { prospectId: v.id('prospects') },
  handler: async (ctx, args) => markProspectSaidNo(ctx, args.prospectId, Date.now()),
})
