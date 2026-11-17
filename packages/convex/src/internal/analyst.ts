import { v } from 'convex/values'
import { voiceStatsOf } from '@stepradar/shared'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery } from '../_generated/server'
import { accountCountsOf, examplePostsOf, newestOriginalsOf, topOriginalsOf, voiceSampleOf } from '../core/history'
import { accountBriefOf } from '../core/accounts'
import { closeItemsWith } from '../core/checklist'
import { llmProvider, type AccountPostSample } from '../providers/llm'
import { voiceValidator } from '../lib/validators'

/**
 * The analyst (CONTEXT.md, "Agent"): learns the account's voice from its
 * imported posts. The match is its too (internal/match.ts). A thrown error
 * fails the job in dispatch.ts.
 */

/** How many of the account's most engaging originals the analyst marks as examples when it learns the voice. */
const LEARNED_EXAMPLES = 5
/** How many of the top and of the newest originals the model reads verbatim. */
const VOICE_READ_POSTS = 30

/**
 * Learn the voice (docs/plan.md, slice 5). Everything countable comes from
 * the counts kept as posts are imported (shared `voiceStatsOf`), and the
 * examples are the originals with the most likes plus reposts; the language
 * model writes only the language, the summary and the traits, from the top
 * and the newest originals verbatim. Nothing here reads every post, so an
 * archive of any size can be learned from. Learning again replaces the voice
 * and every example mark.
 */
export const learnVoice = internalAction({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<{ language: string; sampleSize: number; examples: number }> => {
    const accountId = args.accountId
    const { account } = await ctx.runQuery(internal.internal.data.getAccount, { accountId })
    const keys = await ctx.runQuery(internal.internal.keys.stored, {})
    const reading: VoiceReading = await ctx.runQuery(internal.internal.analyst.voiceReading, { accountId, read: VOICE_READ_POSTS })
    const stats = voiceStatsOf(voiceSampleOf(reading.counts))
    const draft = await llmProvider(keys).learnVoice({
      account: accountBriefOf(account),
      stats,
      top: reading.top.map(sampleOf),
      newest: reading.newest.map(sampleOf),
    })
    const examples = reading.top.slice(0, LEARNED_EXAMPLES).map((post) => post._id)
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
      exampleIds: examples,
    })
    return { language: draft.language, sampleSize: stats.sampleSize, examples: examples.length }
  },
})

interface VoiceReading {
  /** The account's counts row, null before its first import. */
  counts: Doc<'accountCounts'> | null
  /** The `read` most engaging originals, most engaging first. */
  top: Doc<'accountPosts'>[]
  /** The `read` newest originals that are not among the top, newest first. */
  newest: Doc<'accountPosts'>[]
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

/** The learned voice, and exactly these posts as the examples: every earlier mark is cleared. */
export const storeVoice = internalMutation({
  args: { accountId: v.id('accounts'), voice: voiceValidator, exampleIds: v.array(v.id('accountPosts')) },
  handler: async (ctx, args) => {
    const marked = await examplePostsOf(ctx, args.accountId)
    for (const post of marked) if (!args.exampleIds.includes(post._id)) await ctx.db.patch(post._id, { example: false })
    for (const id of args.exampleIds) {
      const post = await ctx.db.get(id)
      if (!post || post.accountId !== args.accountId) throw new Error(`account post ${id} is not ${args.accountId}'s`)
      await ctx.db.patch(id, { example: true })
    }
    await ctx.db.patch(args.accountId, { voice: args.voice })
    await closeItemsWith(ctx, args.accountId, 'learn_voice', Date.now())
  },
})

function sampleOf(post: Doc<'accountPosts'>): AccountPostSample {
  return { parts: post.parts, lang: post.lang ?? null, likes: post.likes, reposts: post.reposts }
}
