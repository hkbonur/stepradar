import {
  WEB_RESULTS_PER_QUERY,
  asksAboutSponsor,
  buyerPlaceOf,
  finderQueries,
  fitVerdict,
  forumHost,
  offersWork,
  placeOf,
  type BuyerPlace,
} from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { action } from '../_generated/server'
import { sameCommunity } from '../core/communities'
import { requireKey } from '../core/keys'
import type { ClassifierExample } from '../core/replies'
import { providersMode } from '../lib/env'
import { classifierProvider, classifyBriefOf } from '../providers/classifier'
import { webSearchProvider } from '../providers/websearch'

/**
 * The community finder (ADR 0008): on request, the product profile's finder
 * queries asked of the web search on Reddit and on the open web; the
 * classifier reads each thread's title and snippet as it reads a found
 * thread, and the places are ranked by how many customers asked there. It is
 * read from snippets, so a count says where to look, not whom to answer.
 */

/** How many places the finder lists. */
const PLACES_SHOWN = 10

/** How many of a place's threads it shows as examples. */
const EXAMPLES_SHOWN = 3

export interface FoundPlace {
  place: BuyerPlace
  /** Threads there whose author the classifier read as a customer. */
  buyers: number
  /** Threads there the web search found for the queries. */
  found: number
  examples: { title: string; url: string }[]
  /** The account listens there already: a subreddit it met, or its own forum. */
  listening: boolean
}

export const find = action({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<{ asked: number; read: number; places: FoundPlace[] }> => {
    const { account, workspace } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: args.accountId })
    const keys = await ctx.runQuery(internal.internal.keys.stored, {})
    // The operator asked for it, so a missing key is said to them (ADR 0002).
    if (providersMode() === 'real') requireKey(keys, 'SERPER_API_KEY')
    const web = webSearchProvider(keys)
    const queries = finderQueries(workspace.sponsorName, workspace.sponsorProfile)
    const threads = new Map<string, { place: BuyerPlace; title: string; snippet: string; url: string }>()
    for (const query of queries) {
      for (const where of ['site:reddit.com', '-site:reddit.com']) {
        for (const result of await web.search({ q: `${query.q} ${where}`, within: 'any', limit: WEB_RESULTS_PER_QUERY })) {
          const place = buyerPlaceOf(result.url)
          if (place === null || threads.has(result.url)) continue
          threads.set(result.url, { place, title: result.title, snippet: result.snippet, url: result.url })
        }
      }
    }
    const found = [...threads.values()]
    const examples: ClassifierExample[] = await ctx.runQuery(internal.internal.replies.examplesOf, { accountId: account._id })
    const reads =
      found.length === 0
        ? []
        : await classifierProvider(keys).classify(
            classifyBriefOf(
              account,
              workspace,
              found.map((thread) => ({ origin: 'web', text: `${thread.title}\n\n${thread.snippet}` })),
              examples
            )
          )
    const met: string[] = await ctx.runQuery(internal.internal.replies.searchedCommunitiesOf, { accountId: account._id })
    const own = placeOf(account)
    const listening = (place: BuyerPlace) =>
      place.kind === 'subreddit'
        ? own.platform === 'reddit' && met.some((name) => sameCommunity(name, place.name))
        : own.platform === 'forum' && forumHost(own.forum) === place.host
    const places = new Map<string, FoundPlace>()
    found.forEach((thread, index) => {
      const read = reads[index]
      if (read === undefined) throw new Error(`the classifier read ${reads.length} of ${found.length} threads`)
      const key = thread.place.kind === 'subreddit' ? `r/${thread.place.name.toLowerCase()}` : thread.place.host
      const row = places.get(key) ?? { place: thread.place, buyers: 0, found: 0, examples: [], listening: listening(thread.place) }
      const said = { title: thread.title, text: thread.snippet }
      const customer =
        !offersWork({ ...said, community: null }) &&
        fitVerdict(read.fit, 'web', asksAboutSponsor(said, workspace.sponsorName)).kind === 'keep'
      row.found += 1
      if (customer) {
        row.buyers += 1
        if (row.examples.length < EXAMPLES_SHOWN) row.examples.push({ title: thread.title, url: thread.url })
      }
      places.set(key, row)
    })
    return {
      asked: queries.length * 2,
      read: found.length,
      places: [...places.values()]
        .filter((row) => row.buyers > 0)
        .sort((a, b) => b.buyers - a.buyers || b.found - a.found)
        .slice(0, PLACES_SHOWN),
    }
  },
})
