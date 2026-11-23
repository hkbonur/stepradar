import { v } from 'convex/values'
import { voiceStatsOf } from '@stepradar/shared'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery } from '../_generated/server'
import { accountCountsOf, newestOriginalsOf, topOriginalsOf, voiceSampleOf } from '../core/history'
import { accountBriefOf } from '../core/accounts'
import { closeItemsWith } from '../core/checklist'
import { llmProvider, type AccountItemSample } from '../providers/llm'
import { voiceValidator } from '../lib/validators'

/**
 * The analyst (CONTEXT.md, "Agent"): learns the account's voice from its
 * imported posts. The match is its too (internal/match.ts). A thrown error
 * fails the job in dispatch.ts.
 */

/** How many of the top and of the newest originals the model reads verbatim. */
const VOICE_READ_POSTS = 30

/**
 * Learn the voice (docs/plan.md, slice 5). Everything countable comes from
 * the counts kept as posts are imported (shared `voiceStatsOf`); the
 * language model writes only the language, the summary and the traits, from
 * the top and the newest originals verbatim. Nothing here reads every post,
 * so an archive of any size can be learned from. Learning again replaces the
 * voice.
 */
export const learnVoice = internalAction({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<{ language: string; sampleSize: number }> => {
    const accountId = args.accountId
    const { account } = await ctx.runQuery(internal.internal.data.getAccount, { accountId })
    const keys = await ctx.runQuery(internal.internal.keys.stored, {})
    const reading: VoiceReading = await ctx.runQuery(internal.internal.analyst.voiceReading, { accountId, read: VOICE_READ_POSTS })
    const stats = voiceStatsOf(voiceSampleOf(reading.counts))
    const draft = await llmProvider(ctx, keys).learnVoice({
      account: accountBriefOf(account),
      stats,
      top: reading.top.map(sampleOf),
      newest: reading.newest.map(sampleOf),
    })
    await ctx.runMutation(internal.internal.analyst.storeVoice, {
      accountId,
      voice: {
        ...draft,
        lengthMix: stats.lengthMix,
        emoji: stats.emoji,
        hashtags: stats.hashtags,
        sampleSize: stats.sampleSize,
        learnedAt: Date.now(),
      },
    })
    return { language: draft.language, sampleSize: stats.sampleSize }
  },
})

interface VoiceReading {
  /** The account's counts row, null before its first import. */
  counts: Doc<'accountCounts'> | null
  /** The `read` most engaging originals, most engaging first. */
  top: Doc<'accountItems'>[]
  /** The `read` newest originals that are not among the top, newest first. */
  newest: Doc<'accountItems'>[]
}

/** What the analyst learns a voice from, in one read: the counts, and the originals the model reads verbatim. */
export const voiceReading = internalQuery({
  args: { accountId: v.id('accounts'), read: v.number() },
  handler: async (ctx, args): Promise<VoiceReading> => {
    const counts = await accountCountsOf(ctx, args.accountId)
    const top = await topOriginalsOf(ctx, args.accountId, args.read)
    const topIds = new Set(top.map((post) => post._id))
    // Every top post can be among the newest too, so reading that many more still leaves `read` others.
    const newest = (await newestOriginalsOf(ctx, args.accountId, args.read + top.length))
      .filter((post) => !topIds.has(post._id))
      .slice(0, args.read)
    return { counts, top, newest }
  },
})

/** The learned voice, kept on the account. */
export const storeVoice = internalMutation({
  args: { accountId: v.id('accounts'), voice: voiceValidator },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.accountId, { voice: args.voice })
    await closeItemsWith(ctx, args.accountId, 'learn_voice', Date.now())
  },
})

function sampleOf(post: Doc<'accountItems'>): AccountItemSample {
  return { parts: post.parts, lang: post.lang ?? null, likes: post.likes, reposts: post.reposts }
}
