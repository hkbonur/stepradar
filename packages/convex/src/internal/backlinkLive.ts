import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery } from '../_generated/server'
import { dueForLiveCheck, liveFound, storeLiveCheck } from '../core/backlinkLive'
import { sponsorOnTheWeb } from '../core/backlinks'
import { liveFoundValidator } from '../lib/validators'
import { backlinkReaders } from '../providers/backlinks'
import { sponsorOnPage } from '../providers/backlinks/pageFacts'
import type { BacklinkKind } from '@stepradar/shared'

/**
 * The live check, every six hours (crons.ts, core/backlinkLive.ts): each
 * contacted backlink due a read has its page read politely, as a pass reads
 * it, and what was found kept. A page not read for now is read on the next
 * check, its last read left as it was.
 */

export const due = internalQuery({
  args: { now: v.number() },
  handler: async (
    ctx,
    args
  ): Promise<{
    sponsor: { name: string; domains: string[] } | null
    backlinks: { id: Id<'backlinks'>; url: string; kind: BacklinkKind }[]
  }> => {
    const workspace = await ctx.db.query('workspaces').first()
    if (workspace === null) return { sponsor: null, backlinks: [] }
    const backlinks = await dueForLiveCheck(ctx, args.now)
    return { sponsor: sponsorOnTheWeb(workspace), backlinks: backlinks.map(({ _id, url, kind }) => ({ id: _id, url, kind })) }
  },
})

export const store = internalMutation({
  args: { backlinkId: v.id('backlinks'), found: v.union(liveFoundValidator, v.null()) },
  handler: async (ctx, args) => storeLiveCheck(ctx, args.backlinkId, args.found, Date.now()),
})

/** Reads every contacted backlink due a read; by hand, `npx convex run internal/backlinkLive:checkAll`. */
export const checkAll = internalAction({
  args: {},
  handler: async (ctx): Promise<{ read: number; live: number }> => {
    const { sponsor, backlinks } = await ctx.runQuery(internal.internal.backlinkLive.due, { now: Date.now() })
    if (sponsor === null) return { read: 0, live: 0 }
    const { readPage } = backlinkReaders()
    let read = 0
    let live = 0
    for (const backlink of backlinks) {
      const page = await readPage(backlink.url)
      if (page.kind === 'not_now') continue
      // A page gone, or that turns visitors away, is read with nothing found.
      const found = page.kind === 'read' ? liveFound(sponsorOnPage(page.html, page.url, sponsor), backlink.kind) : null
      read += 1
      if (found !== null) live += 1
      await ctx.runMutation(internal.internal.backlinkLive.store, { backlinkId: backlink.id, found })
    }
    return { read, live }
  },
})
