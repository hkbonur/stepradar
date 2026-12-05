import {
  BACKLINKS_KEPT_PER_PASS,
  BACKLINK_PAGES_PER_PASS,
  TRAFFIC_RANK_KEPT_MS,
  byBacklinkPriority,
  namesWord,
  registrableDomain,
  type ContactRoute,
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
  sponsorOnTheWeb,
  storeBacklinkPass,
  storeBacklinkPassFailure,
  type BacklinkCandidate,
  type ResultRead,
} from '../core/backlinks'
import { nextPass, passView } from '../core/backlinkList'
import { aiAnswerPassView } from '../core/aiAnswers'
import { prospectPassHolds, prospectPassOnGoogle } from '../core/prospects'
import { heldByOtherPass, passBusy } from '../core/googlePasses'
import { NO_SESSION_REFUSAL, asksDeadline, failedForNoSession, sessionStatus } from '../core/model'
import { askExtensionForWorkspace } from '../core/requests'
import { requireWorkspace } from '../core/workspace'
import { providersMode } from '../lib/env'
import { failureOf, refusal } from '../lib/errors'
import { resultReadValidator, trafficRankValidator } from '../lib/validators'
import { backlinkReaders, type ReadPage } from '../providers/backlinks'
import { mockGoogleAnswer } from '../providers/backlinks/mock'
import { contactPagesOf, contactRoutesOn, sameRoute, saysNoSubmissions, sponsorOnPage } from '../providers/backlinks/pageFacts'
import { classifierProvider } from '../providers/classifier'
import { BACKLINK_PAGES_PER_ASK } from '../providers/classifier/backlinks'
import { pageText, pageTitle } from '../providers/site/http'

/**
 * A backlink pass (core/backlinks.ts, ADR 0014): asked of the extension as
 * one `search_google` request, then heard here once it answers: each new
 * domain's traffic rank, the new pages read politely in decision 3's order,
 * read by the session a few at a time, and kept by the rule until five are,
 * or BACKLINK_PAGES_PER_PASS were read. What is left stays unremembered, for
 * the next pass. A pass that fails says why on the workspace.
 */

/** How much of the action's time an ask of the session needs before it starts; past it the pass keeps what it read. */
const ASK_ROOM_MS = 2 * 60_000

/**
 * Starts a backlink pass: the searches asked longest ago, stamped as asked
 * now, and the extension asked to search Google, whose answer the pass is
 * heard from. Refused without searches, while no session listens (the pass
 * asks it), and while a pass, or an AI answer pass, waits on Google.
 */
export async function startBacklinkPass(ctx: MutationCtx, now: number): Promise<Id<'requests'>> {
  const workspace = await requireWorkspace(ctx)
  if (passBusy(await passView(ctx, workspace, now))) throw refusal('A backlink pass is already running.')
  // Both read Google from the operator's address (ADR 0015, decision 4).
  if ((await aiAnswerPassView(ctx, workspace, now)).kind === 'waiting')
    throw refusal('The AI answer pass is reading Google now. Find backlinks once it is done.')
  if (await prospectPassOnGoogle(ctx, workspace._id, now))
    throw refusal('A prospect pass is reading Google now. Find backlinks once it is done.')
  const ask = await googleAsk(ctx, workspace, now)
  if (ask.queries.length === 0) throw refusal('Save some backlink searches first, on the Backlinks page.')
  if (providersMode() === 'real' && !(await sessionStatus(ctx, now)).listening) throw refusal(NO_SESSION_REFUSAL)
  const mock = providersMode() === 'mock'
  // In mock mode the mock's results stand in for the extension's search, answered at once.
  const requestId = mock
    ? await ctx.db.insert('requests', {
        ask: { kind: 'search_google', ...ask },
        status: { kind: 'answered', at: now, answer: mockGoogleAnswer(ask.queries) },
        createdAt: now,
      })
    : await askExtensionForWorkspace(ctx, { kind: 'search_google', ...ask }, now)
  await ctx.db.patch(workspace._id, {
    backlinkSearchesAsked: searchesAskedAfter(workspace, ask.queries, now),
    backlinkPass: { kind: 'running', startedAt: now, requestId },
  })
  if (mock) await ctx.scheduler.runAfter(0, internal.internal.backlinks.pass, { requestId })
  return requestId
}

/**
 * The weekly pass (crons.ts), each hour: once a pass is due (core
 * `nextPass`) and the workspace has searches, it searches Google, or reads
 * again the answer a pass failed reading for want of a session. While no
 * session listens it starts nothing and keeps that as the pass's failure,
 * which the inbox's session blocker reads; a cron refuses nothing. It waits
 * while an AI answer pass reads Google, or ran within GOOGLE_PASS_GAP_MS.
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
    // Never beside an AI answer pass, which reads Google too (ADR 0015, decision 4); the next hour looks again.
    if (heldByOtherPass(await aiAnswerPassView(ctx, workspace, now), now) !== null) return
    if (await prospectPassHolds(ctx, workspace._id, now)) return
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
  sponsor: { name: string; pitch: string; domains: string[]; competitors: string[]; searchTerms: string[] }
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
      sponsor: {
        ...sponsorOnTheWeb(workspace),
        pitch: workspace.sponsorPitch,
        competitors: workspace.sponsorProfile.competitors,
        searchTerms: workspace.sponsorProfile.searchTerms,
      },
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

type Ranked = BacklinkCandidate & { domain: string; trafficRank: TrafficRank }

/**
 * The candidates with their domain's traffic rank, kept or asked of Tranco
 * now, pages an AI Overview cites first, then round-ups (a search naming a
 * competitor), then in decision 3's order (shared `byBacklinkPriority`).
 */
async function rankedCandidates(
  ctx: ActionCtx,
  { candidates, sponsor }: PassBrief,
  rankDomain: ReturnType<typeof backlinkReaders>['rankDomain']
): Promise<Ranked[]> {
  const now = Date.now()
  const domains = [...new Set(candidates.map(({ host }) => registrableDomain(host)))]
  const ranks = new Map(
    (await ctx.runQuery(internal.internal.backlinks.keptRanks, { domains, now })).map(({ domain, rank }) => [domain, rank])
  )
  const asked: { domain: string; rank: TrafficRank }[] = []
  for (const domain of domains.filter((domain) => !ranks.has(domain))) {
    const rank = await rankDomain(domain)
    asked.push({ domain, rank })
    ranks.set(domain, rank)
  }
  await ctx.runMutation(internal.internal.backlinks.keepRanks, { ranks: asked, now })
  return (
    candidates
      .map((candidate) => {
        const domain = registrableDomain(candidate.host)
        const trafficRank = ranks.get(domain)
        if (trafficRank === undefined) throw new Error(`no traffic rank for ${domain}`)
        return { ...candidate, domain, trafficRank }
      })
      // No page is read yet: its owner orders nothing here.
      .sort(byBacklinkPriority({ competitors: sponsor.competitors, affiliateProgram: false }))
  )
}

/** A page read whole for the session, with the candidate it was found as. */
interface PageForAsk {
  candidate: Ranked
  url: string
  html: string
}

/**
 * The pages read in order, BACKLINK_PAGES_PER_ASK to an ask, and each kept
 * or not by the rule (core `keepOf`), until BACKLINKS_KEPT_PER_PASS are kept,
 * BACKLINK_PAGES_PER_PASS were read, or too little time is left for an ask.
 * One backlink per domain a pass: a second page of a kept domain is left
 * unremembered, and the next pass passes over its domain.
 */
async function readAndKeep(
  ctx: ActionCtx,
  brief: PassBrief,
  ranked: Ranked[],
  run: { readPage: ReadPage; asksBy: number; pages: number }
): Promise<ResultRead[]> {
  const { readPage, asksBy } = run
  const reads: ResultRead[] = []
  const keptDomains = new Set<string>()
  const queue = [...ranked]
  let pagesRead = 0
  while (queue.length > 0 && keptDomains.size < BACKLINKS_KEPT_PER_PASS && pagesRead < run.pages) {
    const batch: PageForAsk[] = []
    while (batch.length < BACKLINK_PAGES_PER_ASK && pagesRead < run.pages) {
      const candidate = queue.shift()
      if (candidate === undefined) break
      if (keptDomains.has(candidate.domain)) continue
      pagesRead += 1
      const page = await readPage(candidate.url)
      // A page not read for now is left unremembered, for the next pass.
      if (page.kind === 'not_now') continue
      if (page.kind === 'unreadable') reads.push({ ...resultOf(candidate), outcome: 'unreadable', why: `Not read: ${page.why}.` })
      else batch.push({ candidate, url: page.url, html: page.html })
    }
    if (batch.length === 0) break
    if (asksBy - Date.now() < ASK_ROOM_MS) break
    const answers = await classifierProvider(ctx, asksBy).readBacklinks({
      sponsorName: brief.sponsor.name,
      sponsorPitch: brief.sponsor.pitch,
      competitors: brief.sponsor.competitors,
      searchTerms: brief.sponsor.searchTerms,
      pages: batch.map(({ url, html }) => ({ url, text: pageText(html) })),
    })
    for (const [index, page] of batch.entries()) {
      const answer = answers[index]
      if (answer === undefined) throw new Error(`The session's read of ${page.url} is missing`)
      const kept = keepOf(answer, sponsorOnPage(page.html, page.url, brief.sponsor))
      if (kept.outcome !== 'kept') {
        reads.push({ ...resultOf(page.candidate), outcome: kept.outcome, why: kept.why })
        continue
      }
      if (keptDomains.has(page.candidate.domain) || keptDomains.size === BACKLINKS_KEPT_PER_PASS) continue
      const contact = await contactOf(page, readPage)
      if (contact.closed) {
        reads.push({
          ...resultOf(page.candidate),
          outcome: 'closed',
          why: 'Its contact page says the site takes no submissions or link requests.',
        })
        continue
      }
      keptDomains.add(page.candidate.domain)
      const { candidate } = page
      const text = pageText(page.html)
      reads.push({
        ...resultOf(candidate),
        outcome: 'kept',
        why: answer.why,
        backlink: {
          url: page.url,
          // A cited page's label in the AI Overview may be its site's name or a quote: its own title names it better.
          title: (candidate.google.aiOverview === true && pageTitle(page.html)) || candidate.title,
          host: new URL(page.url).hostname.toLowerCase(),
          domain: candidate.domain,
          google: candidate.google,
          trafficRank: candidate.trafficRank,
          kind: kept.kind,
          fit: answer.fit,
          why: answer.why,
          where: answer.where,
          competitorsNamed: answer.competitorsNamed,
          competitorsOnPage: brief.sponsor.competitors.filter((competitor) => namesWord(text, competitor, true)),
          namesSponsor: kept.kind === 'mention',
          updated: answer.updated,
          earnsCommissions: answer.earnsCommissions,
          independent: answer.ownerSells === 'nothing',
          selfServe: answer.selfServe,
          contacts: contact.routes,
        },
      })
    }
  }
  return reads
}

function resultOf(candidate: Ranked): Pick<Infer<typeof resultReadValidator>, 'url' | 'host' | 'title'> {
  return { url: candidate.url, host: candidate.host, title: candidate.title }
}

/**
 * How a kept page's site says it can be reached: what the page itself
 * publishes, then each of up to three of its own pages about contact,
 * writing for it, submitting to it, advertising or about, read politely.
 * One of those that says the site takes no submissions closes it.
 */
async function contactOf(page: PageForAsk, readPage: ReadPage): Promise<{ routes: ContactRoute[]; closed: boolean }> {
  // A form on the page itself is a comment form at best: only an address it publishes counts there.
  const routes: ContactRoute[] = contactRoutesOn(page.html, page.url).filter((route) => route.kind === 'email')
  for (const linked of contactPagesOf(page.html, page.url)) {
    const read = await readPage(linked.url)
    if (read.kind !== 'read') continue
    if (saysNoSubmissions(pageText(read.html))) return { routes: [], closed: true }
    routes.push({ kind: 'page', url: linked.url, label: linked.label })
    for (const route of contactRoutesOn(read.html, read.url)) if (!routes.some((other) => sameRoute(other, route))) routes.push(route)
  }
  return { routes, closed: false }
}
