import { v } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import { mutation, query } from '../_generated/server'
import { latestRound, openRound, takeSuggestion } from '../core/suggestions'
import { enqueueJob } from '../jobs/queue'

/** A suggestion as the page shows it: what to do and why, with the signal it stands on. */
type ShownSuggestion = Doc<'suggestionRounds'>['suggestions'][number] & {
  signal: Pick<Doc<'signals'>, 'title' | 'url' | 'source' | 'summary'> | null
}

/** The account's latest discussion: what each agent said and the suggestions drawn from it; null before the first ask. */
export const latest = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<(Omit<Doc<'suggestionRounds'>, 'suggestions'> & { suggestions: ShownSuggestion[] }) | null> => {
    const round = await latestRound(ctx, args.accountId)
    if (round === null) return null
    const suggestions: ShownSuggestion[] = []
    for (const suggestion of round.suggestions) {
      // A signal aged out since the discussion is gone; its suggestion says so instead of offering a dead link.
      const signal = await ctx.db.get(suggestion.signalId)
      suggestions.push({
        ...suggestion,
        signal: signal === null ? null : { title: signal.title, url: signal.url, source: signal.source, summary: signal.summary },
      })
    }
    return { ...round, suggestions }
  },
})

/** Ask the agents what to answer or post next for one account (ADR 0006). */
export const ask = mutation({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<Id<'suggestionRounds'>> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    const roundId = await openRound(ctx, account, Date.now())
    await enqueueJob(ctx, { kind: 'suggest', accountId: account._id })
    return roundId
  },
})

/** The operator took a suggestion: its post was made or its reply asked for through the signal's own actions. */
export const taken = mutation({
  args: { roundId: v.id('suggestionRounds'), signalId: v.id('signals') },
  handler: async (ctx, args) => takeSuggestion(ctx, args.roundId, args.signalId, Date.now()),
})
