import { PROSPECTS_KEPT_PER_PASS, PROSPECT_PAGES_PER_PASS, addressesIn } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx } from '../_generated/server'
import { heldByOtherGooglePass, refuseBesideOtherGooglePass } from '../core/googleTurns'
import { askGoogle, hasAskRoom, readInBatches, type PageDecision, type PageForAsk, type PageKept } from './googlePass'
import { NO_SESSION_REFUSAL, asksDeadline, failedForNoSession, sessionStatus } from '../core/model'
import {
  contactFrom,
  keepJudgedOf,
  keepProspectOf,
  prospectCandidatesOf,
  prospectGoogleAsk,
  prospectPassBusy,
  segmentBriefOf,
  segmentDue,
  segmentOf,
  segmentWaitingOn,
  storeProspectPass,
  storeProspectPassFailure,
  type ProspectCandidate,
  type ProspectRead,
} from '../core/prospects'
import { researchDueByItself } from '../core/segmentResearch'
import { requireWorkspace } from '../core/workspace'
import { providersMode } from '../lib/env'
import { failureOf, refusal } from '../lib/errors'
import { prospectReadValidator } from '../lib/validators'
import { backlinkReaders, type ReadPage } from '../providers/backlinks'
import { PROSPECT_CONTACT_PAGES, contactPagesOf, contactRoutesOn } from '../providers/backlinks/pageFacts'
import {
  PROSPECT_PAGES_PER_ASK,
  prospectProvider,
  type ProspectPageRead,
  type ProspectProvider,
  type ProspectVerdict,
  type SegmentBrief,
} from '../providers/prospects'
import { pageText, pageTitle } from '../providers/site/http'
import { startSegmentResearch } from './segmentResearch'

/**
 * A prospect pass (core/prospects.ts, ADR 0020, ADR 0021): asked of the
 * extension as one `search_google` request for one segment, in its
 * language and country, then heard here once it answers: the new pages
 * read politely, the best placed first and PROSPECT_PAGES_PER_PASS at
 * most, read by PROSPECT_READERS_AT_ONCE readers at once, the ones that
 * fit judged together, and the five with the highest fit kept, each with
 * the people its own pages publish. A pass that fails says why on its
 * segment.
 */

/** How many asks of the session a pass makes at once (ADR 0021, decision 5): with PROSPECT_PAGES_PER_ASK pages each, a pass's pages in one round. */
const PROSPECT_READERS_AT_ONCE = 4

/**
 * Starts a prospect pass for a segment: its searches asked of the extension
 * now. Refused while a prospect pass runs, while another pass waits on
 * Google (core/googleTurns.ts), and while no session listens.
 */
export async function startProspectPass(ctx: MutationCtx, segmentId: Id<'segments'>, now: number): Promise<Id<'requests'>> {
  const workspace = await requireWorkspace(ctx)
  const segment = await segmentOf(ctx, segmentId)
  if (await prospectPassBusy(ctx, workspace._id, now)) throw refusal('A prospect pass is already running.')
  await refuseBesideOtherGooglePass(ctx, workspace, 'prospects', now, 'Find prospects once it is done.')
  if (providersMode() === 'real' && !(await sessionStatus(ctx, now)).listening) throw refusal(NO_SESSION_REFUSAL)
  const { requestId, answered } = await askGoogle(ctx, await prospectGoogleAsk(ctx, workspace, segment, now), now)
  await ctx.db.patch(segment._id, { pass: { kind: 'running', startedAt: now, requestId } })
  if (answered) await ctx.scheduler.runAfter(0, internal.internal.prospects.pass, { requestId })
  return requestId
}

/**
 * The weekly pass (crons.ts), each hour: the segment read longest ago whose
 * pass is due searches Google, or reads again the answer a pass failed
 * reading for want of a session. It waits while another pass reads Google
 * or ran within GOOGLE_PASS_GAP_MS, and while no session listens it keeps
 * that as the segment's failure, said once. A workspace that keeps no
 * segment and never researched any has its first research start here once
 * a session listens (ADR 0021, decision 2).
 */
export const weekly = internalMutation({
  args: {},
  handler: async (ctx) => {
    const workspace = await ctx.db.query('workspaces').first()
    if (workspace === null) return
    const now = Date.now()
    if (await researchDueByItself(ctx, workspace)) {
      if (providersMode() === 'mock' || (await sessionStatus(ctx, now)).listening) await startSegmentResearch(ctx, workspace, now)
      return
    }
    if (await prospectPassBusy(ctx, workspace._id, now)) return
    const due = await segmentDue(ctx, workspace._id, now)
    if (due === null) return
    if (await heldByOtherGooglePass(ctx, workspace, 'prospects', now)) return
    if (providersMode() === 'real' && !(await sessionStatus(ctx, now)).listening) {
      if (due.view.kind === 'failed' && failedForNoSession(due.view.error)) return
      await storeProspectPassFailure(ctx, due.segment._id, { error: NO_SESSION_REFUSAL, refused: false, requestId: null }, now)
      return
    }
    if (due.next.kind === 'search') {
      await startProspectPass(ctx, due.segment._id, now)
      return
    }
    await ctx.db.patch(due.segment._id, { pass: { kind: 'running', startedAt: now, requestId: due.next.requestId } })
    await ctx.scheduler.runAfter(0, internal.internal.prospects.pass, { requestId: due.next.requestId })
  },
})

/** Starts a pass by hand for a segment (`npx convex run internal/prospects:find '{"segmentId": …}'`), as Find prospects does. */
export const find = internalMutation({
  args: { segmentId: v.id('segments') },
  handler: async (ctx, args): Promise<Id<'requests'>> => startProspectPass(ctx, args.segmentId, Date.now()),
})

/** The extension's search failed: the segment's pass waiting on it fails with the extension's words. */
export async function prospectSearchFailed(ctx: MutationCtx, request: Doc<'requests'>, error: string, now: number): Promise<void> {
  const segment = await segmentWaitingOn(ctx, (await requireWorkspace(ctx))._id, request._id)
  if (segment === null) return
  // Google gave no answer to read again: a retry searches anew.
  await storeProspectPassFailure(ctx, segment._id, { error, refused: true, requestId: null }, now)
}

/** What the pass reads before it starts: the segment, the sponsor, the results to read, and what stops it now. */
interface PassBrief {
  segmentId: Id<'segments'>
  segment: SegmentBrief
  sponsor: { name: string; pitch: string; competitors: string[] }
  candidates: ProspectCandidate[]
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
    const segment = await segmentWaitingOn(ctx, workspace._id, args.requestId)
    if (segment === null) throw new Error(`no segment's pass waits on request ${args.requestId}`)
    const { candidates, unresolved } = await prospectCandidatesOf(ctx, request.status.answer, request.ask.passOver)
    const noSession = providersMode() === 'real' && !(await sessionStatus(ctx, Date.now())).listening
    return {
      segmentId: segment._id,
      segment: segmentBriefOf(segment),
      sponsor: { name: workspace.sponsorName, pitch: workspace.sponsorPitch, competitors: workspace.sponsorProfile.competitors },
      candidates,
      unresolved,
      searched: request.ask.queries.length,
      stop: noSession ? NO_SESSION_REFUSAL : null,
    }
  },
})

export const store = internalMutation({
  args: { segmentId: v.id('segments'), reads: v.array(prospectReadValidator), searched: v.number(), unresolved: v.number() },
  handler: async (ctx, args) => {
    const segment = await segmentOf(ctx, args.segmentId)
    return storeProspectPass(ctx, segment, args, { now: Date.now(), mock: providersMode() === 'mock' })
  },
})

export const storeFailure = internalMutation({
  args: { segmentId: v.id('segments'), error: v.string(), refused: v.boolean(), requestId: v.id('requests') },
  handler: async (ctx, args) => storeProspectPassFailure(ctx, args.segmentId, args, Date.now()),
})

/**
 * The pass heard from the extension's answer. By hand, `pages` reads fewer
 * pages than a pass's most, and `dryRun` returns what it read and would
 * keep, keeping nothing.
 */
export const pass = internalAction({
  args: { requestId: v.id('requests'), pages: v.optional(v.number()), dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<{ read: number; kept: number } | { failed: string } | { dryRun: ProspectRead[]; ms: number }> => {
    const startedAt = Date.now()
    const asksBy = asksDeadline(startedAt)
    const brief: PassBrief = await ctx.runQuery(internal.internal.prospects.passBrief, { requestId: args.requestId })
    const pages = Math.min(args.pages ?? PROSPECT_PAGES_PER_PASS, PROSPECT_PAGES_PER_PASS)
    try {
      if (brief.stop !== null) throw refusal(brief.stop)
      const reads = await readAndKeep(ctx, brief, { readPage: backlinkReaders().readPage, asksBy, pages })
      if (args.dryRun === true) return { dryRun: reads, ms: Date.now() - startedAt }
      return await ctx.runMutation(internal.internal.prospects.store, {
        segmentId: brief.segmentId,
        reads,
        searched: brief.searched,
        unresolved: brief.unresolved,
      })
    } catch (error) {
      const failure = failureOf(error)
      if (args.dryRun === true) return { failed: failure.error }
      await ctx.runMutation(internal.internal.prospects.storeFailure, { segmentId: brief.segmentId, ...failure, requestId: args.requestId })
      return { failed: failure.error }
    }
  },
})

/** A page that fits by its reader's read, and once the judge kept it, with the judge's verdict. */
type Fit = { page: PageForAsk<ProspectCandidate>; read: ProspectPageRead }
type Judged = Fit & { verdict: ProspectVerdict }

/**
 * The pages read in one round, PROSPECT_PAGES_PER_ASK to a reader and every
 * reader at once (internal `readInBatches`), each fitting or not by its
 * read (core `keepProspectOf`); the ones that fit judged together
 * (`judged`), and kept by the judge's fit, the highest first, until
 * PROSPECTS_KEPT_PER_PASS are.
 */
function readAndKeep(
  ctx: ActionCtx,
  brief: PassBrief,
  run: { readPage: ReadPage; asksBy: number; pages: number }
): Promise<ProspectRead[]> {
  const provider = prospectProvider(ctx, run.asksBy)
  const sponsor = { sponsorName: brief.sponsor.name, sponsorPitch: brief.sponsor.pitch }
  return readInBatches(
    brief.candidates,
    { ...run, perAsk: PROSPECT_PAGES_PER_ASK, atOnce: PROSPECT_READERS_AT_ONCE, kept: PROSPECTS_KEPT_PER_PASS },
    {
      unreadable: (candidate, why) => ({ ...resultOf(candidate), outcome: 'unreadable', why }),
      ask: (batch) =>
        provider.readPages({
          ...sponsor,
          competitors: brief.sponsor.competitors,
          segment: brief.segment,
          pages: batch.map(({ url, html }) => ({ url, text: pageText(html) })),
        }),
      decide: (page, read): PageDecision<ProspectRead, Fit> => {
        const kept = keepProspectOf(read, pageText(page.html))
        if (kept.outcome !== 'kept') return { kind: 'read', read: { ...resultOf(page.candidate), outcome: kept.outcome, why: kept.why } }
        return { kind: 'fits', fit: { page, read } }
      },
      choose: (fits) => judged(fits, { ...sponsor, segment: brief.segment }, { asksBy: run.asksBy, judge: provider.judgeProspects }),
      keep: (fit) => keptProspect(fit, brief, { ...run, readPeople: provider.readPeople }),
    }
  )
}

/**
 * The pages that fit as the judge read them together (ADR 0021, decision
 * 5): the ones it keeps, the highest fit first and Google's order between
 * equals, and the ones it judged out, remembered with why. With too little
 * time left to ask, none is kept or remembered, and the next pass reads
 * them again.
 */
async function judged(
  fits: Fit[],
  about: Pick<Parameters<ProspectProvider['judgeProspects']>[0], 'sponsorName' | 'sponsorPitch' | 'segment'>,
  run: { asksBy: number; judge: ProspectProvider['judgeProspects'] }
): Promise<PageDecision<ProspectRead, Judged>[]> {
  if (!hasAskRoom(run.asksBy)) return []
  const verdicts = await run.judge({
    ...about,
    organizations: fits.map(({ page, read }) => ({
      url: page.url,
      name: read.name,
      does: read.does,
      why: read.why,
      evidence: read.evidence,
      text: pageText(page.html),
    })),
  })
  const decisions = fits.map((fit, index): PageDecision<ProspectRead, Judged> => {
    const verdict = verdicts[index]
    if (verdict === undefined) throw new Error(`The judge's read of ${fit.page.url} is missing`)
    const kept = keepJudgedOf(verdict)
    if (kept.outcome !== 'kept') return { kind: 'read', read: { ...resultOf(fit.page.candidate), outcome: kept.outcome, why: kept.why } }
    return { kind: 'fits', fit: { ...fit, verdict } }
  })
  const fitOf = (decision: PageDecision<ProspectRead, Judged>) => (decision.kind === 'fits' ? decision.fit.verdict.fit : -1)
  return decisions.sort((a, b) => fitOf(b) - fitOf(a))
}

/**
 * A page the judge kept, kept as a prospect with who to write to; passed
 * over when its site publishes no way to write to it, and left for the next
 * pass when too little time is left to ask the session who it is.
 */
async function keptProspect(
  fit: Judged,
  brief: PassBrief,
  run: { readPage: ReadPage; asksBy: number; readPeople: ProspectProvider['readPeople'] }
): Promise<PageKept<ProspectRead>> {
  if (!hasAskRoom(run.asksBy)) return { kind: 'later' }
  const { page, read, verdict } = fit
  const { candidate } = page
  const reach = await reachOf(page, read.name, brief, run)
  if (reach === null)
    return {
      kind: 'read',
      read: { ...resultOf(candidate), outcome: 'no_contact', why: `${read.name} publishes no address and no contact form.` },
    }
  return {
    kind: 'kept',
    read: {
      ...resultOf(candidate),
      outcome: 'kept',
      why: verdict.why,
      prospect: {
        url: page.url,
        title: pageTitle(page.html) || candidate.title,
        host: new URL(page.url).hostname.toLowerCase(),
        domain: candidate.domain,
        google: candidate.google,
        name: read.name,
        does: read.does,
        fit: verdict.fit,
        why: verdict.why,
        evidence: read.evidence.trim(),
        approach: verdict.approach,
        ...reach,
      },
    },
  }
}

function resultOf(candidate: ProspectCandidate): { url: string; host: string; title: string } {
  return { url: candidate.url, host: candidate.host, title: candidate.title }
}

/**
 * Who a kept organization's email goes to, and its people (ADR 0020,
 * decision 5; ADR 0021, decision 6): every address its page and up to three
 * of its contact, staff, about or legal pages publish, in a `mailto:` link
 * or written out, and the forms they hold; the session reads the people
 * whose role fits, and code keeps only a published address (core
 * `contactFrom`).
 */
async function reachOf(
  page: PageForAsk<ProspectCandidate>,
  organization: string,
  brief: PassBrief,
  run: { readPage: ReadPage; readPeople: ProspectProvider['readPeople'] }
): Promise<ReturnType<typeof contactFrom>> {
  const pages: { url: string; html: string }[] = [{ url: page.url, html: page.html }]
  for (const linked of contactPagesOf(page.html, page.url, PROSPECT_CONTACT_PAGES)) {
    const read = await run.readPage(linked.url)
    if (read.kind === 'read') pages.push({ url: read.url, html: read.html })
  }
  const published: { address: string; foundOn: string }[] = []
  const forms: string[] = []
  for (const { url, html } of pages) {
    const routes = contactRoutesOn(html, url)
    const written = addressesIn(pageText(html)).map((address) => ({ address, foundOn: url }))
    const mailto = routes.flatMap((route) => (route.kind === 'email' ? [{ address: route.address, foundOn: route.foundOn }] : []))
    for (const entry of [...mailto, ...written]) if (!published.some((known) => known.address === entry.address)) published.push(entry)
    for (const route of routes) if (route.kind === 'form' && url !== page.url) forms.push(route.url)
  }
  if (published.length === 0) return contactFrom({ people: [], general: null }, published, forms)
  const people = await run.readPeople({
    sponsorName: brief.sponsor.name,
    segment: brief.segment,
    organization,
    pages: pages.map(({ url, html }) => ({ url, text: pageText(html) })),
    addresses: published.map(({ address }) => address),
  })
  return contactFrom(people, published, forms)
}
