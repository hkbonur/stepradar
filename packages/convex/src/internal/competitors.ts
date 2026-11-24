import { COMPETITOR_COMMUNITIES, COMPETITOR_PASS_MAX, COMPETITOR_QUESTION_FRESH_MS } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import {
  enabledCompetitorCommunities,
  notInProfile,
  profileCompetitorOf,
  storePass,
  storePassFailure,
  unreadOf,
  type QuestionRead,
} from '../core/competitors'
import { NO_SESSION_REFUSAL, asksDeadline, sessionStatus } from '../core/model'
import { requireWorkspace } from '../core/workspace'
import { providersMode } from '../lib/env'
import { failureOf, refusal } from '../lib/errors'
import { questionReadValidator } from '../lib/validators'
import { classifierProvider } from '../providers/classifier'
import { competitorReader, type CommunityQuestion, type ListedQuestion } from '../providers/competitors'

/**
 * A competitor community's pass (core/competitors.ts, ADR 0011): the listing's
 * questions not read yet, at most COMPETITOR_PASS_MAX, each read whole a few
 * seconds apart by the site's reader, then the classifier's read of the fresh
 * ones for switchers, all kept at once. A pass that fails keeps nothing, so
 * the next one reads the same questions, and says why on the community.
 */

/** What a pass reads before it starts: the community, whether it is on, its competitor, and what stops it now. */
export const passOf = internalQuery({
  args: { communityId: v.id('competitorCommunities') },
  handler: async (ctx, args) => {
    const community = await ctx.db.get(args.communityId)
    if (community === null) throw new Error(`competitor community ${args.communityId} not found`)
    const workspace = await requireWorkspace(ctx)
    const competitor = profileCompetitorOf(workspace, community.site)
    // The pass reads twenty pages before it asks the session, so it does not start while no session would answer.
    const noSession = providersMode() === 'real' && !(await sessionStatus(ctx, Date.now())).listening
    const stop = competitor === null ? notInProfile(community.site) : noSession ? NO_SESSION_REFUSAL : null
    return { community, sponsorName: workspace.sponsorName, sponsorPitch: workspace.sponsorPitch, stop }
  },
})

export const unread = internalQuery({
  args: { communityId: v.id('competitorCommunities'), externalIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<string[]> => unreadOf(ctx, args.communityId, args.externalIds),
})

export const store = internalMutation({
  args: { communityId: v.id('competitorCommunities'), reads: v.array(questionReadValidator) },
  handler: async (ctx, args) => {
    const community = await ctx.db.get(args.communityId)
    if (community === null) throw new Error(`competitor community ${args.communityId} not found`)
    return storePass(ctx, community, args.reads, { now: Date.now(), mock: providersMode() === 'mock' })
  },
})

export const storeFailure = internalMutation({
  args: { communityId: v.id('competitorCommunities'), error: v.string(), refused: v.boolean() },
  handler: async (ctx, args) => storePassFailure(ctx, args.communityId, { error: args.error, refused: args.refused }, Date.now()),
})

/**
 * One pass of a community that is on; `limit` reads fewer questions than a
 * pass's most, for a first real run by hand. Says what it read and kept, or
 * why it failed, which it also keeps on the community.
 */
export const pass = internalAction({
  args: { communityId: v.id('competitorCommunities'), limit: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ read: number; kept: number } | { skipped: string } | { failed: string }> => {
    // Set before the pages are read, so the asks that follow still end within the action's time.
    const asksBy = asksDeadline(Date.now())
    const brief = await ctx.runQuery(internal.internal.competitors.passOf, { communityId: args.communityId })
    if (!brief.community.enabled) return { skipped: 'turned off' }
    try {
      if (brief.stop !== null) throw refusal(brief.stop)
      const reads = await readQuestions(ctx, brief, Math.min(args.limit ?? COMPETITOR_PASS_MAX, COMPETITOR_PASS_MAX), asksBy)
      return await ctx.runMutation(internal.internal.competitors.store, { communityId: args.communityId, reads })
    } catch (error) {
      const failure = failureOf(error)
      await ctx.runMutation(internal.internal.competitors.storeFailure, { communityId: args.communityId, ...failure })
      return { failed: failure.error }
    }
  },
})

/** The questions the listing pages show that the community has not read, in their order, up to `wanted`. */
async function unreadListed(
  ctx: ActionCtx,
  communityId: Id<'competitorCommunities'>,
  reader: ReturnType<typeof competitorReader>,
  wanted: number
): Promise<ListedQuestion[]> {
  const listed: ListedQuestion[] = []
  for (let page = 1; page <= reader.pages && listed.length < wanted; page += 1) {
    const onPage = await reader.listing(page)
    const unreadIds = new Set(
      await ctx.runQuery(internal.internal.competitors.unread, { communityId, externalIds: onPage.map((q) => q.externalId) })
    )
    for (const question of onPage) {
      if (listed.length === wanted) break
      if (unreadIds.has(question.externalId) && !listed.some((known) => known.externalId === question.externalId)) listed.push(question)
    }
  }
  return listed
}

/** Each new question read whole and judged: passed over (gone, or no one asking), too old to read for a switcher, or read by the classifier. */
async function readQuestions(
  ctx: ActionCtx,
  brief: { community: Doc<'competitorCommunities'>; sponsorName: string; sponsorPitch: string },
  wanted: number,
  asksBy: number
): Promise<QuestionRead[]> {
  const { site } = brief.community
  const reader = competitorReader(site)
  const reads: QuestionRead[] = []
  const fresh: CommunityQuestion[] = []
  const now = Date.now()
  for (const listed of await unreadListed(ctx, brief.community._id, reader, wanted)) {
    const question = await reader.question(listed)
    if (question === null) reads.push({ outcome: 'passed_over', externalId: listed.externalId })
    else if (question.postedAt < now - COMPETITOR_QUESTION_FRESH_MS) reads.push({ outcome: 'too_old', externalId: listed.externalId })
    else fresh.push(question)
  }
  if (fresh.length === 0) return reads
  const { name, competitor } = COMPETITOR_COMMUNITIES[site]
  const stuck = await classifierProvider(ctx, asksBy).readCommunity({
    sponsorName: brief.sponsorName,
    sponsorPitch: brief.sponsorPitch,
    competitor,
    communityName: name,
    questions: fresh.map(({ title, text }) => ({ title, text })),
  })
  for (const [index, question] of fresh.entries()) {
    const read = stuck[index] ?? null
    reads.push(read === null ? { outcome: 'not_stuck', externalId: question.externalId } : { outcome: 'kept', question, ...read })
  }
  return reads
}

/** Every community that is on gets its pass (crons.ts); each runs on its own, so one site's failure leaves the other's. */
export const readAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const community of await enabledCompetitorCommunities(ctx)) {
      await ctx.scheduler.runAfter(0, internal.internal.competitors.pass, { communityId: community._id })
    }
  },
})
