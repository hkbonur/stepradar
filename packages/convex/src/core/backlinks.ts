import {
  BACKLINK_FIT_MIN,
  BACKLINK_RESULTS_KEPT_MS,
  DOMAIN_CONTACTED_MS,
  GOOGLE_SEARCHES_PER_PASS,
  domainOf,
  hostUnder,
  placeOf,
  hostsManySites,
  registrableDomain,
  type BacklinkKind,
  type GooglePlace,
  type RequestAnswer,
  type SearchGoogleAsk,
} from '@stepradar/shared'
import type { Infer } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { backlinkResultOutcomeValidator, keptBacklinkValidator } from '../lib/validators'
import type { SponsorOnPage } from '../providers/backlinks/pageFacts'
import type { BacklinkPageRead } from '../providers/classifier'

/**
 * A backlink pass (ADR 0014 and its amendment; CONTEXT.md, Backlink pass):
 * the extension reads Google's first results page for up to ten backlink
 * searches, the ones asked longest ago first, in an incognito window, and
 * follows each result the host rules leave as far as its address. The
 * backend then reads the new pages, the best placed first, asks the session
 * what each is, and keeps up to five by the rule here. The pass's state
 * stays on the workspace (`backlinkPass`), like a competitor community's.
 */

type Reader = { db: QueryCtx['db'] }

/**
 * The platforms the listener reads, whose pages are its to find, never
 * backlinks (ADR 0014, decision 4). Reddit's results are followed all the
 * same, since a Reddit thread on Google's first page is a ranked thread
 * (core/rankedThreads.ts, ADR 0018); X's and LinkedIn's are passed over.
 */
const LISTENED_DOMAINS = ['reddit.com', 'x.com', 'twitter.com', 'linkedin.com']
const RANKED_DOMAINS = ['reddit.com']

/** Video sites, whose pages are passed over by rule (ADR 0014, decision 4). */
const VIDEO_DOMAINS = ['youtube.com', 'vimeo.com', 'tiktok.com']

/** The searches a pass asks: never-asked ones first in the operator's order, then the ones asked longest ago, GOOGLE_SEARCHES_PER_PASS at most. */
function searchesToAsk(workspace: Doc<'workspaces'>): string[] {
  const asked = new Map((workspace.backlinkSearchesAsked ?? []).map(({ search, at }) => [search, at]))
  return (workspace.backlinkSearches ?? [])
    .map((search, order) => ({ search, order, at: asked.get(search) ?? -1 }))
    .sort((a, b) => a.at - b.at || a.order - b.order)
    .slice(0, GOOGLE_SEARCHES_PER_PASS)
    .map(({ search }) => search)
}

/** When each saved search was last asked, with the ones asked now stamped `now`; searches no longer saved are forgotten. */
export function searchesAskedAfter(
  workspace: Doc<'workspaces'>,
  asked: readonly string[],
  now: number
): Doc<'workspaces'>['backlinkSearchesAsked'] {
  const before = new Map((workspace.backlinkSearchesAsked ?? []).map(({ search, at }) => [search, at]))
  return (workspace.backlinkSearches ?? []).flatMap((search) => {
    const at = asked.includes(search) ? now : before.get(search)
    return at === undefined ? [] : [{ search, at }]
  })
}

/** The sponsor as a page is read for it: its name, and the domains a link to it goes to (its own, and an affiliate network's). */
export function sponsorOnTheWeb(workspace: Doc<'workspaces'>): { name: string; domains: string[] } {
  const domains = [domainOf(workspace.sponsorUrl), workspace.affiliateProgram?.linkDomain ?? null]
  return { name: workspace.sponsorName, domains: domains.flatMap((domain) => (domain === null ? [] : [domain])) }
}

/**
 * The domains no result is followed on, by host alone (ADR 0014, decisions 4
 * and 8, amended): the sponsor's own, the listener's platforms but Reddit, its forums,
 * video sites, the domains that said they take no submissions, those a
 * rival or a suite's vendor owns, as the results remembered say, unless
 * many people's sites share it (ADR 0019),
 * and those a backlink already stands on: waiting, contacted, written to
 * within a year, or that said no.
 */
async function passOverDomains(
  ctx: Reader,
  workspace: Doc<'workspaces'>,
  remembered: readonly Doc<'backlinkResults'>[],
  now: number
): Promise<string[]> {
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
  const backlinks = await ctx.db.query('backlinks').collect()
  const taken = backlinks.filter((backlink) => domainTaken(backlink, now)).map((backlink) => backlink.domain)
  return [
    ...new Set([
      ...(sponsor === null ? [] : [sponsor]),
      ...LISTENED_DOMAINS.filter((domain) => !RANKED_DOMAINS.includes(domain)),
      ...VIDEO_DOMAINS,
      ...forums,
      ...(workspace.closedDomains ?? []),
      ...remembered.flatMap((result) => {
        const domain = registrableDomain(result.host)
        return result.outcome === 'rival' && !hostsManySites(domain) ? [domain] : []
      }),
      ...taken,
    ]),
  ]
}

/** Whether a backlink keeps its domain from being kept again: one per site, a year after writing to it, never once live or after a no. */
function domainTaken(backlink: Doc<'backlinks'>, now: number): boolean {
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

/**
 * What the pass asks the extension: the searches to ask, the domains passed
 * over by host, and the results remembered by host and title, which it does
 * not follow again.
 */
export async function googleAsk(ctx: Reader, workspace: Doc<'workspaces'>, now: number): Promise<SearchGoogleAsk> {
  const remembered = await ctx.db
    .query('backlinkResults')
    .withIndex('by_read', (q) => q.gte('readAt', now - BACKLINK_RESULTS_KEPT_MS))
    .collect()
  return {
    queries: searchesToAsk(workspace),
    passOver: await passOverDomains(ctx, workspace, remembered, now),
    known: remembered.map(({ host, title }) => ({ host, title })),
  }
}

/** A result the pass may read: its address, as Google's link redirected to it, its host and title, and its best place on Google. */
export interface BacklinkCandidate {
  url: string
  host: string
  title: string
  google: GooglePlace
}

/**
 * The pages the pass reads: those an AI Overview cites in the newest AI
 * answer for each AI question (ADR 0015, decision 6), then the results of
 * Google's answer; each address once, at its best place, a cited one at its
 * place in the AI Overview, unless its host is passed over now (the rules
 * apply again to the address a forum's result resolved to) or it is
 * remembered or kept already. Says how many results Google gave no address
 * for.
 */
export async function candidatesOf(
  ctx: Reader,
  answer: Extract<RequestAnswer, { kind: 'search_google' }>,
  passOver: readonly string[],
  aiQuestions: readonly string[]
): Promise<{ candidates: BacklinkCandidate[]; unresolved: number }> {
  const best = new Map<string, BacklinkCandidate>()
  const consider = (url: string, title: string, google: GooglePlace) => {
    const host = new URL(url).hostname.toLowerCase()
    if (hostUnder(host, passOver) || hostUnder(host, LISTENED_DOMAINS)) return
    const known = best.get(url)
    if (known === undefined || (known.google.aiOverview !== true && google.position < known.google.position))
      best.set(url, { url, host, title, google })
  }
  for (const question of aiQuestions) {
    const newest = await ctx.db
      .query('aiAnswers')
      .withIndex('by_question', (q) => q.eq('question', question))
      .order('desc')
      .first()
    if (newest?.overview.kind !== 'shown') continue
    for (const [index, { title, link }] of newest.overview.citations.entries())
      if (link.kind === 'resolved') consider(link.url, title, { position: index + 1, query: question, aiOverview: true })
  }
  let unresolved = 0
  for (const { query, results } of answer.searches) {
    for (const result of results) {
      if (result.link.kind === 'unresolved') unresolved += 1
      if (result.link.kind === 'resolved') consider(result.link.url, result.title, { position: result.position, query })
    }
  }
  const candidates: BacklinkCandidate[] = []
  for (const candidate of best.values()) {
    if (await rememberedOrKept(ctx, candidate.url)) continue
    candidates.push(candidate)
  }
  return { candidates, unresolved }
}

async function rememberedOrKept(ctx: Reader, url: string): Promise<boolean> {
  const result = await ctx.db
    .query('backlinkResults')
    .withIndex('by_url', (q) => q.eq('url', url))
    .first()
  if (result !== null) return true
  const backlink = await ctx.db
    .query('backlinks')
    .withIndex('by_url', (q) => q.eq('url', url))
    .first()
  return backlink !== null
}

export type BacklinkOutcome = Infer<typeof backlinkResultOutcomeValidator>

/**
 * Whether a page read is kept (ADR 0014, decisions 4 and 8): passed over
 * when its site takes no submissions (its domain closed), a rival owns it,
 * it links the sponsor already, or it is no page a listing is natural on.
 * One that names the sponsor without a link is a mention, kept whatever its
 * fit or owner, since its readers already read the sponsor's name. Any other
 * is passed over when a vendor whose suite does the sponsor's job owns it
 * (ADR 0019), and needs readers that fit at BACKLINK_FIT_MIN or more.
 */
export function keepOf(
  read: BacklinkPageRead,
  sponsor: SponsorOnPage
): { outcome: Exclude<BacklinkOutcome, 'kept' | 'unreadable'>; why: string } | { outcome: 'kept'; kind: BacklinkKind } {
  if (read.takesNoSubmissions) return { outcome: 'closed', why: 'It says the site takes no submissions or link requests.' }
  if (read.ownerSells === 'rival') return { outcome: 'rival', why: `${read.owner} sells a rival.` }
  if (sponsor.link !== null) return { outcome: 'linked', why: 'It links the sponsor already.' }
  if (read.kind === 'other') return { outcome: 'not_kept', why: `No page to be listed on: ${read.why}` }
  if (sponsor.names) return { outcome: 'kept', kind: 'mention' }
  if (read.ownerSells === 'suite')
    return { outcome: 'rival', why: `${read.owner} sells a suite that does this job: its own pages sell the suite first.` }
  if (read.fit < BACKLINK_FIT_MIN) return { outcome: 'not_kept', why: `Fit ${read.fit.toFixed(1)}: ${read.why}` }
  return { outcome: 'kept', kind: read.kind }
}

/** A result the pass read, and what became of it; a kept one carries its backlink. */
export type ResultRead =
  | { url: string; host: string; title: string; outcome: Exclude<BacklinkOutcome, 'kept'>; why: string }
  | { url: string; host: string; title: string; outcome: 'kept'; why: string; backlink: Infer<typeof keptBacklinkValidator> }

/**
 * Keeps what a pass read: every result remembered, a backlink for each kept,
 * the domains that said no to submissions closed, and the pass's outcome on
 * the workspace. An address another pass kept meanwhile is not kept twice.
 */
export async function storeBacklinkPass(
  ctx: MutationCtx,
  workspace: Doc<'workspaces'>,
  pass: { reads: readonly ResultRead[]; searched: number; unresolved: number },
  at: { now: number; mock: boolean }
): Promise<{ read: number; kept: number }> {
  let kept = 0
  const closed = new Set(workspace.closedDomains ?? [])
  for (const read of pass.reads) {
    const { url, host, title, outcome, why } = read
    if (await rememberedOrKept(ctx, url)) continue
    await ctx.db.insert('backlinkResults', { workspaceId: workspace._id, url, host, title, outcome, why, readAt: at.now })
    if (outcome === 'closed') closed.add(registrableDomain(host))
    if (read.outcome !== 'kept') continue
    kept += 1
    await ctx.db.insert('backlinks', {
      workspaceId: workspace._id,
      ...read.backlink,
      status: { kind: 'new' },
      foundAt: at.now,
      mock: at.mock,
    })
  }
  const read = pass.reads.filter((result) => result.outcome !== 'unreadable').length
  await ctx.db.patch(workspace._id, {
    closedDomains: [...closed],
    backlinkPass: { kind: 'read', at: at.now, searched: pass.searched, read, kept, unresolved: pass.unresolved },
  })
  return { read, kept }
}

/** A pass that failed, with why; the Backlinks page shows it until a pass reads again. */
export async function storeBacklinkPassFailure(
  ctx: MutationCtx,
  workspaceId: Id<'workspaces'>,
  failure: { error: string; refused: boolean; requestId: Id<'requests'> | null },
  now: number
): Promise<void> {
  await ctx.db.patch(workspaceId, { backlinkPass: { kind: 'failed', at: now, ...failure } })
}

/** How many remembered results one page of forgetting deletes, inside a mutation's write limit. */
const FORGET_PAGE = 400

/** Forgets one page of the results read before `before`; whether more remain. */
export async function forgetBacklinkResults(ctx: MutationCtx, before: number): Promise<{ more: boolean }> {
  const rows = await ctx.db
    .query('backlinkResults')
    .withIndex('by_read', (q) => q.lt('readAt', before))
    .take(FORGET_PAGE)
  for (const row of rows) await ctx.db.delete(row._id)
  return { more: rows.length === FORGET_PAGE }
}
