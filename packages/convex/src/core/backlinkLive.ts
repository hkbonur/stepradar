import {
  LIVE_CHECK_EVERY_MS,
  LIVE_CHECK_FOR_MS,
  LOST_CHECK_EVERY_MS,
  foundLess,
  type BacklinkKind,
  type LiveFound,
} from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { SponsorOnPage } from '../providers/backlinks/pageFacts'

/**
 * The live check (ADR 0014, decision 6, and the operator's answers of
 * 2026-12-05): a contacted backlink's page is read again a week after
 * contact, then each week, for the sponsor's link or its name. Found, the
 * backlink is live, with what was found; nothing found eight weeks after
 * contact, it is let go by the check. A live backlink's page is read again
 * each month, and one that shows less than went live is lost, for the
 * operator to ask back once.
 */

type Reader = { db: QueryCtx['db'] }

/**
 * What a read of the page found: a link to the sponsor, with its rel, or its
 * name. A backlink kept as a mention named the sponsor already, so it goes
 * live only on a link.
 */
export function liveFound(on: SponsorOnPage, kind: BacklinkKind): LiveFound | null {
  if (on.link !== null) return { kind: 'linked', rel: on.link }
  if (on.names && kind !== 'mention') return { kind: 'mention' }
  return null
}

/** Whether a backlink's page is due a read: a contacted one a week after contact or its last read, a live one a month after its last. */
function dueRead(backlink: Doc<'backlinks'>, now: number): boolean {
  const { status } = backlink
  if (status.kind === 'contacted') return (status.checkedAt ?? status.contacted.at) <= now - LIVE_CHECK_EVERY_MS
  if (status.kind === 'live') return status.checkedAt <= now - LOST_CHECK_EVERY_MS
  return false
}

/** The contacted and live backlinks whose page is due a read. */
export async function dueForLiveCheck(ctx: Reader, now: number): Promise<Doc<'backlinks'>[]> {
  const due: Doc<'backlinks'>[] = []
  for (const kind of ['contacted', 'live'] as const) {
    const rows = await ctx.db
      .query('backlinks')
      .withIndex('by_status', (q) => q.eq('status.kind', kind))
      .collect()
    due.push(...rows.filter((backlink) => dueRead(backlink, now)))
  }
  return due
}

/**
 * Keeps one read of a backlink's page. A contacted one is live when the
 * sponsor was found, and one asked back when more was found than the page
 * had left; otherwise the read's time is kept, or it is let go by
 * the check once LIVE_CHECK_FOR_MS passed since contact. A live one is lost
 * when the read found less than went live, and otherwise keeps what it has
 * now. A backlink the operator moved on meanwhile is left as they left it.
 */
export async function storeLiveCheck(ctx: MutationCtx, backlinkId: Id<'backlinks'>, found: LiveFound | null, now: number): Promise<void> {
  const backlink = await ctx.db.get(backlinkId)
  if (backlink === null) return
  const { status } = backlink
  if (status.kind === 'live') {
    const { contacted } = status
    if (found === null || foundLess(status.found, found)) {
      await ctx.db.patch(backlinkId, { status: { kind: 'lost', at: now, contacted, found: status.found, left: found } })
      return
    }
    // Found again, as much or more: what it has now, read now.
    await ctx.db.patch(backlinkId, { status: { ...status, found, checkedAt: now } })
    return
  }
  if (status.kind !== 'contacted') return
  const { contacted } = status
  // Asked back, the page comes back only with more than it had left: a link where the name stayed.
  const back = found !== null && (backlink.askedBack === undefined || foundLess(found, backlink.askedBack.left))
  if (back) {
    await ctx.db.patch(backlinkId, { status: { kind: 'live', at: now, contacted, found, checkedAt: now } })
    return
  }
  if (now - contacted.at >= LIVE_CHECK_FOR_MS) {
    await ctx.db.patch(backlinkId, { status: { kind: 'let_go', at: now, by: 'check', contacted } })
    return
  }
  await ctx.db.patch(backlinkId, { status: { kind: 'contacted', contacted, checkedAt: now } })
}
