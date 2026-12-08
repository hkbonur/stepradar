import type { GooglePlace } from '@stepradar/shared'
import { v, type Infer } from 'convex/values'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import { addOf, requireOpenPage, storeCitedPage } from '../core/citedPages'
import { NO_SESSION_REFUSAL, sessionStatus } from '../core/model'
import { requireWorkspace } from '../core/workspace'
import { providersMode } from '../lib/env'
import { refusal } from '../lib/errors'
import { keptBacklinkValidator } from '../lib/validators'
import { backlinkReaders } from '../providers/backlinks'
import { sponsorOnPage } from '../providers/backlinks/pageFacts'
import { classifierProvider } from '../providers/classifier'
import { askAboutPages, backlinkFromPage, backlinkSponsor, withTrafficRanks, type BacklinkSponsor, type Ranked } from './backlinkPage'

/**
 * Add to backlinks, on a page an AI answer cites (ADR 0024, decision 1): the
 * page is read now as a backlink pass reads one, and kept on the operator's
 * word, with a warning where a pass would have passed it over
 * (core/citedPages.ts). A page Stepradar may not read is kept as such, for
 * the operator to write to themselves.
 */

type CitedPage = { answerId: Id<'aiAnswers'>; url: string }

/** What the studio says once a page was added: its site, and where that says less than it seems, why. */
export type AddedPage = { host: string } & ({ kind: 'read' } | { kind: 'long_shot'; why: string } | { kind: 'unread'; why: string })

export async function addCitedPage(ctx: ActionCtx, args: CitedPage, asksBy: number): Promise<AddedPage> {
  const { sponsor, title, google } = await ctx.runQuery(internal.internal.citedPage.brief, { ...args, now: Date.now() })
  const { readPage, rankDomain } = backlinkReaders()
  const page = await readPage(args.url)
  if (page.kind === 'not_now') throw refusal(`The page could not be read just now (${page.why}): try again in a while.`)
  const url = page.kind === 'read' ? page.url : args.url
  const [candidate] = await withTrafficRanks(ctx, [{ url, host: new URL(url).hostname.toLowerCase(), title, google }], rankDomain)
  if (candidate === undefined) throw new Error(`no traffic rank for ${url}`)
  if (page.kind === 'unreadable') {
    await ctx.runMutation(internal.internal.citedPage.store, { backlink: unreadBacklink(candidate, page.why) })
    return { host: candidate.host, kind: 'unread', why: page.why }
  }

  const [answer] = await askAboutPages(classifierProvider(ctx, asksBy), sponsor, [page])
  if (answer === undefined) throw new Error(`The session's read of ${url} is missing`)
  const added = addOf(answer, sponsorOnPage(page.html, url, sponsor))
  const refuseClosed = async () => {
    await ctx.runMutation(internal.internal.citedPage.closeDomain, { domain: candidate.domain })
    return refusal('This site says it takes no submissions or link requests, so it is not added.')
  }
  if (added.kind === 'closed') throw await refuseClosed()
  if (added.kind === 'linked') throw refusal(`This page links ${sponsor.name} already: there is nothing to ask for.`)
  const made = await backlinkFromPage({ candidate, url, html: page.html }, answer, added.as, sponsor, readPage)
  if (made.kind === 'closed') throw await refuseClosed()
  const { host } = made.backlink
  if (added.warning === null) {
    await ctx.runMutation(internal.internal.citedPage.store, { backlink: made.backlink })
    return { host, kind: 'read' }
  }
  await ctx.runMutation(internal.internal.citedPage.store, { backlink: { ...made.backlink, warning: added.warning } })
  return { host, kind: 'long_shot', why: added.warning }
}

/** A page the site does not let Stepradar read, as a backlink: where it was cited and why nothing more is known of it. */
function unreadBacklink(candidate: Ranked, why: string): Infer<typeof keptBacklinkValidator> {
  return {
    ...candidate,
    kind: 'other',
    fit: null,
    why: `Stepradar could not read this page (${why}): open it, and write to the site yourself.`,
    where: '',
    competitorsNamed: [],
    competitorsOnPage: [],
    namesSponsor: false,
    updated: null,
    earnsCommissions: false,
    selfServe: false,
    contacts: [],
  }
}

/**
 * The cited page and the sponsor it is read for. Refused for a page the
 * answer does not cite or that cannot be added, and while no session
 * listens, since the session reads it.
 */
export const brief = internalQuery({
  args: { answerId: v.id('aiAnswers'), url: v.string(), now: v.number() },
  handler: async (ctx, args): Promise<{ sponsor: BacklinkSponsor; title: string; google: GooglePlace }> => {
    const workspace = await requireWorkspace(ctx)
    const answer = await ctx.db.get(args.answerId)
    const citations = answer?.overview.kind === 'shown' ? answer.overview.citations : []
    const index = citations.findIndex(({ link }) => link.kind === 'resolved' && link.url === args.url)
    const citation = citations[index]
    if (answer === null || citation === undefined) throw refusal('This AI answer no longer cites that page.')
    await requireOpenPage(ctx, workspace, citation.link, args.now)
    if (providersMode() === 'real' && !(await sessionStatus(ctx, args.now)).listening) throw refusal(NO_SESSION_REFUSAL)
    return {
      sponsor: backlinkSponsor(workspace),
      title: citation.title,
      google: { position: index + 1, query: answer.question, aiOverview: true },
    }
  },
})

export const store = internalMutation({
  args: { backlink: keptBacklinkValidator },
  handler: async (ctx, args) => storeCitedPage(ctx, args.backlink, { now: Date.now(), mock: providersMode() === 'mock' }),
})

/** The site takes no submissions: its domain is never kept (ADR 0014, decision 8). */
export const closeDomain = internalMutation({
  args: { domain: v.string() },
  handler: async (ctx, args) => {
    const workspace = await requireWorkspace(ctx)
    await ctx.db.patch(workspace._id, { closedDomains: [...new Set([...(workspace.closedDomains ?? []), args.domain])] })
  },
})
