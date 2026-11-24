import {
  COMPETITOR_COMMUNITIES,
  COMPETITOR_SITES,
  DAY_MS,
  LISTEN_COUNTS_DAYS,
  profileCompetitor,
  type CompetitorQuestionOutcome,
  type CompetitorSite,
  type ListenCount,
} from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import type { CommunityQuestion } from '../providers/competitors'
import { requireWorkspace } from './workspace'

/**
 * Competitor communities (CONTEXT.md, ADR 0011): a competitor's own help
 * forum, read for switchers only, every few hours, the newest questions
 * first, each question once. The operator turns each on in Settings once its
 * competitor is in the product profile; a pass's last outcome stays on its
 * row, so a failure shows in the inbox until a pass reads again.
 */

type Reader = { db: QueryCtx['db'] }

/** How long a question read stays remembered: past it, one the site lists again is read again, and found too old. */
export const COMPETITOR_QUESTIONS_KEPT_MS = 60 * DAY_MS

/** The row of a site, or null while the operator never turned it on. */
export function competitorCommunityOf(ctx: Reader, site: CompetitorSite): Promise<Doc<'competitorCommunities'> | null> {
  return ctx.db
    .query('competitorCommunities')
    .withIndex('by_site', (q) => q.eq('site', site))
    .first()
}

/** The competitor as the workspace's product profile spells it; null when the profile no longer names it. */
export function profileCompetitorOf(workspace: Doc<'workspaces'>, site: CompetitorSite): string | null {
  return profileCompetitor(COMPETITOR_COMMUNITIES[site].competitor, workspace.sponsorProfile.competitors)
}

/** Why a site cannot be read for this workspace: its competitor is not in the product profile. */
export function notInProfile(site: CompetitorSite): string {
  const { name, competitor } = COMPETITOR_COMMUNITIES[site]
  return `${competitor} is not among your product profile's competitors, so ${name} is not read: add ${competitor} to them in Settings.`
}

/** Turns a site on or off; on only while its competitor is in the product profile. */
export async function setCompetitorCommunity(
  ctx: MutationCtx,
  site: CompetitorSite,
  enabled: boolean
): Promise<Id<'competitorCommunities'>> {
  const workspace = await requireWorkspace(ctx)
  if (enabled && profileCompetitorOf(workspace, site) === null) throw refusal(notInProfile(site))
  const row = await competitorCommunityOf(ctx, site)
  if (row !== null) {
    await ctx.db.patch(row._id, { enabled })
    return row._id
  }
  return ctx.db.insert('competitorCommunities', { workspaceId: workspace._id, site, enabled })
}

/** Which of the listed questions the community has not read yet, in their order. */
export async function unreadOf(ctx: Reader, communityId: Id<'competitorCommunities'>, externalIds: readonly string[]): Promise<string[]> {
  const unread: string[] = []
  for (const externalId of externalIds) {
    const known = await ctx.db
      .query('competitorQuestions')
      .withIndex('by_community_external', (q) => q.eq('communityId', communityId).eq('externalId', externalId))
      .first()
    if (known === null) unread.push(externalId)
  }
  return unread
}

/** One question a pass read, and what became of it: a switcher is kept with what they are stuck on and their words. */
export type QuestionRead =
  | { outcome: 'kept'; question: CommunityQuestion; problem: string; quote: string }
  | { outcome: Exclude<CompetitorQuestionOutcome, 'kept'>; externalId: string }

function externalIdOf(read: QuestionRead): string {
  return read.outcome === 'kept' ? read.question.externalId : read.externalId
}

/**
 * Keeps what a pass read: each question once, a switcher for each kept, with
 * no account and the community's competitor, and the pass's outcome on the
 * community. A question another pass kept meanwhile is not kept twice.
 */
export async function storePass(
  ctx: MutationCtx,
  community: Doc<'competitorCommunities'>,
  reads: readonly QuestionRead[],
  at: { now: number; mock: boolean }
): Promise<{ read: number; kept: number }> {
  const { competitor } = COMPETITOR_COMMUNITIES[community.site]
  let read = 0
  let kept = 0
  for (const question of reads) {
    const externalId = externalIdOf(question)
    if ((await unreadOf(ctx, community._id, [externalId])).length === 0) continue
    await ctx.db.insert('competitorQuestions', { communityId: community._id, externalId, outcome: question.outcome, readAt: at.now })
    if (question.outcome === 'not_stuck' || question.outcome === 'kept') read += 1
    if (question.outcome !== 'kept') continue
    kept += 1
    const { url, title, text, author, profileUrl, postedAt } = question.question
    await ctx.db.insert('switchers', {
      competitorCommunityId: community._id,
      externalId,
      url,
      title,
      text,
      author,
      community: null,
      stuckWith: { competitor, problem: question.problem },
      quote: question.quote,
      ...(profileUrl === null ? {} : { profileUrl }),
      postedAt,
      foundAt: at.now,
      status: 'new',
      mock: at.mock,
    })
  }
  await ctx.db.patch(community._id, { lastPass: { kind: 'read', at: at.now, read, kept } })
  return { read, kept }
}

/** A pass that failed, with why; the inbox shows it until a pass reads again. */
export async function storePassFailure(
  ctx: MutationCtx,
  communityId: Id<'competitorCommunities'>,
  failure: { error: string; refused: boolean },
  now: number
): Promise<void> {
  await ctx.db.patch(communityId, { lastPass: { kind: 'failed', at: now, ...failure } })
}

/** What the community's passes read and kept over the last LISTEN_COUNTS_DAYS; a question too old or passed over was not read. */
async function countsOf(ctx: Reader, communityId: Id<'competitorCommunities'>, now: number): Promise<ListenCount> {
  const rows = await ctx.db
    .query('competitorQuestions')
    .withIndex('by_community_read', (q) => q.eq('communityId', communityId).gte('readAt', now - LISTEN_COUNTS_DAYS * DAY_MS))
    .collect()
  return {
    read: rows.filter((row) => row.outcome === 'kept' || row.outcome === 'not_stuck').length,
    kept: rows.filter((row) => row.outcome === 'kept').length,
  }
}

/** Every competitor community Stepradar can read, for Settings: whether it is on, may be, its last pass, and its counts. */
export async function competitorCommunitiesView(ctx: Reader, now: number) {
  const workspace = await requireWorkspace(ctx)
  const view = []
  for (const site of COMPETITOR_SITES) {
    const row = await competitorCommunityOf(ctx, site)
    const inProfile = profileCompetitorOf(workspace, site) !== null
    view.push({
      site,
      ...COMPETITOR_COMMUNITIES[site],
      enabled: row?.enabled ?? false,
      cannotRead: inProfile ? null : notInProfile(site),
      lastPass: row?.lastPass ?? null,
      counts: row === null ? { read: 0, kept: 0 } : await countsOf(ctx, row._id, now),
    })
  }
  return view
}

/** The communities that are on, for the schedule. */
export async function enabledCompetitorCommunities(ctx: Reader): Promise<Doc<'competitorCommunities'>[]> {
  const rows = await ctx.db.query('competitorCommunities').collect()
  return rows.filter((row) => row.enabled)
}

/** How many remembered questions one page of forgetting deletes, inside a mutation's write limit. */
const FORGET_PAGE = 400

/** Forgets one page of the questions read before `before`, community by community; whether more remain. */
export async function forgetCompetitorQuestions(ctx: MutationCtx, before: number): Promise<{ more: boolean }> {
  let left = FORGET_PAGE
  for (const community of await ctx.db.query('competitorCommunities').collect()) {
    const rows = await ctx.db
      .query('competitorQuestions')
      .withIndex('by_community_read', (q) => q.eq('communityId', community._id).lt('readAt', before))
      .take(left)
    for (const row of rows) await ctx.db.delete(row._id)
    left -= rows.length
    if (left === 0) return { more: true }
  }
  return { more: false }
}
