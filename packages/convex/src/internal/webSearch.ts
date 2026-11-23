import {
  WEB_RESULTS_PER_QUERY,
  parseThreadLink,
  placeLabel,
  placeOf,
  postedAtOf,
  queriesOfDay,
  webQueries,
  webSiteOf,
  type HeardFit,
  type HeardThread,
  type WebQuery,
} from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import type { ProviderKeys } from '../core/keys'
import { listens } from '../core/budget'
import { askForKey } from '../core/checklist'
import { storeFound, type FoundOutcome } from '../core/found'
import { readBefore } from '../core/replies'
import { queueCustomerNotification } from '../core/notifications'
import { providersMode } from '../lib/env'
import { heardFitValidator, replyThreadValidator } from '../lib/validators'
import { classifierProvider, classifyBriefOf, workspaceBriefOf } from '../providers/classifier'
import type { WholeThread } from '../providers/platforms/types'
import { webSearchProvider } from '../providers/websearch'
import type { WebResult, WebSearchProvider } from '../providers/websearch/types'
import { actionReader } from './connections'
import { judgeAndStore, type HeardResult } from './replies'

/**
 * The daily web search (ADR 0008): the product profile's queries, a few a
 * day in turn, asked of a search engine within the account's place, this
 * week and as they rank now. A thread a reader reads whole (a Discourse
 * forum's topic) is heard like any found thread and drafted; one it does not
 * (Reddit without its API) is kept from its snippet and waits for the
 * operator's paste.
 */

/** How many found threads one pass reads whole on a forum, its searches' limit in mind. */
const WHOLE_READS_PER_PASS = 12

const DAY_MS = 86_400_000

/** A result the web search found in the account's place, by the thread it links to. */
interface WebFound {
  externalId: string
  url: string
  community: string | null
  title: string
  snippet: string
  postedAt: number | null
  query: WebQuery
}

export type WebSearchResult =
  | { asked: number; found: number; whole: HeardResult }
  | { asked: number; found: number; snippets: FoundOutcome }
  | { skipped: string }

export const search = internalAction({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<WebSearchResult> => {
    const { account, workspace, connection } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: args.accountId })
    if (!listens(account)) return { skipped: 'replies are off' }
    const place = placeOf(account)
    const site = webSiteOf(place)
    if (site === null) return { skipped: `the web search does not look on ${placeLabel(place)}` }
    const keys = await ctx.runQuery(internal.internal.keys.stored, {})
    // A missing key stops this pass only, said once on the checklist (ADR 0008).
    if (providersMode() === 'real' && keys.SERPER_API_KEY === undefined) {
      await ctx.runMutation(internal.internal.webSearch.askForSearchKey, { accountId: account._id })
      return { skipped: 'the Serper API key is not set' }
    }
    const web = webSearchProvider(keys)
    const now = Date.now()
    const queries = queriesOfDay(webQueries(workspace.sponsorName, workspace.sponsorProfile), Math.floor(now / DAY_MS))
    // On Reddit, this week's threads come from the subreddits the account listens in, the ones the operator listed and the
    // ones it met (the community finder proposes them); threads as they rank now come from anywhere on the site.
    const met: string[] =
      place.platform === 'reddit'
        ? [
            ...new Set([
              ...(account.listensIn ?? []),
              ...(await ctx.runQuery(internal.internal.replies.searchedCommunitiesOf, { accountId: account._id })),
            ]),
          ]
        : []
    const siteFilter = (when: 'week' | 'any') =>
      when === 'week' && met.length > 0 ? `(${met.map((name) => `site:${site}/r/${name}`).join(' OR ')})` : `site:${site}`
    const searches = queries.flatMap((query) =>
      (['week', 'any'] as const).map((when) => ({ query, q: `${query.q} ${siteFilter(when)}`, within: when }))
    )
    const found = new Map<string, WebFound>()
    for (const { search, result } of await askWeb(web, searches)) {
      const link = parseThreadLink(place, result.url)
      if (link.kind !== 'link' || found.has(link.externalId)) continue
      found.set(link.externalId, {
        externalId: link.externalId,
        url: result.url,
        community: link.community,
        title: result.title,
        snippet: result.snippet,
        postedAt: postedAtOf(result.date, now),
        query: search.query,
      })
    }
    const unheard: string[] = await ctx.runQuery(internal.internal.webSearch.unheard, {
      accountId: account._id,
      externalIds: [...found.keys()],
    })
    const fresh = unheard.flatMap((externalId) => {
      const thread = found.get(externalId)
      return thread === undefined ? [] : [thread]
    })
    const asked = searches.length
    // Only the profile's names are said to the writer; the sponsor's own is read from the thread.
    const namesOf = (query: WebQuery) => (query.name === workspace.sponsorName ? null : query.name)
    const reader = actionReader(ctx, account, connection, keys)
    const readWhole = reader.thread
    if (readWhole !== undefined) {
      const whole: HeardThread[] = []
      for (const thread of fresh.slice(0, WHOLE_READS_PER_PASS)) {
        const read: WholeThread | null = await readWhole(thread.externalId)
        // Gone, or it takes no more answers.
        if (read === null) continue
        const names = namesOf(thread.query)
        whole.push({ ...read, origin: 'web', ...(names === null ? {} : { names }) })
      }
      return { asked, found: found.size, whole: await judgeAndStore(ctx, { account, workspace, reader, keys }, whole) }
    }
    return { asked, found: found.size, snippets: await keepSnippets(ctx, { account, workspace, keys }, fresh, namesOf) }
  },
})

/**
 * The search engine's results for each search, asked at once, in the
 * searches' order with each page once: the daily pass and the community
 * finder ask the same way.
 */
export async function askWeb<Search extends { q: string; within: 'week' | 'any' }>(
  web: WebSearchProvider,
  searches: Search[]
): Promise<{ search: Search; result: WebResult }[]> {
  const pages = await Promise.all(
    searches.map((search) => web.search({ q: search.q, within: search.within, limit: WEB_RESULTS_PER_QUERY }))
  )
  const seen = new Set<string>()
  return searches.flatMap((search, index) =>
    (pages[index] ?? []).flatMap((result) => {
      if (seen.has(result.url)) return []
      seen.add(result.url)
      return [{ search, result }]
    })
  )
}

/**
 * The classifier's read of threads from their title and snippet, against the
 * account with its judged threads as examples (core `classifierExamples`), or
 * against the sponsor alone before any account exists.
 */
export async function readSnippets(
  ctx: ActionCtx,
  source: { account: Doc<'accounts'> | null; workspace: Doc<'workspaces'>; keys: ProviderKeys },
  snippets: { title: string; snippet: string }[]
): Promise<HeardFit[]> {
  if (snippets.length === 0) return []
  const posts = snippets.map((thread) => ({ origin: 'web' as const, text: `${thread.title}\n\n${thread.snippet}` }))
  const { account, workspace } = source
  const brief =
    account === null
      ? workspaceBriefOf(workspace, posts)
      : classifyBriefOf(account, workspace, posts, await ctx.runQuery(internal.internal.replies.examplesOf, { accountId: account._id }))
  const reads = await classifierProvider(source.keys).classify(brief)
  return reads.map((read) => read.fit)
}

/** Threads read from their snippet: the classifier reads the title and the snippet, and what it keeps waits for the paste. */
async function keepSnippets(
  ctx: ActionCtx,
  source: { account: Doc<'accounts'>; workspace: Doc<'workspaces'>; keys: ProviderKeys },
  fresh: WebFound[],
  namesOf: (query: WebQuery) => string | null
): Promise<FoundOutcome> {
  const { account } = source
  const fits = await readSnippets(ctx, source, fresh)
  const found = fresh.map((thread, index) => {
    const fit = fits[index]
    if (fit === undefined) throw new Error(`the classifier read ${fits.length} of ${fresh.length} found threads`)
    return {
      externalId: thread.externalId,
      thread: {
        url: thread.url,
        title: thread.title,
        text: thread.snippet,
        postedAt: thread.postedAt,
        author: null,
        reach: null,
        community: thread.community,
      },
      names: namesOf(thread.query),
      fit,
    }
  })
  return ctx.runMutation(internal.internal.webSearch.storeFoundMutation, {
    accountId: account._id,
    found,
    mock: providersMode() === 'mock',
  })
}

export const unheard = internalQuery({
  args: { accountId: v.id('accounts'), externalIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<string[]> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    const read = await readBefore(ctx, account, args.externalIds, Date.now())
    return args.externalIds.filter((externalId) => !read.has(externalId))
  },
})

export const storeFoundMutation = internalMutation({
  args: {
    accountId: v.id('accounts'),
    found: v.array(
      v.object({ externalId: v.string(), thread: replyThreadValidator, names: v.union(v.string(), v.null()), fit: heardFitValidator })
    ),
    mock: v.boolean(),
  },
  handler: async (ctx, args): Promise<FoundOutcome> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    const now = Date.now()
    const outcome = await storeFound(ctx, account, { found: args.found, now, mock: args.mock })
    if (outcome.customer !== null) await queueCustomerNotification(ctx, account, outcome.customer, { now, mock: args.mock, waits: 'paste' })
    return outcome
  },
})

export const askForSearchKey = internalMutation({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<void> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    await askForKey(
      ctx,
      account,
      'SERPER_API_KEY',
      'The daily web search finds threads on Reddit and your forums where people ask for what your product does, and threads that rank on Google for it. It runs on your Serper key.',
      Date.now()
    )
  },
})
