import { customerPlaceOf, finderQueries, forumHost, placeOf, snippetVerdict, type CustomerPlace } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { action } from '../_generated/server'
import { sameCommunity } from '../core/communities'
import { requireKey } from '../core/keys'
import { askWeb, readSnippets } from '../internal/webSearch'
import { providersMode } from '../lib/env'
import { webSearchProvider } from '../providers/websearch'

/**
 * The community finder (ADR 0008): on request, the product profile's finder
 * queries asked of the web search on Reddit and on the open web; the
 * classifier reads each thread's title and snippet as the daily web search
 * does (`readSnippets`, shared `snippetVerdict`), and the places are ranked by
 * how many customers asked there. It is read from snippets, so a count says
 * where to look, not whom to answer.
 */

/** How many places the finder lists. */
const PLACES_SHOWN = 10

/** How many of a place's threads it shows as examples. */
const EXAMPLES_SHOWN = 3

export interface FoundPlace {
  place: CustomerPlace
  /** Threads there whose author the classifier read as a customer. */
  customers: number
  /** Threads there the web search found for the queries. */
  found: number
  examples: { title: string; url: string }[]
  /** The account listens there already: a subreddit it met, or its own forum. */
  listening: boolean
}

/**
 * Find for an account, which says where it listens already, or for the
 * workspace alone, before any account exists: the setup asks it first, so
 * the accounts are made where the customers ask.
 */
export const find = action({
  args: { accountId: v.optional(v.id('accounts')) },
  handler: async (ctx, args): Promise<{ asked: number; read: number; places: FoundPlace[] }> => {
    const { account, workspace } =
      args.accountId === undefined
        ? { account: null, workspace: await ctx.runQuery(internal.internal.data.getWorkspace, {}) }
        : await ctx.runQuery(internal.internal.data.getAccount, { accountId: args.accountId })
    const keys = await ctx.runQuery(internal.internal.keys.stored, {})
    // The operator asked for it, so a missing key is said to them (ADR 0002).
    if (providersMode() === 'real') requireKey(keys, 'SERPER_API_KEY')
    const searches = finderQueries(workspace.sponsorName, workspace.sponsorProfile).flatMap((query) =>
      ['site:reddit.com', '-site:reddit.com'].map((where) => ({ q: `${query.q} ${where}`, within: 'any' as const }))
    )
    const threads = (await askWeb(webSearchProvider(keys), searches)).flatMap(({ result }) => {
      const place = customerPlaceOf(result.url)
      return place === null ? [] : [{ place, title: result.title, snippet: result.snippet, url: result.url }]
    })
    const fits = await readSnippets(ctx, { account, workspace, keys }, threads)
    const met: string[] =
      account === null ? [] : await ctx.runQuery(internal.internal.replies.searchedCommunitiesOf, { accountId: account._id })
    const own = account === null ? null : placeOf(account)
    const listening = (place: CustomerPlace) => {
      if (own === null) return false
      if (place.kind === 'subreddit') return own.platform === 'reddit' && met.some((name) => sameCommunity(name, place.name))
      return own.platform === 'forum' && forumHost(own.forum) === place.host
    }
    const places = new Map<string, FoundPlace>()
    threads.forEach((thread, index) => {
      const fit = fits[index]
      if (fit === undefined) throw new Error(`the classifier read ${fits.length} of ${threads.length} threads`)
      const key = thread.place.kind === 'subreddit' ? `r/${thread.place.name.toLowerCase()}` : thread.place.host
      const row = places.get(key) ?? { place: thread.place, customers: 0, found: 0, examples: [], listening: listening(thread.place) }
      row.found += 1
      const verdict = snippetVerdict({ title: thread.title, text: thread.snippet, community: null }, fit, workspace.sponsorName)
      if (verdict.kind === 'keep') {
        row.customers += 1
        if (row.examples.length < EXAMPLES_SHOWN) row.examples.push({ title: thread.title, url: thread.url })
      }
      places.set(key, row)
    })
    return {
      asked: searches.length,
      read: threads.length,
      places: [...places.values()]
        .filter((row) => row.customers > 0)
        .sort((a, b) => b.customers - a.customers || b.found - a.found)
        .slice(0, PLACES_SHOWN),
    }
  },
})
