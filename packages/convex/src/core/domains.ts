import { DOMAIN_CONTACTED_MS, domainOf, placeOf } from '@stepradar/shared'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

/**
 * The domains Google's results are never read on, and the one registry of
 * domains written to (ADR 0014, decision 8; ADR 0020, decision 7): a domain
 * a backlink or a prospect stands on, written to within a year, or that
 * said no, is kept as neither again, whichever it was.
 */

type Reader = { db: QueryCtx['db'] }

/**
 * Reddit, whose threads are the listener's to find, and the social sites,
 * whose pages are people's posts and profiles: none is a site to write to
 * (ADR 0014, decision 4; ADR 0023).
 */
export const SOCIAL_DOMAINS = ['reddit.com', 'x.com', 'twitter.com', 'linkedin.com']

/** Video sites, whose pages are passed over by rule (ADR 0014, decision 4). */
export const VIDEO_DOMAINS = ['youtube.com', 'vimeo.com', 'tiktok.com']

/** The sponsor's own domain and the forums its accounts take part on, never read for backlinks or prospects. */
export async function ownDomains(ctx: Reader, workspace: Doc<'workspaces'>): Promise<string[]> {
  const accounts = await ctx.db
    .query('accounts')
    .withIndex('by_workspace', (q) => q.eq('workspaceId', workspace._id))
    .collect()
  const forums = accounts.flatMap((account) => {
    const place = placeOf(account)
    const domain = place.platform === 'forum' ? domainOf(place.forum.origin) : null
    return domain === null ? [] : [domain]
  })
  const sponsor = domainOf(workspace.sponsorUrl)
  return [...(sponsor === null ? [] : [sponsor]), ...forums]
}

/** Whether a backlink keeps its domain from being kept again: one per site, a year after writing to it, never once live or after a no. */
export function backlinkTakes(backlink: Doc<'backlinks'>, now: number): boolean {
  switch (backlink.status.kind) {
    case 'new':
    case 'contacted':
    case 'live':
    case 'lost':
    case 'said_no':
      return true
    case 'let_go':
      return backlink.status.contacted !== null && backlink.status.contacted.at > now - DOMAIN_CONTACTED_MS
  }
}

/** Whether a prospect keeps its domain from being kept again: while it waits or was written to within a year, and for good after a no. */
export function prospectTakes(prospect: Doc<'prospects'>, now: number): boolean {
  switch (prospect.status.kind) {
    case 'new':
    case 'said_no':
      return true
    case 'contacted':
      return prospect.status.at > now - DOMAIN_CONTACTED_MS
    case 'let_go':
      return prospect.status.contacted !== null && prospect.status.contacted.at > now - DOMAIN_CONTACTED_MS
  }
}

/** Every domain a backlink or a prospect stands on now (the one registry), and those closed to submissions. */
export async function takenDomains(ctx: Reader, workspace: Doc<'workspaces'>, now: number): Promise<string[]> {
  const backlinks = await ctx.db.query('backlinks').collect()
  const prospects = await ctx.db.query('prospects').collect()
  return [
    ...new Set([
      ...(workspace.closedDomains ?? []),
      ...backlinks.filter((backlink) => backlinkTakes(backlink, now)).map((backlink) => backlink.domain),
      ...prospects.filter((prospect) => prospectTakes(prospect, now)).map((prospect) => prospect.domain),
    ]),
  ]
}
