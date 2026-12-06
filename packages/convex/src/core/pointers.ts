import { DAY_MS, POINTERS, type SegmentResults } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { resultsBySegment, segmentsOf } from './prospects'
import { proposalsOf } from './segmentResearch'

/**
 * Pointers (CONTEXT.md, "Pointer"; ADR 0022, decision 5): where the
 * operator's own marks say their time goes, one line each, counted from the
 * prospects and never stored. A segment whose prospects wrote back comes
 * first, then the prospects written to long ago with nothing marked, then a
 * segment many were written to in and none answered, then that no segment is
 * kept at all. Code decides every one; no model is asked.
 */

type Reader = { db: QueryCtx['db'] }

export type Pointer =
  | { kind: 'answers'; segmentId: Id<'segments'>; who: string; results: SegmentResults }
  | { kind: 'unheard'; count: number }
  | { kind: 'silent'; segmentId: Id<'segments'>; who: string; writtenTo: number }
  | { kind: 'no_segment'; proposed: number }

/** When a prospect was written to, if nothing was heard from it since, whether it still waits or was let go. */
function unheardSince(prospect: Doc<'prospects'>): number | null {
  const { status } = prospect
  if (status.kind !== 'contacted' && status.kind !== 'let_go') return null
  const written = status.kind === 'contacted' ? status : status.contacted
  return written === null || written.heard !== undefined ? null : written.at
}

export function pointersFrom(
  segments: readonly Doc<'segments'>[],
  prospects: readonly Doc<'prospects'>[],
  proposed: number,
  now: number
): Pointer[] {
  if (segments.length === 0) return [{ kind: 'no_segment', proposed }]
  const longAgo = now - POINTERS.unheardDays * DAY_MS
  const unheard = prospects.filter((prospect) => {
    const since = unheardSince(prospect)
    return since !== null && since <= longAgo
  })
  const results = resultsBySegment(prospects)
  const read = segments.map((segment) => ({ segment, results: results(segment._id) }))
  const answers = read
    .filter((one) => one.results.wroteBack > 0)
    .sort((a, b) => b.results.signedUp - a.results.signedUp || b.results.wroteBack - a.results.wroteBack)
    .map(({ segment, results: counted }): Pointer => ({ kind: 'answers', segmentId: segment._id, who: segment.who, results: counted }))
  const waiting = unheard.filter((prospect) => prospect.status.kind === 'contacted').length
  const silent = read.flatMap(({ segment, results: counted }): Pointer[] => {
    const writtenTo = unheard.filter((prospect) => prospect.segmentId === segment._id).length
    if (counted.wroteBack > 0 || writtenTo < POINTERS.silentAfter) return []
    return [{ kind: 'silent', segmentId: segment._id, who: segment.who, writtenTo }]
  })
  return [...answers, ...(waiting > 0 ? [{ kind: 'unheard' as const, count: waiting }] : []), ...silent].slice(0, POINTERS.shown)
}

export async function pointersOf(ctx: Reader, workspaceId: Id<'workspaces'>, now: number): Promise<Pointer[]> {
  const segments = await segmentsOf(ctx, workspaceId)
  const proposed = (await proposalsOf(ctx, workspaceId)).length
  return pointersFrom(segments, await ctx.db.query('prospects').collect(), proposed, now)
}
