import { SEGMENTS_PROPOSED, type ProposedSegment, type SegmentText } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import type { SegmentVerdict } from '../providers/prospects'

/**
 * Segment research (ADR 0021, decisions 1 and 2; CONTEXT.md, "Segment
 * research"): several explorers propose segments, one judge reads them all,
 * and code keeps the most likely as proposed segments, which wait for the
 * operator. The workspace keeps how its last research stands.
 */

type Reader = { db: QueryCtx['db'] }

/**
 * How long a research may run: past an action's limit, one still marked
 * running was stopped before it could say so, and the operator may start
 * another.
 */
const RESEARCH_STOPPED_MS = 12 * 60_000

/** Where the workspace's segment research stands, as the Prospects page says it: none yet, its stored outcome, or running, unless it was stopped without a word. */
export type SegmentResearchView =
  | { kind: 'none' }
  | { kind: 'stopped'; startedAt: number }
  | NonNullable<Doc<'workspaces'>['segmentResearch']>

export function segmentResearchView(workspace: Doc<'workspaces'>, now: number): SegmentResearchView {
  const research = workspace.segmentResearch
  if (research === undefined) return { kind: 'none' }
  if (research.kind === 'running' && now - research.startedAt > RESEARCH_STOPPED_MS)
    return { kind: 'stopped', startedAt: research.startedAt }
  return research
}

/** The proposed segments that wait for the operator, the most likely first. */
export async function proposalsOf(ctx: Reader, workspaceId: Id<'workspaces'>): Promise<Doc<'segmentProposals'>[]> {
  const rows = await ctx.db
    .query('segmentProposals')
    .withIndex('by_workspace', (q) => q.eq('workspaceId', workspaceId))
    .collect()
  return rows.sort((a, b) => b.likelihood - a.likelihood)
}

/** A proposed segment as it was proposed, without where it is stored. */
export function proposedSegmentOf(proposal: Doc<'segmentProposals'>): ProposedSegment {
  const { who, need, language, country, searches, signs, writeTo, approach, likelihood, why } = proposal
  return { who, need, language, country, searches, signs, writeTo, approach, likelihood, why }
}

export async function proposalOf(ctx: Reader, proposalId: Id<'segmentProposals'>): Promise<Doc<'segmentProposals'>> {
  const proposal = await ctx.db.get(proposalId)
  if (proposal === null) throw refusal('This proposed segment is gone: a new research replaced it, or it was kept or dropped.')
  return proposal
}

/** A kind of organization as two segments are told apart by: its words in one case. */
export function kindOf(who: string): string {
  return who.trim().toLowerCase()
}

/**
 * The proposed segments a research keeps (ADR 0021, decision 1): each
 * candidate the judge gave a verdict, the most likely first, one per kind
 * of organization and none named already (by a saved segment, or by a
 * proposed segment the segment chat left), SEGMENTS_PROPOSED at most. A
 * verdict for a candidate that does not exist is passed over.
 */
export function proposalsFrom(
  candidates: readonly SegmentText[],
  verdicts: readonly SegmentVerdict[],
  named: readonly { who: string }[]
): ProposedSegment[] {
  const taken = new Set(named.map((segment) => kindOf(segment.who)))
  const proposals: ProposedSegment[] = []
  for (const verdict of [...verdicts].sort((a, b) => b.likelihood - a.likelihood)) {
    const candidate = candidates[verdict.candidate]
    if (candidate === undefined || taken.has(kindOf(candidate.who))) continue
    taken.add(kindOf(candidate.who))
    proposals.push({ ...candidate, likelihood: verdict.likelihood, why: verdict.why })
  }
  return proposals.slice(0, SEGMENTS_PROPOSED)
}

/**
 * Keeps what a research proposed in place of the proposals the last one
 * left, and that it is done. A proposed segment the segment chat left
 * (ADR 0022, decision 2) is the operator's own ask, and stays.
 */
export async function storeProposals(
  ctx: MutationCtx,
  workspace: Doc<'workspaces'>,
  research: { proposals: readonly ProposedSegment[]; siteRead: boolean },
  now: number
): Promise<void> {
  for (const left of await proposalsOf(ctx, workspace._id)) if (left.turnId === undefined) await ctx.db.delete(left._id)
  for (const proposal of research.proposals)
    await ctx.db.insert('segmentProposals', { workspaceId: workspace._id, ...proposal, proposedAt: now })
  await ctx.db.patch(workspace._id, { segmentResearch: { kind: 'done', at: now, siteRead: research.siteRead } })
}

/**
 * Whether the first research runs by itself now (ADR 0021, decision 2):
 * only while the workspace never researched and keeps no segment, so an
 * operator who wrote their own is not researched for unasked.
 */
export async function researchDueByItself(ctx: Reader, workspace: Doc<'workspaces'>): Promise<boolean> {
  if (workspace.segmentResearch !== undefined) return false
  const segment = await ctx.db
    .query('segments')
    .withIndex('by_workspace', (q) => q.eq('workspaceId', workspace._id))
    .first()
  return segment === null
}
