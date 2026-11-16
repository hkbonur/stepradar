import { v } from 'convex/values'
import { DISCUSSION_AGENTS, heldSuggestions, type DiscussionTurn } from '@stepradar/shared'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery } from '../_generated/server'
import { accountBriefOf } from '../core/accounts'
import { closeRound, discussionMaterial, failRound, latestRound, type DiscussionMaterial, type StoredSuggestion } from '../core/suggestions'
import { researchFor } from '../core/research'
import { workspaceOf } from '../core/workspace'
import { providersMode } from '../lib/env'
import { discussionTurnValidator, storedSuggestionValidator } from '../lib/validators'
import { llmProvider, type AccountBrief } from '../providers/llm'

/**
 * The discussion the operator asked for (ADR 0006): the researcher, the
 * analyst and the writer each say their part in turn, each reading what was
 * said before, and one list of suggestions is drawn from it. Every
 * suggestion cites a signal the discussion read; one that cites nothing
 * stored is left out (shared `heldSuggestions`). A failure is written on the
 * round, so the page says why, and fails the job.
 */
export const discuss = internalAction({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<{ turns: number; suggestions: number }> => {
    const reading: DiscussionReading = await ctx.runQuery(internal.internal.suggestions.reading, { accountId: args.accountId })
    try {
      const keys = await ctx.runQuery(internal.internal.keys.stored, {})
      const llm = llmProvider(keys)
      const { roundId, material, ...about } = reading
      const signals = material.signals.map(({ signalId: _signalId, ...signal }) => signal)
      const brief = { ...about, signals, posted: material.posted, answered: material.answered }
      const turns: DiscussionTurn[] = []
      for (const agent of DISCUSSION_AGENTS) {
        turns.push({ agent, text: (await llm.discuss({ ...brief, agent, said: turns })).trim() })
      }
      const drawn = signals.length === 0 ? [] : await llm.drawSuggestions({ ...brief, said: turns })
      const bySignal = new Map(material.signals.map((signal) => [signal.id, signal.signalId]))
      const suggestions: StoredSuggestion[] = heldSuggestions(drawn, signals).map((suggestion) => {
        const signalId = bySignal.get(suggestion.signal)
        if (signalId === undefined) throw new Error(`a held suggestion cites ${suggestion.signal}, which the discussion did not read`)
        return { kind: suggestion.kind, signalId, title: suggestion.title.trim(), why: suggestion.why.trim() }
      })
      await ctx.runMutation(internal.internal.suggestions.close, { roundId, turns, suggestions, mock: providersMode() === 'mock' })
      return { turns: turns.length, suggestions: suggestions.length }
    } catch (caught) {
      await ctx.runMutation(internal.internal.suggestions.fail, {
        roundId: reading.roundId,
        error: caught instanceof Error ? caught.message : String(caught),
      })
      throw caught
    }
  },
})

interface DiscussionReading {
  roundId: Id<'suggestionRounds'>
  account: AccountBrief
  sponsorName: string
  sponsorPitch: string
  problems: string[]
  material: DiscussionMaterial
}

/** What the discussion reads: the round it writes, the account, its signals, the problems people keep asking about, and what it already posted. */
export const reading = internalQuery({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<DiscussionReading> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    const round = await latestRound(ctx, account._id)
    if (round?.status.kind !== 'discussing') throw new Error(`account ${account._id} has no discussion waiting`)
    const workspace = await workspaceOf(ctx, account)
    return {
      roundId: round._id,
      account: accountBriefOf(account),
      sponsorName: workspace.sponsorName,
      sponsorPitch: workspace.sponsorPitch,
      problems: (await researchFor(ctx, account._id, Date.now())).problems,
      material: await discussionMaterial(ctx, account, Date.now()),
    }
  },
})

export const close = internalMutation({
  args: {
    roundId: v.id('suggestionRounds'),
    turns: v.array(discussionTurnValidator),
    suggestions: v.array(storedSuggestionValidator),
    mock: v.boolean(),
  },
  handler: async (ctx, args) => closeRound(ctx, args.roundId, args),
})

export const fail = internalMutation({
  args: { roundId: v.id('suggestionRounds'), error: v.string() },
  handler: async (ctx, args) => failRound(ctx, args.roundId, args.error),
})
