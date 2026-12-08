import {
  BACKLINKS_KEPT_PER_PASS,
  BACKLINK_PAGES_PER_PASS,
  TRAFFIC_RANK_KEPT_MS,
  byBacklinkPriority,
  type BacklinkKind,
  type TrafficRank,
} from '@stepradar/shared'
import { v, type Infer } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx } from '../_generated/server'
import {
  candidatesOf,
  googleAsk,
  keepOf,
  searchesAskedAfter,
  storeBacklinkPass,
  storeBacklinkPassFailure,
  type BacklinkCandidate,
  type ResultRead,
} from '../core/backlinks'
import { nextPass, passView } from '../core/backlinkList'
import { passBusy } from '../core/googlePasses'
import { heldByOtherGooglePass, refuseBesideOtherGooglePass } from '../core/googleTurns'
import { askAboutPages, backlinkFromPage, backlinkSponsor, withTrafficRanks, type BacklinkSponsor, type Ranked } from './backlinkPage'
import { askGoogle, inOrderRead, readInBatches, type PageDecision, type PageForAsk, type PageKept } from './googlePass'
import { NO_SESSION_REFUSAL, asksDeadline, failedForNoSession, sessionStatus } from '../core/model'
import { requireWorkspace } from '../core/workspace'
import { providersMode } from '../lib/env'
import { failureOf, refusal } from '../lib/errors'
import { resultReadValidator, trafficRankValidator } from '../lib/validators'
import { backlinkReaders, type RankDomain, type ReadPage } from '../providers/backlinks'
import { sponsorOnPage } from '../providers/backlinks/pageFacts'
import { classifierProvider, type BacklinkPageRead } from '../providers/classifier'
import { BACKLINK_PAGES_PER_ASK } from '../providers/classifier/backlinks'

/**
 * A backlink pass (core/backlinks.ts, ADR 0014): asked of the extension as
 * one `search_google` request, then heard here once it answers: each new
 * domain's traffic rank, the new pages read politely in decision 3's order,
 * read by the session a few at a time, and kept by the rule until five are,
 * or BACKLINK_PAGES_PER_PASS were read. What is left stays unremembered, for
 * the next pass. A pass that fails says why on the workspace.
 */

/**
 * Starts a backlink pass: the searches asked longest ago, stamped as asked
 * now, and the extension asked to search Google, whose answer the pass is
 * heard from. Refused without searches, while no session listens (the pass
 * asks it), while a pass runs, and while another pass waits on Google
 * (core/googleTurns.ts).
 */
export async function startBacklinkPass(ctx: MutationCtx, now: number): Promise<Id<'requests'>> {
  const workspace = await requireWorkspace(ctx)
  if (passBusy(await passView(ctx, workspace, now))) throw refusal('A backlink pass is already running.')
  await refuseBesideOtherGooglePass(ctx, workspace, 'backlinks', now, 'Find backlinks once it is done.')
  const ask = await googleAsk(ctx, workspace, now)
  if (ask.queries.length === 0) throw refusal('Save some backlink searches first, on the Backlinks page.')
  if (providersMode() === 'real' && !(await sessionStatus(ctx, now)).listening) throw refusal(NO_SESSION_REFUSAL)
  const { requestId, answered } = await askGoogle(ctx, ask, now)
  await ctx.db.patch(workspace._id, {
    backlinkSearchesAsked: searchesAskedAfter(workspace, ask.queries, now),
    backlinkPass: { kind: 'running', startedAt: now, requestId },
  })
  if (answered) await ctx.scheduler.runAfter(0, internal.internal.backlinks.pass, { requestId })
  return requestId
}

/**
 * The weekly pass (crons.ts), each hour: once a pass is due (core
 * `nextPass`) and the workspace has searches, it searches Google, or reads
 * again the answer a pass failed reading for want of a session. While no
 * session listens it starts nothing and keeps that as the pass's failure,
 * which the inbox's session blocker reads; a cron refuses nothing. It waits
 * while another pass that reads Google is at work, or ran within
 * GOOGLE_PASS_GAP_MS.
 */
export const weekly = internalMutation({
  args: {},
  handler: async (ctx) => {
    const workspace = await ctx.db.query('workspaces').first()
    if (workspace === null || (workspace.backlinkSearches ?? []).length === 0) return
    const now = Date.now()
    const view = await passView(ctx, workspace, now)
    const next = nextPass(view, now)
    if (passBusy(view) || next.kind === 'at') return
    // Never beside another pass that reads Google (core/googleTurns.ts); the next hour looks again.
    if (await heldByOtherGooglePass(ctx, workspace, 'backlinks', now)) return
    if (providersMode() === 'real' && !(await sessionStatus(ctx, now)).listening) {
      // Said once; a failure that kept Google's answer keeps it for when a session listens.
      if (view.kind === 'failed' && failedForNoSession(view.error)) return
      await storeBacklinkPassFailure(ctx, workspace._id, { error: NO_SESSION_REFUSAL, refused: false, requestId: null }, now)
      return
    }
    if (next.kind === 'search') {
      await startBacklinkPass(ctx, now)
      return
    }
    await ctx.db.patch(workspace._id, { backlinkPass: { kind: 'running', startedAt: now, requestId: next.requestId } })
    await ctx.scheduler.runAfter(0, internal.internal.backlinks.pass, { requestId: next.requestId })
  },
})

/** Starts a pass by hand (`npx convex run internal/backlinks:find`), as Find backlinks does. */
export const find = internalMutation({
  args: {},
  handler: async (ctx): Promise<Id<'requests'>> => startBacklinkPass(ctx, Date.now()),
})

/** The extension's search failed (incognito not allowed, Google's check): the pass waiting on it fails with the extension's words. */
export async function googleSearchFailed(ctx: MutationCtx, request: Doc<'requests'>, error: string, now: number): Promise<void> {
  const workspace = await requireWorkspace(ctx)
  const pass = workspace.backlinkPass
  if (pass?.kind !== 'running' || pass.requestId !== request._id) return
  // Google gave no answer to read again: a retry searches anew.
  await storeBacklinkPassFailure(ctx, workspace._id, { error, refused: true, requestId: null }, now)
}

/** What the pass reads before it starts: the sponsor, the results to read, and what stops it now. */
interface PassBrief {
  workspaceId: Id<'workspaces'>
  sponsor: BacklinkSponsor
  candidates: BacklinkCandidate[]
  unresolved: number
  searched: number
  stop: string | null
}

export const passBrief = internalQuery({
  args: { requestId: v.id('requests') },
  handler: async (ctx, args): Promise<PassBrief> => {
    const workspace = await requireWorkspace(ctx)
    const request = await ctx.db.get(args.requestId)
    if (request === null || request.ask.kind !== 'search_google' || request.status.kind !== 'answered')
      throw new Error(`request ${args.requestId} is no answered search of Google`)
    if (request.status.answer.kind !== 'search_google') throw new Error(`request ${args.requestId} was answered for another ask`)
    const { candidates, unresolved } = await candidatesOf(ctx, request.status.answer, request.ask.passOver, workspace.aiQuestions ?? [])
    const noSession = providersMode() === 'real' && !(await sessionStatus(ctx, Date.now())).listening
    return {
      workspaceId: workspace._id,
      sponsor: backlinkSponsor(workspace),
      candidates,
      unresolved,
      searched: request.ask.queries.length,
      stop: noSession ? NO_SESSION_REFUSAL : null,
    }
  },
})

/** The traffic ranks kept for these domains within TRAFFIC_RANK_KEPT_MS. */
export const keptRanks = internalQuery({
  args: { domains: v.array(v.string()), now: v.number() },
  handler: async (ctx, args): Promise<{ domain: string; rank: TrafficRank }[]> => {
    const kept: { domain: string; rank: TrafficRank }[] = []
    for (const domain of args.domains) {
      const row = await ctx.db
        .query('trafficRanks')
        .withIndex('by_domain', (q) => q.eq('domain', domain))
        .first()
      if (row !== null && row.checkedAt > args.now - TRAFFIC_RANK_KEPT_MS) kept.push({ domain, rank: row.rank })
    }
    return kept
  },
})

/** Keeps the ranks Tranco answered, in place of older ones; a rank it did not answer for is not kept. */
export const keepRanks = internalMutation({
  args: { ranks: v.array(v.object({ domain: v.string(), rank: trafficRankValidator })), now: v.number() },
  handler: async (ctx, args) => {
    for (const { domain, rank } of args.ranks) {
      if (rank.kind === 'unknown') continue
      const row = await ctx.db
        .query('trafficRanks')
        .withIndex('by_domain', (q) => q.eq('domain', domain))
        .first()
      if (row === null) await ctx.db.insert('trafficRanks', { domain, rank, checkedAt: args.now })
      else await ctx.db.patch(row._id, { rank, checkedAt: args.now })
    }
  },
})

export const store = internalMutation({
  args: { reads: v.array(resultReadValidator), searched: v.number(), unresolved: v.number() },
  handler: async (ctx, args) => {
    const workspace = await requireWorkspace(ctx)
    return storeBacklinkPass(ctx, workspace, args, { now: Date.now(), mock: providersMode() === 'mock' })
  },
})

export const storeFailure = internalMutation({
  args: { workspaceId: v.id('workspaces'), error: v.string(), refused: v.boolean(), requestId: v.id('requests') },
  handler: async (ctx, args) => storeBacklinkPassFailure(ctx, args.workspaceId, args, Date.now()),
})

/**
 * The pass heard from the extension's answer: says what it read and kept,
 * or why it failed, which it also keeps on the workspace. By hand,
 * `pages` reads fewer pages than a pass's most, and `dryRun` returns what it
 * read and would keep, keeping nothing (`npx convex run
 * internal/backlinks:pass '{"requestId": …, "pages": 5, "dryRun": true}'`).
 */
export const pass = internalAction({
  args: { requestId: v.id('requests'), pages: v.optional(v.number()), dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<{ read: number; kept: number } | { failed: string } | { dryRun: ResultRead[]; ms: number }> => {
    // Set first, so the asks that follow the reads still end within the action's time.
    const startedAt = Date.now()
    const asksBy = asksDeadline(startedAt)
    const brief: PassBrief = await ctx.runQuery(internal.internal.backlinks.passBrief, { requestId: args.requestId })
    const pages = Math.min(args.pages ?? BACKLINK_PAGES_PER_PASS, BACKLINK_PAGES_PER_PASS)
    // The Reddit threads Google showed are the listener's, read by the extension whether or not a session listens now (ADR 0018).
    if (args.dryRun !== true) await ctx.runMutation(internal.internal.rankedThreads.keep, { requestId: args.requestId })
    try {
      if (brief.stop !== null) throw refusal(brief.stop)
      const readers = backlinkReaders()
      const ranked = await rankedCandidates(ctx, brief, readers.rankDomain)
      const reads = await readAndKeep(ctx, brief, ranked, { readPage: readers.readPage, asksBy, pages })
      if (args.dryRun === true) return { dryRun: reads, ms: Date.now() - startedAt }
      return await ctx.runMutation(internal.internal.backlinks.store, { reads, searched: brief.searched, unresolved: brief.unresolved })
    } catch (error) {
      const failure = failureOf(error)
      if (args.dryRun === true) return { failed: failure.error }
      await ctx.runMutation(internal.internal.backlinks.storeFailure, {
        workspaceId: brief.workspaceId,
        ...failure,
        requestId: args.requestId,
      })
      return { failed: failure.error }
    }
  },
})

/**
 * The candidates with their domain's traffic rank, pages an AI Overview
 * cites first, then round-ups (a search naming a competitor), then in
 * decision 3's order (shared `byBacklinkPriority`).
 */
async function rankedCandidates(ctx: ActionCtx, { candidates, sponsor }: PassBrief, rankDomain: RankDomain): Promise<Ranked[]> {
  const ranked = await withTrafficRanks(ctx, candidates, rankDomain)
  // No page is read yet: its owner orders nothing here.
  return ranked.sort(byBacklinkPriority({ competitors: sponsor.competitors, affiliateProgram: false }))
}

/** A page that fits, with what keeping it reads: its reader's read and the kind of backlink it is. */
type Fit = { page: PageForAsk<Ranked>; answer: BacklinkPageRead; kind: BacklinkKind }

/**
 * The pages read in order, BACKLINK_PAGES_PER_ASK to an ask (internal
 * `readInBatches`), each kept or not by the rule (core `keepOf`), until
 * BACKLINKS_KEPT_PER_PASS are kept, BACKLINK_PAGES_PER_PASS were read, or
 * too little time is left for an ask.
 */
function readAndKeep(
  ctx: ActionCtx,
  brief: PassBrief,
  ranked: Ranked[],
  run: { readPage: ReadPage; asksBy: number; pages: number }
): Promise<ResultRead[]> {
  const classifier = classifierProvider(ctx, run.asksBy)
  return readInBatches(
    ranked,
    { ...run, perAsk: BACKLINK_PAGES_PER_ASK, atOnce: 1, kept: BACKLINKS_KEPT_PER_PASS },
    {
      unreadable: (candidate, why) => ({ ...resultOf(candidate), outcome: 'unreadable', why }),
      ask: (batch) => askAboutPages(classifier, brief.sponsor, batch),
      decide: (page, answer): PageDecision<ResultRead, Fit> => {
        const kept = keepOf(answer, sponsorOnPage(page.html, page.url, brief.sponsor))
        if (kept.outcome !== 'kept') return { kind: 'read', read: { ...resultOf(page.candidate), outcome: kept.outcome, why: kept.why } }
        return { kind: 'fits', fit: { page, answer, kind: kept.kind } }
      },
      choose: inOrderRead<Fit>,
      keep: (fit) => keptBacklink(fit, brief.sponsor, run.readPage),
    }
  )
}

/** A page that fits, kept as a backlink; passed over when its contact page says the site takes no submissions. */
async function keptBacklink({ page, answer, kind }: Fit, sponsor: BacklinkSponsor, readPage: ReadPage): Promise<PageKept<ResultRead>> {
  const made = await backlinkFromPage(page, answer, kind, sponsor, readPage)
  const result = resultOf(page.candidate)
  if (made.kind === 'closed') return { kind: 'read', read: { ...result, outcome: 'closed', why: made.why } }
  return { kind: 'kept', read: { ...result, outcome: 'kept', why: answer.why, backlink: made.backlink } }
}

function resultOf(candidate: Ranked): Pick<Infer<typeof resultReadValidator>, 'url' | 'host' | 'title'> {
  return { url: candidate.url, host: candidate.host, title: candidate.title }
}
