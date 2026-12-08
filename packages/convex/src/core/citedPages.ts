import { domainOf, hostUnder, registrableDomain, type AiCitation, type BacklinkKind, type BacklinkStatusKind } from '@stepradar/shared'
import type { Infer } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import type { keptBacklinkValidator } from '../lib/validators'
import type { SponsorOnPage } from '../providers/backlinks/pageFacts'
import type { BacklinkPageRead } from '../providers/classifier'
import { keepOf } from './backlinks'
import { SOCIAL_DOMAINS, VIDEO_DOMAINS, backlinkTakes, ownDomains, prospectTakes } from './domains'
import { requireWorkspace } from './workspace'

/**
 * The pages an AI answer cites, which the operator may add to the backlinks
 * (ADR 0024, decision 1): what each is to them now, what reading one comes
 * to, and the backlink it becomes. Their click decides where a pass would
 * pass a page over, but never past the one registry of domains
 * (core/domains.ts).
 */

type Reader = { db: QueryCtx['db'] }

/** What a cited page is to the operator: one they may add, one whose site has a backlink, or one that cannot be added, with why in a few words. */
export type CitationStanding =
  | { kind: 'open' }
  | { kind: 'backlink'; backlinkId: Id<'backlinks'>; status: BacklinkStatusKind }
  | { kind: 'refused'; why: string }

/** Reads where each cited page stands now, from one read of the registry. */
export async function citationStandings(
  ctx: Reader,
  workspace: Doc<'workspaces'>,
  now: number
): Promise<(link: AiCitation['link']) => CitationStanding> {
  const own = await ownDomains(ctx, workspace)
  const sponsor = domainOf(workspace.sponsorUrl)
  const backlinks = (await ctx.db.query('backlinks').collect()).filter((backlink) => backlinkTakes(backlink, now))
  const prospects = (await ctx.db.query('prospects').collect()).filter((prospect) => prospectTakes(prospect, now))
  return (link) => {
    if (link.kind === 'unresolved') return { kind: 'refused', why: 'Address not found' }
    const host = new URL(link.url).hostname.toLowerCase()
    const domain = registrableDomain(host)
    if (sponsor !== null && hostUnder(host, [sponsor])) return { kind: 'refused', why: 'Your own site' }
    if (hostUnder(host, own)) return { kind: 'refused', why: 'A forum you take part on' }
    if (hostUnder(host, SOCIAL_DOMAINS)) return { kind: 'refused', why: hostUnder(host, ['reddit.com']) ? 'Reddit thread' : 'Social post' }
    if (hostUnder(host, VIDEO_DOMAINS)) return { kind: 'refused', why: 'Video' }
    const onSite = backlinks.filter((backlink) => backlink.domain === domain)
    const backlink = onSite.find((one) => one.url === link.url) ?? onSite[0]
    if (backlink !== undefined) return { kind: 'backlink', backlinkId: backlink._id, status: backlink.status.kind }
    if (prospects.some((prospect) => prospect.domain === domain)) return { kind: 'refused', why: 'Already a prospect' }
    if ((workspace.closedDomains ?? []).includes(domain)) return { kind: 'refused', why: 'Takes no submissions' }
    return { kind: 'open' }
  }
}

/** Refuses a page the operator may not add now, in their words. */
export async function requireOpenPage(ctx: Reader, workspace: Doc<'workspaces'>, link: AiCitation['link'], now: number): Promise<void> {
  const standing = (await citationStandings(ctx, workspace, now))(link)
  if (standing.kind === 'backlink') throw refusal('This site is in your backlinks already: one message goes to a site.')
  if (standing.kind === 'refused') throw refusal(`This page cannot be a backlink: ${standing.why}.`)
}

/**
 * What a page the operator adds becomes once read: a backlink, with why a
 * pass would have passed it over (a rival's or a suite's page, a poor fit,
 * no page to be listed on). Refused where a message could bring nothing: a
 * site that takes no submissions, and a page that links the sponsor already.
 */
export function addOf(
  read: BacklinkPageRead,
  sponsor: SponsorOnPage
): { kind: 'closed' } | { kind: 'linked' } | { kind: 'add'; as: BacklinkKind; warning: string | null } {
  if (read.takesNoSubmissions) return { kind: 'closed' }
  if (sponsor.link !== null) return { kind: 'linked' }
  const kept = keepOf(read, sponsor)
  if (kept.outcome === 'kept') return { kind: 'add', as: kept.kind, warning: null }
  return { kind: 'add', as: sponsor.names ? 'mention' : read.kind, warning: kept.outcome === 'rival' ? kept.why : poorFitWords(read) }
}

/** Why a page that is no rival's is a long shot, beside Claude's own words on who reads it, which the backlink shows already. */
function poorFitWords(read: BacklinkPageRead): string {
  if (read.kind === 'other') return 'It is no list, guide or directory that products are added to.'
  return 'Few of its readers are likely to need your product.'
}

/**
 * Keeps a page the operator added as a new backlink, unless its site was
 * taken while it was read. One let go that no longer takes its site (nobody
 * was written to, or over a year ago) starts over as read now, with nothing
 * drafted or answered before.
 */
export async function storeCitedPage(
  ctx: MutationCtx,
  backlink: Infer<typeof keptBacklinkValidator>,
  at: { now: number; mock: boolean }
): Promise<Id<'backlinks'>> {
  const workspace = await requireWorkspace(ctx)
  await requireOpenPage(ctx, workspace, { kind: 'resolved', url: backlink.url }, at.now)
  const added = { workspaceId: workspace._id, ...backlink, status: { kind: 'new' as const }, foundAt: at.now, mock: at.mock }
  const before = await ctx.db
    .query('backlinks')
    .withIndex('by_url', (q) => q.eq('url', backlink.url))
    .first()
  if (before === null) return ctx.db.insert('backlinks', added)
  await ctx.db.replace(before._id, added)
  return before._id
}
