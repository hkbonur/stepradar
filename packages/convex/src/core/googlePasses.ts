import { GOOGLE_PASS_GAP_MS } from '@stepradar/shared'
import type { Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

/**
 * The workspace's two passes that read Google through the extension: the
 * backlink pass (ADR 0014) and the AI answer pass (ADR 0015). Each keeps its
 * last outcome on the workspace; while it runs, where it stands is read off
 * its request. Both read Google from the operator's address, so neither
 * weekly pass starts beside the other (ADR 0015, decision 4).
 */

type Reader = { db: QueryCtx['db'] }

/**
 * How long after the extension answered a pass may still be reading pages:
 * past an action's limit, one still marked running was stopped before it
 * could say so, and the operator may start another.
 */
export const PASS_STOPPED_MS = 12 * 60_000

/** A pass as the workspace keeps it: running on a request, or read or failed at a time. */
type StoredPass =
  | { kind: 'running'; startedAt: number; requestId: Id<'requests'> }
  | { kind: 'read'; at: number }
  | { kind: 'failed'; at: number }

/** Where a pass stands, as its page says it: its stored outcome, or while it runs, what its request says. */
export type PassView<P extends StoredPass> =
  | { kind: 'none' }
  | { kind: 'waiting'; startedAt: number; claimed: boolean }
  | { kind: 'reading'; startedAt: number }
  | { kind: 'stopped'; startedAt: number }
  | Exclude<P, { kind: 'running' }>

/** The pass read against its request: waiting on the extension, reading what it answered, or stopped without a word. */
export async function passViewOf<P extends StoredPass>(ctx: Reader, pass: P | undefined, now: number): Promise<PassView<P>> {
  if (pass === undefined) return { kind: 'none' }
  if (pass.kind !== 'running') return pass as Exclude<P, { kind: 'running' }>
  const request = await ctx.db.get(pass.requestId)
  const { startedAt } = pass
  switch (request?.status.kind) {
    case 'queued':
      return { kind: 'waiting', startedAt, claimed: false }
    case 'claimed':
      return { kind: 'waiting', startedAt, claimed: true }
    case 'answered':
      return now - request.status.at > PASS_STOPPED_MS ? { kind: 'stopped', startedAt } : { kind: 'reading', startedAt }
    // A failed request fails its pass; a request forgotten under a pass stopped it.
    case 'failed':
    case undefined:
      return { kind: 'stopped', startedAt }
  }
}

/** Whether a pass is at work: waiting on Google or reading what it answered. */
export function passBusy(view: PassView<StoredPass>): boolean {
  return view.kind === 'waiting' || view.kind === 'reading'
}

/** When a pass last started or ended, by what it keeps; null before the first. */
function lastAt(view: PassView<StoredPass>): number | null {
  switch (view.kind) {
    case 'none':
      return null
    case 'waiting':
    case 'reading':
    case 'stopped':
      return view.startedAt
    case 'read':
    case 'failed':
      return view.at
  }
}

/**
 * Why the other pass keeps a weekly pass from starting now (ADR 0015,
 * decision 4): it waits on Google or reads, or it ran within
 * GOOGLE_PASS_GAP_MS. Null when it does not.
 */
export function heldByOtherPass(other: PassView<StoredPass>, now: number): 'busy' | 'recent' | null {
  if (passBusy(other)) return 'busy'
  const at = lastAt(other)
  return at !== null && now - at < GOOGLE_PASS_GAP_MS ? 'recent' : null
}
