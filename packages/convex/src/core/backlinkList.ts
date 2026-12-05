import { byBacklinkOrder, nextMessageAt, type BacklinkStatusKind, type ContactWay } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import { accountRefOf } from './accounts'
import { requireWorkspace } from './workspace'

/**
 * The backlinks as the Backlinks page lists them (ADR 0014, decisions 6 and
 * 7): every backlink by status, the new ones in decision 3's order, the last
 * pass and where it stands, and the operator's decisions on each.
 */

type Reader = { db: QueryCtx['db'] }

/**
 * How long after the extension answered a pass may still be reading pages:
 * past an action's limit, one still marked running was stopped before it
 * could say so, and Find backlinks starts another.
 */
export const PASS_STOPPED_MS = 12 * 60_000

/** Where the last backlink pass stands, as the Backlinks page says it. */
export type PassView =
  | { kind: 'none' }
  | { kind: 'waiting'; startedAt: number; claimed: boolean }
  | { kind: 'reading'; startedAt: number }
  | { kind: 'stopped'; startedAt: number }
  | Exclude<NonNullable<Doc<'workspaces'>['backlinkPass']>, { kind: 'running' }>

/** The last pass, read against its request: waiting on the extension, reading the pages, or stopped without a word. */
export async function passView(ctx: Reader, workspace: Doc<'workspaces'>, now: number): Promise<PassView> {
  const pass = workspace.backlinkPass
  if (pass === undefined) return { kind: 'none' }
  if (pass.kind !== 'running') return pass
  const request = await ctx.db.get(pass.requestId)
  const { startedAt } = pass
  switch (request?.status.kind) {
    case 'queued':
      return { kind: 'waiting', startedAt, claimed: false }
    case 'claimed':
      return { kind: 'waiting', startedAt, claimed: true }
    case 'answered':
      return now - request.status.at > PASS_STOPPED_MS ? { kind: 'stopped', startedAt } : { kind: 'reading', startedAt }
    // A failed search fails its pass (internal/backlinks.ts `googleSearchFailed`); a request forgotten under a pass stopped it.
    case 'failed':
    case undefined:
      return { kind: 'stopped', startedAt }
  }
}

/** Whether Find backlinks may start a pass now: not while one waits on Google or reads pages. */
export function passBusy(view: PassView): boolean {
  return view.kind === 'waiting' || view.kind === 'reading'
}

const STATUS_ORDER: Record<BacklinkStatusKind, number> = { new: 0, contacted: 1, let_go: 2, said_no: 3 }

/**
 * Every backlink for the Backlinks page, the new ones first and best first,
 * then the rest newest first; the last pass; when the next message may be
 * drafted; and the accounts a message may be written as.
 */
export async function backlinksView(ctx: Reader, now: number) {
  const workspace = await requireWorkspace(ctx)
  const rows = await ctx.db.query('backlinks').collect()
  const backlinks = rows.sort((a, b) => {
    const byStatus = STATUS_ORDER[a.status.kind] - STATUS_ORDER[b.status.kind]
    if (byStatus !== 0) return byStatus
    return a.status.kind === 'new' ? byBacklinkOrder(a, b) : b.foundAt - a.foundAt
  })
  const pass = await passView(ctx, workspace, now)
  return {
    backlinks,
    pass,
    busy: passBusy(pass),
    searches: (workspace.backlinkSearches ?? []).length,
    nextMessageAt: nextMessageAt(draftedTimes(rows), now),
    voices: (await ctx.db.query('accounts').collect()).map(accountRefOf),
  }
}

/** When each message still on a backlink was drafted: the weekly budget counts them (ADR 0014, decision 8). */
export function draftedTimes(rows: readonly Doc<'backlinks'>[]): number[] {
  return rows.flatMap((row) => (row.message === undefined ? [] : [row.message.draftedAt]))
}

/** A backlink the operator acts on; one gone is refused in their words. */
export async function backlinkOf(ctx: Reader, backlinkId: Id<'backlinks'>): Promise<Doc<'backlinks'>> {
  const backlink = await ctx.db.get(backlinkId)
  if (backlink === null) throw refusal('This backlink is no longer on the list.')
  return backlink
}

/** The operator wrote to a new backlink's site, through its form, or submitted the sponsor to its directory. */
export async function markContacted(ctx: MutationCtx, backlinkId: Id<'backlinks'>, way: ContactWay, now: number): Promise<void> {
  const backlink = await backlinkOf(ctx, backlinkId)
  if (backlink.status.kind !== 'new') throw refusal('Only a new backlink can be marked as contacted.')
  await ctx.db.patch(backlinkId, { status: { kind: 'contacted', contacted: { at: now, way } } })
}

/** The operator lets a new or contacted backlink go; a contacted one keeps when, so its domain waits a year. */
export async function letBacklinkGo(ctx: MutationCtx, backlinkId: Id<'backlinks'>, now: number): Promise<void> {
  const backlink = await backlinkOf(ctx, backlinkId)
  const { status } = backlink
  if (status.kind !== 'new' && status.kind !== 'contacted') throw refusal('This backlink is already let go.')
  await ctx.db.patch(backlinkId, { status: { kind: 'let_go', at: now, contacted: status.kind === 'contacted' ? status.contacted : null } })
}

/** The site said no, or asked not to be written to: its domain is never kept again (ADR 0014, decision 8). */
export async function markSaidNo(ctx: MutationCtx, backlinkId: Id<'backlinks'>, now: number): Promise<void> {
  const backlink = await backlinkOf(ctx, backlinkId)
  if (backlink.status.kind !== 'contacted') throw refusal('Only a site you wrote to can say no.')
  await ctx.db.patch(backlinkId, { status: { kind: 'said_no', at: now } })
}
