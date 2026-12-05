import { PROSPECTS_KEPT_PER_PASS, PROSPECT_PAGES_PER_PASS, addressesIn } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx } from '../_generated/server'
import { aiAnswerPassView } from '../core/aiAnswers'
import { passView } from '../core/backlinkList'
import { heldByOtherPass } from '../core/googlePasses'
import { NO_SESSION_REFUSAL, asksDeadline, failedForNoSession, sessionStatus } from '../core/model'
import {
  contactFrom,
  keepProspectOf,
  prospectCandidatesOf,
  prospectGoogleAsk,
  prospectPassBusy,
  segmentBriefOf,
  segmentDue,
  segmentOf,
  storeProspectPass,
  storeProspectPassFailure,
  type ProspectCandidate,
  type ProspectRead,
} from '../core/prospects'
import { askExtensionForWorkspace } from '../core/requests'
import { requireWorkspace } from '../core/workspace'
import { providersMode } from '../lib/env'
import { failureOf, refusal } from '../lib/errors'
import { prospectReadValidator } from '../lib/validators'
import { backlinkReaders, type ReadPage } from '../providers/backlinks'
import { mockGoogleAnswer } from '../providers/backlinks/mock'
import { PROSPECT_CONTACT_PAGES, contactPagesOf, contactRoutesOn } from '../providers/backlinks/pageFacts'
import { PROSPECT_PAGES_PER_ASK, prospectProvider, type SegmentBrief } from '../providers/prospects'
import { pageText, pageTitle } from '../providers/site/http'

/**
 * A prospect pass (core/prospects.ts, ADR 0020): asked of the extension as
 * one `search_google` request for one segment, in its language and
 * country, then heard here once it answers: the new pages read politely,
 * the best placed first, read by the session a few at a time, and kept by
 * fit until five are, or PROSPECT_PAGES_PER_PASS were read; each kept one's
 * contact read from its own pages and picked by the session. A pass that
 * fails says why on its segment.
 */

/** How much of the action's time an ask of the session needs before it starts; past it the pass keeps what it read. */
const ASK_ROOM_MS = 2 * 60_000

/**
 * Starts a prospect pass for a segment: its searches asked of the extension
 * now. Refused while a prospect pass, a backlink pass or an AI answer pass
 * waits on Google (ADR 0015, decision 4), and while no session listens.
 */
export async function startProspectPass(ctx: MutationCtx, segmentId: Id<'segments'>, now: number): Promise<Id<'requests'>> {
  const workspace = await requireWorkspace(ctx)
  const segment = await segmentOf(ctx, segmentId)
  if (await prospectPassBusy(ctx, workspace._id, now)) throw refusal('A prospect pass is already running.')
  if ((await passView(ctx, workspace, now)).kind === 'waiting')
    throw refusal('The backlink pass is reading Google now. Find prospects once it is done.')
  if ((await aiAnswerPassView(ctx, workspace, now)).kind === 'waiting')
    throw refusal('The AI answer pass is reading Google now. Find prospects once it is done.')
  if (providersMode() === 'real' && !(await sessionStatus(ctx, now)).listening) throw refusal(NO_SESSION_REFUSAL)
  const ask = await prospectGoogleAsk(ctx, workspace, segment, now)
  const mock = providersMode() === 'mock'
  // In mock mode the mock's results stand in for the extension's search, answered at once.
  const requestId = mock
    ? await ctx.db.insert('requests', {
        ask: { kind: 'search_google', ...ask },
        status: { kind: 'answered', at: now, answer: mockGoogleAnswer(ask.queries) },
        createdAt: now,
      })
    : await askExtensionForWorkspace(ctx, { kind: 'search_google', ...ask }, now)
  await ctx.db.patch(segment._id, { pass: { kind: 'running', startedAt: now, requestId } })
  if (mock) await ctx.scheduler.runAfter(0, internal.internal.prospects.pass, { requestId })
  return requestId
}

/**
 * The weekly pass (crons.ts), each hour: the segment read longest ago whose
 * pass is due searches Google, or reads again the answer a pass failed
 * reading for want of a session. It waits while another pass reads Google
 * or ran within GOOGLE_PASS_GAP_MS, and while no session listens it keeps
 * that as the segment's failure, said once.
 */
export const weekly = internalMutation({
  args: {},
  handler: async (ctx) => {
    const workspace = await ctx.db.query('workspaces').first()
    if (workspace === null) return
    const now = Date.now()
    if (await prospectPassBusy(ctx, workspace._id, now)) return
    const due = await segmentDue(ctx, workspace._id, now)
    if (due === null) return
    if (heldByOtherPass(await passView(ctx, workspace, now), now) !== null) return
    if (heldByOtherPass(await aiAnswerPassView(ctx, workspace, now), now) !== null) return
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

/** The segment whose pass waits on this request, if any. */
async function segmentWaitingOn(ctx: MutationCtx, requestId: Id<'requests'>): Promise<Doc<'segments'> | null> {
  const workspace = await requireWorkspace(ctx)
  const segments = await ctx.db
    .query('segments')
    .withIndex('by_workspace', (q) => q.eq('workspaceId', workspace._id))
    .collect()
  return segments.find((segment) => segment.pass?.kind === 'running' && segment.pass.requestId === requestId) ?? null
}

/** The extension's search failed: the segment's pass waiting on it fails with the extension's words. */
export async function prospectSearchFailed(ctx: MutationCtx, request: Doc<'requests'>, error: string, now: number): Promise<void> {
  const segment = await segmentWaitingOn(ctx, request._id)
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
    const segments = await ctx.db
      .query('segments')
      .withIndex('by_workspace', (q) => q.eq('workspaceId', workspace._id))
      .collect()
    const segment = segments.find((one) => one.pass?.kind === 'running' && one.pass.requestId === args.requestId)
    if (segment === undefined) throw new Error(`no segment's pass waits on request ${args.requestId}`)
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

interface PageForAsk {
  candidate: ProspectCandidate
  url: string
  html: string
}

/**
 * The pages read in order, PROSPECT_PAGES_PER_ASK to an ask, each kept or
 * not by fit (core `keepProspectOf`), until PROSPECTS_KEPT_PER_PASS are
 * kept, PROSPECT_PAGES_PER_PASS were read, or too little time is left for
 * an ask. One prospect per domain a pass.
 */
async function readAndKeep(
  ctx: ActionCtx,
  brief: PassBrief,
  run: { readPage: ReadPage; asksBy: number; pages: number }
): Promise<ProspectRead[]> {
  const { readPage, asksBy } = run
  const provider = prospectProvider(ctx, asksBy)
  const reads: ProspectRead[] = []
  const keptDomains = new Set<string>()
  const queue = [...brief.candidates]
  let pagesRead = 0
  while (queue.length > 0 && keptDomains.size < PROSPECTS_KEPT_PER_PASS && pagesRead < run.pages) {
    const batch: PageForAsk[] = []
    while (batch.length < PROSPECT_PAGES_PER_ASK && pagesRead < run.pages) {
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
    const answers = await provider.readPages({
      sponsorName: brief.sponsor.name,
      sponsorPitch: brief.sponsor.pitch,
      competitors: brief.sponsor.competitors,
      segment: brief.segment,
      pages: batch.map(({ url, html }) => ({ url, text: pageText(html) })),
    })
    for (const [index, page] of batch.entries()) {
      const answer = answers[index]
      if (answer === undefined) throw new Error(`The session's read of ${page.url} is missing`)
      const kept = keepProspectOf(answer)
      if (kept.outcome !== 'kept') {
        reads.push({ ...resultOf(page.candidate), outcome: kept.outcome, why: kept.why })
        continue
      }
      if (keptDomains.has(page.candidate.domain) || keptDomains.size === PROSPECTS_KEPT_PER_PASS) continue
      if (asksBy - Date.now() < ASK_ROOM_MS) break
      const contact = await contactOf(page, answer.name, brief, { readPage, pick: provider.pickContact })
      if (contact === null) {
        reads.push({ ...resultOf(page.candidate), outcome: 'no_contact', why: `${answer.name} publishes no address and no contact form.` })
        continue
      }
      keptDomains.add(page.candidate.domain)
      const { candidate } = page
      reads.push({
        ...resultOf(candidate),
        outcome: 'kept',
        why: answer.why,
        prospect: {
          url: page.url,
          title: pageTitle(page.html) || candidate.title,
          host: new URL(page.url).hostname.toLowerCase(),
          domain: candidate.domain,
          google: candidate.google,
          name: answer.name,
          does: answer.does,
          fit: answer.fit,
          why: answer.why,
          contact,
        },
      })
    }
  }
  return reads
}

function resultOf(candidate: ProspectCandidate): { url: string; host: string; title: string } {
  return { url: candidate.url, host: candidate.host, title: candidate.title }
}

/**
 * Who a kept organization's email goes to (ADR 0020, decision 5): every
 * address its page and up to three of its contact, staff, about or legal
 * pages publish, in a `mailto:` link or written out, and the forms they
 * hold; the session picks the person whose role fits, and code keeps only
 * a published address (core `contactFrom`).
 */
async function contactOf(
  page: PageForAsk,
  organization: string,
  brief: PassBrief,
  run: { readPage: ReadPage; pick: ReturnType<typeof prospectProvider>['pickContact'] }
) {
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
  if (published.length === 0) return contactFrom({ person: null, general: null }, published, forms)
  const pick = await run.pick({
    sponsorName: brief.sponsor.name,
    segment: brief.segment,
    organization,
    pages: pages.map(({ url, html }) => ({ url, text: pageText(html) })),
    addresses: published.map(({ address }) => address),
  })
  return contactFrom(pick, published, forms)
}
