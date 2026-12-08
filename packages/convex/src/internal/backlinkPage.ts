import { namesWord, registrableDomain, type BacklinkKind, type ContactRoute, type TrafficRank } from '@stepradar/shared'
import type { Infer } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import type { ActionCtx } from '../_generated/server'
import { sponsorOnTheWeb, type BacklinkCandidate } from '../core/backlinks'
import type { keptBacklinkValidator } from '../lib/validators'
import type { RankDomain, ReadPage } from '../providers/backlinks'
import { contactPagesOf, contactRoutesOn, sameRoute, saysNoSubmissions } from '../providers/backlinks/pageFacts'
import type { BacklinkPageRead, classifierProvider } from '../providers/classifier'
import { pageText, pageTitle } from '../providers/site/http'
import type { PageForAsk } from './googlePass'

/**
 * One page read for a backlink, whoever asked for it: a backlink pass
 * (internal/backlinks.ts) or the operator adding a page an AI answer cites
 * (internal/citedPage.ts). Its domain's traffic rank, the session's read of
 * it, how its site is reached, and the backlink all of that makes.
 */

/** The sponsor as the session and code read a page for it. */
export interface BacklinkSponsor {
  name: string
  pitch: string
  domains: string[]
  competitors: string[]
  searchTerms: string[]
}

export function backlinkSponsor(workspace: Doc<'workspaces'>): BacklinkSponsor {
  return {
    ...sponsorOnTheWeb(workspace),
    pitch: workspace.sponsorPitch,
    competitors: workspace.sponsorProfile.competitors,
    searchTerms: workspace.sponsorProfile.searchTerms,
  }
}

/** A candidate with its domain and that domain's traffic rank. */
export type Ranked = BacklinkCandidate & { domain: string; trafficRank: TrafficRank }

/** The candidates with their domain's traffic rank, kept or asked of Tranco now, in their order. */
export async function withTrafficRanks(
  ctx: ActionCtx,
  candidates: readonly BacklinkCandidate[],
  rankDomain: RankDomain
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
  return candidates.map((candidate) => {
    const domain = registrableDomain(candidate.host)
    const trafficRank = ranks.get(domain)
    if (trafficRank === undefined) throw new Error(`no traffic rank for ${domain}`)
    return { ...candidate, domain, trafficRank }
  })
}

/** The session's read of pages read whole, in their order, in one ask. */
export function askAboutPages(
  classifier: ReturnType<typeof classifierProvider>,
  sponsor: BacklinkSponsor,
  pages: readonly { url: string; html: string }[]
): Promise<BacklinkPageRead[]> {
  return classifier.readBacklinks({
    sponsorName: sponsor.name,
    sponsorPitch: sponsor.pitch,
    competitors: sponsor.competitors,
    searchTerms: sponsor.searchTerms,
    pages: pages.map(({ url, html }) => ({ url, text: pageText(html) })),
  })
}

/** A page as the backlink it makes, with how its site is reached; or closed, when its contact page says it takes no submissions. */
export async function backlinkFromPage(
  page: PageForAsk<Ranked>,
  answer: BacklinkPageRead,
  kind: BacklinkKind,
  sponsor: BacklinkSponsor,
  readPage: ReadPage
): Promise<{ kind: 'closed'; why: string } | { kind: 'backlink'; backlink: Infer<typeof keptBacklinkValidator> }> {
  const contact = await contactOf(page, readPage)
  if (contact.closed) return { kind: 'closed', why: 'Its contact page says the site takes no submissions or link requests.' }
  const { candidate } = page
  const text = pageText(page.html)
  return {
    kind: 'backlink',
    backlink: {
      url: page.url,
      // A cited page's label in the AI Overview may be its site's name or a quote: its own title names it better.
      title: (candidate.google.aiOverview === true && pageTitle(page.html)) || candidate.title,
      host: new URL(page.url).hostname.toLowerCase(),
      domain: candidate.domain,
      google: candidate.google,
      trafficRank: candidate.trafficRank,
      kind,
      fit: answer.fit,
      why: answer.why,
      where: answer.where,
      competitorsNamed: answer.competitorsNamed,
      competitorsOnPage: sponsor.competitors.filter((competitor) => namesWord(text, competitor, true)),
      namesSponsor: kind === 'mention',
      updated: answer.updated,
      earnsCommissions: answer.earnsCommissions,
      independent: answer.ownerSells === 'nothing',
      selfServe: answer.selfServe,
      contacts: contact.routes,
    },
  }
}

/**
 * How a page's site says it can be reached: what the page itself
 * publishes, then each of up to three of its own pages about contact,
 * writing for it, submitting to it, advertising or about, read politely.
 * One of those that says the site takes no submissions closes it.
 */
async function contactOf(page: PageForAsk<Ranked>, readPage: ReadPage): Promise<{ routes: ContactRoute[]; closed: boolean }> {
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
