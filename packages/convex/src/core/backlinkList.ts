import {
  BACKLINK_PASS_EVERY_MS,
  byBacklinkPriority,
  isRoundUp,
  nextMessageAt,
  type BacklinkMessagePurpose,
  type BacklinkStatusKind,
  type ContactWay,
} from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import { accountRefOf } from './accounts'
import { backlinkWaits, outreachNumbers } from './backlinkOutreach'
import { passBusy, runningPassView, type PassView } from './googlePasses'
import { failedForNoSession } from './model'
import { requireWorkspace } from './workspace'

/**
 * The backlinks as the Backlinks page lists them (ADR 0014, decisions 6 and
 * 7): every backlink by status, the new ones in decision 3's order, the last
 * pass and where it stands, and the operator's decisions on each.
 */

type Reader = { db: QueryCtx['db'] }

/** Where the last backlink pass stands, as the Backlinks page says it. */
export type BacklinkPassView = PassView<Exclude<NonNullable<Doc<'workspaces'>['backlinkPass']>, { kind: 'running' }>>

/** The last backlink pass: none yet, read or failed, or while it runs, read against its request. */
export async function passView(ctx: Reader, workspace: Doc<'workspaces'>, now: number): Promise<BacklinkPassView> {
  const pass = workspace.backlinkPass
  if (pass === undefined) return { kind: 'none' }
  return pass.kind === 'running' ? runningPassView(ctx, pass, now) : pass
}

/**
 * What the weekly pass does next (ADR 0014, decision 2, as built): search
 * Google, read again an answer a pass failed reading for want of a session
 * (so Google is not asked twice for one pass), or wait until a week after
 * the last pass started, read or failed. A pass that failed for want of a
 * session before it searched is tried again at once, since it asked Google
 * nothing. While a pass waits on Google or reads pages, the time is a week
 * after it started, and the cron also leaves it alone (`passBusy`).
 */
export type NextPass = { kind: 'search' } | { kind: 'read_again'; requestId: Id<'requests'> } | { kind: 'at'; at: number }

export function nextPass(view: BacklinkPassView, now: number): NextPass {
  const weekAfter = (at: number): NextPass =>
    now - at >= BACKLINK_PASS_EVERY_MS ? { kind: 'search' } : { kind: 'at', at: at + BACKLINK_PASS_EVERY_MS }
  switch (view.kind) {
    case 'none':
      return { kind: 'search' }
    case 'waiting':
    case 'reading':
      return { kind: 'at', at: view.startedAt + BACKLINK_PASS_EVERY_MS }
    case 'stopped':
      return weekAfter(view.startedAt)
    case 'read':
      return weekAfter(view.at)
    case 'failed':
      if (!failedForNoSession(view.error)) return weekAfter(view.at)
      return view.requestId === null ? { kind: 'search' } : { kind: 'read_again', requestId: view.requestId }
  }
}

const STATUS_ORDER: Record<BacklinkStatusKind, number> = { new: 0, contacted: 1, lost: 2, live: 3, let_go: 4, said_no: 5 }

/**
 * A backlink as the studio shows it: with what it waits on the operator for,
 * which decides what it offers (core `backlinkWaits`), and whether it is a
 * round-up (shared `isRoundUp`).
 */
export function backlinkRowOf(backlink: Doc<'backlinks'>, workspace: Doc<'workspaces'>, now: number) {
  return { ...backlink, wait: backlinkWaits(backlink, now), roundUp: isRoundUp(backlink, workspace.sponsorProfile.competitors) }
}

/**
 * Every backlink for the Backlinks page, the new ones first, cited pages, round-ups and best first,
 * then the rest newest first; the last pass; when the next message may be
 * drafted; what became of them (core `outreachNumbers`); and the accounts a
 * message may be written as.
 */
export async function backlinksView(ctx: Reader, now: number) {
  const workspace = await requireWorkspace(ctx)
  const rows = await ctx.db.query('backlinks').collect()
  const byPriority = byBacklinkPriority(workspace.sponsorProfile.competitors)
  const backlinks = rows.sort((a, b) => {
    const byStatus = STATUS_ORDER[a.status.kind] - STATUS_ORDER[b.status.kind]
    if (byStatus !== 0) return byStatus
    return a.status.kind === 'new' ? byPriority(a, b) : b.foundAt - a.foundAt
  })
  const pass = await passView(ctx, workspace, now)
  return {
    backlinks: backlinks.map((backlink) => backlinkRowOf(backlink, workspace, now)),
    pass,
    busy: passBusy(pass),
    searches: (workspace.backlinkSearches ?? []).length,
    nextMessageAt: nextMessageAt(draftedTimes(rows, null), now),
    outreach: outreachNumbers(rows),
    voices: (await ctx.db.query('accounts').collect()).map(accountRefOf),
  }
}

/**
 * When each message written cold still on a backlink was drafted (a first
 * message, the follow-up, asking back): the weekly budget counts them (ADR
 * 0014, decision 8). A message drafted again leaves out the one it replaces.
 */
export function draftedTimes(
  rows: readonly Doc<'backlinks'>[],
  replacing: { backlinkId: Id<'backlinks'>; purpose: BacklinkMessagePurpose } | null
): number[] {
  return rows.flatMap((row) =>
    COLD_MESSAGES.flatMap(([purpose, field]) => {
      const message = row[field]
      if (message === undefined) return []
      if (replacing !== null && replacing.backlinkId === row._id && replacing.purpose === purpose) return []
      return [message.draftedAt]
    })
  )
}

/** Where a backlink keeps each message written cold. */
const COLD_MESSAGES = [
  ['first', 'message'],
  ['follow_up', 'followUp'],
  ['ask_back', 'askBack'],
] as const satisfies readonly (readonly [BacklinkMessagePurpose, keyof Doc<'backlinks'>])[]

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
  await ctx.db.patch(backlinkId, { status: { kind: 'contacted', contacted: { at: now, way }, checkedAt: null } })
}

/** The operator lets a new or contacted backlink go; a contacted one keeps when, so its domain waits a year. */
export async function letBacklinkGo(ctx: MutationCtx, backlinkId: Id<'backlinks'>, now: number): Promise<void> {
  const backlink = await backlinkOf(ctx, backlinkId)
  const { status } = backlink
  if (status.kind === 'new') return ctx.db.patch(backlinkId, { status: { kind: 'let_go', at: now, by: 'operator', contacted: null } })
  if (status.kind !== 'contacted' && status.kind !== 'lost') throw refusal('Only a new, contacted or lost backlink can be let go.')
  await ctx.db.patch(backlinkId, { status: { kind: 'let_go', at: now, by: 'operator', contacted: status.contacted } })
}

/** The site said no, or asked not to be written to: its domain is never kept again (ADR 0014, decision 8). */
export async function markSaidNo(ctx: MutationCtx, backlinkId: Id<'backlinks'>, now: number): Promise<void> {
  const backlink = await backlinkOf(ctx, backlinkId)
  if (backlink.status.kind !== 'contacted') throw refusal('Only a site you wrote to can say no.')
  await ctx.db.patch(backlinkId, { status: { kind: 'said_no', at: now } })
}
