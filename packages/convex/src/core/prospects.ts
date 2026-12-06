import {
  BACKLINK_RESULTS_KEPT_MS,
  PROSPECT_EVIDENCE_LIMITS,
  PROSPECT_FIT_MIN,
  PROSPECT_MESSAGES_PER_WEEK,
  PROSPECT_PEOPLE_MAX,
  evidenceOnPage,
  fitSaid,
  hostUnder,
  nextMessageAt,
  registrableDomain,
  segmentLanguageName,
  segmentResultsOf,
  type GooglePlace,
  type ProspectContact,
  type ProspectContactWay,
  type ProspectHeardKind,
  type ProspectPerson,
  type RequestAnswer,
  type SearchGoogleAsk,
  type SegmentResults,
  type SegmentText,
} from '@stepradar/shared'
import type { Infer } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import type { keptProspectValidator, prospectResultOutcomeValidator } from '../lib/validators'
import type { ProspectPageRead, ProspectPeopleRead, ProspectVerdict, SavedSegment, SegmentBrief } from '../providers/prospects'
import { nextPass, type BacklinkPassView } from './backlinkList'
import { LISTENED_DOMAINS, VIDEO_DOMAINS, ownDomains, takenDomains } from './domains'
import { passBusy, passLastAt, passViewOf } from './googlePasses'

/**
 * Prospects (ADR 0020, ADR 0021; CONTEXT.md, Prospects): a prospect pass
 * reads one segment's searches on Google in its language and country, the
 * backend reads the new pages, readers say which are an organization's own
 * site that fits, with the evidence on the page, a judge reads those
 * together, and code keeps the five with the highest fit, each with the
 * people its own site publishes. A segment keeps its last pass, as the
 * workspace keeps a backlink pass's.
 */

type Reader = { db: QueryCtx['db'] }

export type SegmentPassView = BacklinkPassView

export async function segmentsOf(ctx: Reader, workspaceId: Id<'workspaces'>): Promise<Doc<'segments'>[]> {
  return ctx.db
    .query('segments')
    .withIndex('by_workspace', (q) => q.eq('workspaceId', workspaceId))
    .collect()
}

export async function segmentOf(ctx: Reader, segmentId: Id<'segments'>): Promise<Doc<'segments'>> {
  const segment = await ctx.db.get(segmentId)
  if (segment === null) throw refusal('This segment was removed.')
  return segment
}

export function segmentPassView(ctx: Reader, segment: Doc<'segments'>, now: number): Promise<SegmentPassView> {
  return passViewOf(ctx, segment.pass, now)
}

/** Every segment of the workspace with where its pass stands now. */
export async function segmentPassViews(
  ctx: Reader,
  workspaceId: Id<'workspaces'>,
  now: number
): Promise<{ segment: Doc<'segments'>; view: SegmentPassView }[]> {
  const segments = await segmentsOf(ctx, workspaceId)
  return Promise.all(segments.map(async (segment) => ({ segment, view: await segmentPassView(ctx, segment, now) })))
}

/** The segment whose running pass waits on this request, if any. */
export async function segmentWaitingOn(
  ctx: Reader,
  workspaceId: Id<'workspaces'>,
  requestId: Id<'requests'>
): Promise<Doc<'segments'> | null> {
  const segments = await segmentsOf(ctx, workspaceId)
  return segments.find((segment) => segment.pass?.kind === 'running' && segment.pass.requestId === requestId) ?? null
}

/**
 * A segment's text as the operator edits it. One saved before ADR 0021
 * (decision 3) keeps no signs, nobody to write to and no approach, and says
 * none of them.
 */
export function segmentTextOf(segment: Doc<'segments'>): SegmentText {
  const { who, need, language, country, searches } = segment
  return {
    who,
    need,
    language,
    country,
    searches,
    signs: segment.signs ?? [],
    writeTo: segment.writeTo ?? '',
    approach: segment.approach ?? '',
  }
}

/** What came of each segment's prospects so far (shared `segmentResultsOf`; ADR 0022, decision 4), counted from the prospects given. */
export function resultsBySegment(prospects: readonly Doc<'prospects'>[]): (segmentId: Id<'segments'>) => SegmentResults {
  const bySegment = new Map<Id<'segments'>, Doc<'prospects'>[]>()
  for (const prospect of prospects) bySegment.set(prospect.segmentId, [...(bySegment.get(prospect.segmentId) ?? []), prospect])
  return (segmentId) => segmentResultsOf(bySegment.get(segmentId) ?? [])
}

/** The segments the operator keeps, as a research and the segment chat read them: each with what came of its prospects. */
export async function savedSegmentsOf(ctx: Reader, workspaceId: Id<'workspaces'>): Promise<SavedSegment[]> {
  const results = resultsBySegment(await ctx.db.query('prospects').collect())
  return (await segmentsOf(ctx, workspaceId)).map((segment) => ({ ...segmentTextOf(segment), results: results(segment._id) }))
}

/** A segment as every prospect ask reads it, its language by name. */
export function segmentBriefOf(segment: Doc<'segments'>): SegmentBrief {
  const { who, need, language, signs, writeTo, approach } = segmentTextOf(segment)
  return { who, need, language: segmentLanguageName(language), signs, writeTo, approach }
}

/** Whether any segment's pass waits on Google or reads pages now: one prospect pass at a time. */
export async function prospectPassBusy(ctx: Reader, workspaceId: Id<'workspaces'>, now: number): Promise<boolean> {
  return (await segmentPassViews(ctx, workspaceId, now)).some(({ view }) => passBusy(view))
}

/** A segment whose pass is due, with what its pass does next: search Google, or read again what it answered. */
type SegmentDue = { segment: Doc<'segments'>; view: SegmentPassView; next: Exclude<ReturnType<typeof nextPass>, { kind: 'at' }> }

/**
 * The segment the weekly pass reads now (ADR 0020, decision 3): of those
 * whose pass is due (core `nextPass`), the one read longest ago, a segment
 * never read first; null when none is due.
 */
export async function segmentDue(ctx: Reader, workspaceId: Id<'workspaces'>, now: number): Promise<SegmentDue | null> {
  const due = (await segmentPassViews(ctx, workspaceId, now)).flatMap(({ segment, view }): SegmentDue[] => {
    const next = nextPass(view, now)
    return passBusy(view) || next.kind === 'at' ? [] : [{ segment, view, next }]
  })
  return due.sort((a, b) => (passLastAt(a.view) ?? -1) - (passLastAt(b.view) ?? -1))[0] ?? null
}

/**
 * What a prospect pass asks the extension (ADR 0020, decisions 3, 4 and 7):
 * the segment's searches in its language and country, the domains passed
 * over by host (the sponsor's own, its forums, every listened platform,
 * video sites, the domains rivals own as the results remembered say, and
 * the one registry's), and the results remembered by host and title.
 */
export async function prospectGoogleAsk(
  ctx: Reader,
  workspace: Doc<'workspaces'>,
  segment: Doc<'segments'>,
  now: number
): Promise<SearchGoogleAsk> {
  const remembered = await ctx.db
    .query('prospectResults')
    .withIndex('by_read', (q) => q.gte('readAt', now - BACKLINK_RESULTS_KEPT_MS))
    .collect()
  const rivals = remembered.flatMap((result) => (result.outcome === 'rival' ? [registrableDomain(result.host)] : []))
  return {
    queries: segment.searches,
    passOver: [
      ...new Set([
        ...(await ownDomains(ctx, workspace)),
        ...LISTENED_DOMAINS,
        ...VIDEO_DOMAINS,
        ...rivals,
        ...(await takenDomains(ctx, workspace, now)),
      ]),
    ],
    known: remembered.map(({ host, title }) => ({ host, title })),
    for: 'prospects',
    locale: { hl: segment.language, gl: segment.country },
  }
}

/** A result a prospect pass may read: its address, host and title, and its best place on Google. */
export interface ProspectCandidate {
  url: string
  host: string
  domain: string
  title: string
  google: GooglePlace
}

/**
 * The pages the pass reads, best placed first: each address once at its
 * best place, unless its host is passed over now or it is remembered or
 * kept already. Says how many results Google gave no address for.
 */
export async function prospectCandidatesOf(
  ctx: Reader,
  answer: Extract<RequestAnswer, { kind: 'search_google' }>,
  passOver: readonly string[]
): Promise<{ candidates: ProspectCandidate[]; unresolved: number }> {
  const best = new Map<string, ProspectCandidate>()
  let unresolved = 0
  for (const { query, results } of answer.searches) {
    for (const result of results) {
      if (result.link.kind === 'unresolved') unresolved += 1
      if (result.link.kind !== 'resolved') continue
      const { url } = result.link
      const host = new URL(url).hostname.toLowerCase()
      if (hostUnder(host, passOver) || hostUnder(host, LISTENED_DOMAINS)) continue
      const known = best.get(url)
      if (known === undefined || result.position < known.google.position)
        best.set(url, { url, host, domain: registrableDomain(host), title: result.title, google: { position: result.position, query } })
    }
  }
  const candidates: ProspectCandidate[] = []
  for (const candidate of best.values()) if (!(await rememberedOrKept(ctx, candidate.url))) candidates.push(candidate)
  return { candidates: candidates.sort((a, b) => a.google.position - b.google.position), unresolved }
}

async function rememberedOrKept(ctx: Reader, url: string): Promise<boolean> {
  const result = await ctx.db
    .query('prospectResults')
    .withIndex('by_url', (q) => q.eq('url', url))
    .first()
  if (result !== null) return true
  const prospect = await ctx.db
    .query('prospects')
    .withIndex('by_url', (q) => q.eq('url', url))
    .first()
  return prospect !== null
}

export type ProspectOutcome = Infer<typeof prospectResultOutcomeValidator>

type Kept = { outcome: 'not_kept' | 'rival'; why: string } | { outcome: 'kept' }

/**
 * Whether a page a reader read fits (ADR 0020, decision 4; ADR 0021,
 * decision 5): only an organization's own page, owned by no rival, at
 * PROSPECT_FIT_MIN or more, whose evidence is on the page as `text` has it.
 * The judge reads the ones that fit (`keepJudgedOf`).
 */
export function keepProspectOf(read: ProspectPageRead, text: string): Kept {
  if (!read.ownSite) return { outcome: 'not_kept', why: `Not an organization’s own page: ${read.why}` }
  if (read.sellsRival) return { outcome: 'rival', why: `${read.name} sells a rival.` }
  if (read.fit < PROSPECT_FIT_MIN) return { outcome: 'not_kept', why: `Fit ${fitSaid(read.fit)}: ${read.why}` }
  if (!evidenceOnPage(read.evidence, text))
    return {
      outcome: 'not_kept',
      why: `Its evidence is not on the page as quoted: “${read.evidence.slice(0, PROSPECT_EVIDENCE_LIMITS.max)}”`,
    }
  return { outcome: 'kept' }
}

/** Whether the judge of a pass keeps a page that fits (ADR 0021, decision 5): only one it says to keep, at PROSPECT_FIT_MIN or more. */
export function keepJudgedOf(verdict: ProspectVerdict): Kept {
  if (!verdict.keep) return { outcome: 'not_kept', why: `Judged out: ${verdict.why}` }
  if (verdict.fit < PROSPECT_FIT_MIN) return { outcome: 'not_kept', why: `Judged at fit ${fitSaid(verdict.fit)}: ${verdict.why}` }
  return { outcome: 'kept' }
}

/**
 * Who a kept prospect's email goes to, and its people (ADR 0020, decision
 * 5; ADR 0021, decision 6): each person the session read whose address is
 * among those the pages publish, the best first and PROSPECT_PEOPLE_MAX at
 * most, the first of them the contact; with none, the organization's
 * address the session read, or the first address published; else the
 * contact form's page; null when the site publishes no way to write to it.
 */
export function contactFrom(
  read: ProspectPeopleRead,
  published: readonly { address: string; foundOn: string }[],
  forms: readonly string[]
): { contact: ProspectContact; people: ProspectPerson[] } | null {
  const found = (address: string) => published.find((entry) => entry.address === address.trim().toLowerCase())
  const people: ProspectPerson[] = []
  for (const person of read.people) {
    const entry = found(person.address)
    if (entry === undefined || person.name.trim() === '' || people.some((known) => known.address === entry.address)) continue
    people.push({
      name: person.name.trim(),
      role: person.role.trim(),
      address: entry.address,
      foundOn: entry.foundOn,
      why: person.why.trim(),
    })
  }
  const [first] = people
  if (first !== undefined) {
    const { name, role, address, foundOn } = first
    return { contact: { kind: 'person', name, role, address, foundOn }, people: people.slice(0, PROSPECT_PEOPLE_MAX) }
  }
  const general = (read.general === null ? undefined : found(read.general)) ?? published[0]
  if (general !== undefined) return { contact: { kind: 'address', address: general.address, foundOn: general.foundOn }, people: [] }
  const [form] = forms
  return form === undefined ? null : { contact: { kind: 'form', url: form }, people: [] }
}

/** A result the pass read, and what became of it; a kept one carries its prospect. */
export type ProspectRead =
  | { url: string; host: string; title: string; outcome: Exclude<ProspectOutcome, 'kept'>; why: string }
  | { url: string; host: string; title: string; outcome: 'kept'; why: string; prospect: Infer<typeof keptProspectValidator> }

/**
 * Keeps what a pass read: every result remembered, a prospect for each kept,
 * and the pass's outcome on its segment. An address kept meanwhile is not
 * kept twice.
 */
export async function storeProspectPass(
  ctx: MutationCtx,
  segment: Doc<'segments'>,
  pass: { reads: readonly ProspectRead[]; searched: number; unresolved: number },
  at: { now: number; mock: boolean }
): Promise<{ read: number; kept: number }> {
  let kept = 0
  for (const read of pass.reads) {
    const { url, host, title, outcome, why } = read
    if (await rememberedOrKept(ctx, url)) continue
    await ctx.db.insert('prospectResults', { workspaceId: segment.workspaceId, url, host, title, outcome, why, readAt: at.now })
    if (read.outcome !== 'kept') continue
    kept += 1
    await ctx.db.insert('prospects', {
      workspaceId: segment.workspaceId,
      segmentId: segment._id,
      ...read.prospect,
      status: { kind: 'new' },
      foundAt: at.now,
      mock: at.mock,
    })
  }
  const read = pass.reads.filter((result) => result.outcome !== 'unreadable').length
  await ctx.db.patch(segment._id, {
    pass: { kind: 'read', at: at.now, searched: pass.searched, read, kept, unresolved: pass.unresolved },
  })
  return { read, kept }
}

/** A pass that failed, with why; the Prospects page shows it on its segment until a pass reads it again. */
export async function storeProspectPassFailure(
  ctx: MutationCtx,
  segmentId: Id<'segments'>,
  failure: { error: string; refused: boolean; requestId: Id<'requests'> | null },
  now: number
): Promise<void> {
  await ctx.db.patch(segmentId, { pass: { kind: 'failed', at: now, ...failure } })
}

/** How many remembered results one page of forgetting deletes, inside a mutation's write limit. */
const FORGET_PAGE = 400

/** Forgets one page of the results read before `before`; whether more remain. */
export async function forgetProspectResults(ctx: MutationCtx, before: number): Promise<{ more: boolean }> {
  const rows = await ctx.db
    .query('prospectResults')
    .withIndex('by_read', (q) => q.lt('readAt', before))
    .take(FORGET_PAGE)
  for (const row of rows) await ctx.db.delete(row._id)
  return { more: rows.length === FORGET_PAGE }
}

export async function prospectOf(ctx: Reader, prospectId: Id<'prospects'>): Promise<Doc<'prospects'>> {
  const prospect = await ctx.db.get(prospectId)
  if (prospect === null) throw refusal('This prospect is gone.')
  return prospect
}

/** When each message to a prospect was drafted, but `except`'s: the weekly budget counts them (ADR 0020, decision 8). */
export function prospectDraftedTimes(rows: readonly Doc<'prospects'>[], except?: Id<'prospects'>): number[] {
  return rows.flatMap((row) => (row._id === except || row.message === undefined ? [] : [row.message.draftedAt]))
}

/** When the next message to a prospect may be drafted; null while the week's budget has room. */
export function nextProspectMessageAt(rows: readonly Doc<'prospects'>[], now: number, except?: Id<'prospects'>): number | null {
  return nextMessageAt(prospectDraftedTimes(rows, except), now, PROSPECT_MESSAGES_PER_WEEK)
}

/** The operator wrote to the prospect: only a new one, once. */
export async function markProspectContacted(ctx: MutationCtx, prospectId: Id<'prospects'>, way: ProspectContactWay, now: number) {
  const prospect = await prospectOf(ctx, prospectId)
  if (prospect.status.kind !== 'new') throw refusal('This prospect was already written to or let go.')
  await ctx.db.patch(prospectId, { status: { kind: 'contacted', at: now, way } })
}

/**
 * What the operator heard from a prospect they wrote to (ADR 0022, decision
 * 4): it wrote back or signed up, or null to take back what was marked. Only
 * one written to and still open; its segment's results count it.
 */
export async function markProspectHeard(ctx: MutationCtx, prospectId: Id<'prospects'>, heard: ProspectHeardKind | null, now: number) {
  const { status } = await prospectOf(ctx, prospectId)
  if (status.kind !== 'contacted') throw refusal('Only a prospect you wrote to, and have not let go, can be marked.')
  const { at, way } = status
  await ctx.db.patch(prospectId, { status: { kind: 'contacted', at, way, ...(heard === null ? {} : { heard: { kind: heard, at: now } }) } })
}

/** The operator lets a prospect go; one written to keeps when, and what was heard from it, so its domain is not kept again for a year and its segment's results still count it. */
export async function letProspectGo(ctx: MutationCtx, prospectId: Id<'prospects'>, now: number) {
  const prospect = await prospectOf(ctx, prospectId)
  const { status } = prospect
  if (status.kind === 'let_go' || status.kind === 'said_no') throw refusal('This prospect was let go already.')
  const contacted = status.kind === 'contacted' ? contactedOf(status) : null
  await ctx.db.patch(prospectId, { status: { kind: 'let_go', at: now, contacted } })
}

/** A written-to prospect's when, how and what was heard, without its status. */
function contactedOf(status: Extract<Doc<'prospects'>['status'], { kind: 'contacted' }>) {
  const { kind: _kind, ...contacted } = status
  return contacted
}

/** The organization said no, or asked not to be written to: its domain is closed for good, for backlinks too. */
export async function markProspectSaidNo(ctx: MutationCtx, prospectId: Id<'prospects'>, now: number) {
  const prospect = await prospectOf(ctx, prospectId)
  if (prospect.status.kind === 'said_no') throw refusal('This prospect said no already.')
  await ctx.db.patch(prospectId, { status: { kind: 'said_no', at: now } })
}
