import { accountTitle, communityLabel, parseThreadLink, placeLabel, placeOf, webSiteOf } from '@stepradar/shared'
import { v } from 'convex/values'
import type { Id } from '../_generated/dataModel'
import { mutation, query, action, type ActionCtx } from '../_generated/server'
import { listens } from '../core/budget'
import { askForReply, markReplyPosted, openReply, repliesView, skipReply } from '../core/replies'
import { enqueueJob } from '../jobs/queue'
import { cannotRead } from '../providers/platforms'
import { refusal } from '../lib/errors'
import { skipWhyValidator } from '../lib/validators'
import { accountRefOf } from '../core/accounts'
import { accountReader } from '../core/connections'
import { classifierProvider, classifyBriefOf } from '../providers/classifier'
import { internal } from '../_generated/api'
import { readCommunityRules } from '../internal/communities'
import { actionReader } from '../internal/connections'
import { askToListen, listensThroughExtension, noSubreddits } from '../core/listening'

/** The replies page: the account's replies by where they stand, and today's budget. */
export const list = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) return null
    const reader = await accountReader(ctx, account)
    return {
      account: { ...accountRefOf(account), paused: account.paused },
      // Whether the listener searches the account's platform; where it cannot, pasting a thread is how a reply starts.
      searches: reader.search !== undefined,
      ...(await repliesView(ctx, account, Date.now())),
    }
  },
})

/** The operator posted a draft by hand, in these words; the link, when given, names the item the comments under it are read from. */
export const markPosted = mutation({
  args: { replyId: v.id('replies'), text: v.string(), url: v.optional(v.string()) },
  handler: async (ctx, args): Promise<void> => {
    await markReplyPosted(ctx, args.replyId, { text: args.text, url: args.url }, Date.now())
  },
})

/** The operator passes on a draft. */
export const skip = mutation({
  // Why, on a found or pasted thread; an answer to a comment is let go with no reason.
  args: { replyId: v.id('replies'), why: v.optional(skipWhyValidator) },
  handler: async (ctx, args): Promise<void> => {
    await skipReply(ctx, args.replyId, args.why)
  },
})

/** The operator asks for a reply to a post the account passed on; the writer drafts one for them. */
export const ask = mutation({
  args: { replyId: v.id('replies') },
  handler: async (ctx, args): Promise<void> => {
    await askForReply(ctx, args.replyId)
  },
})

/** Listen now instead of at the next hourly sweep. */
export const listenNow = mutation({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    if (!listens(account)) throw refusal(`${accountTitle(account)} answers nobody: give it a reply budget above 0 first.`)
    if (listensThroughExtension(account)) {
      if ((await askToListen(ctx, account, Date.now())) === 0) throw refusal(noSubreddits(account))
      return
    }
    const reader = await accountReader(ctx, account)
    if (!reader.search) throw refusal(cannotRead(placeOf(account), 'search'))
    await enqueueJob(ctx, { kind: 'listen', accountId: account._id })
  },
})

/** The daily web search, now: what the operator asks for after setting the key or changing the product profile. */
export const searchWebNow = mutation({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args) => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    if (!listens(account)) throw refusal(`${accountTitle(account)} answers nobody: give it a reply budget above 0 first.`)
    if (webSiteOf(placeOf(account)) === null) throw refusal(`The web search does not look on ${placeLabel(placeOf(account))}.`)
    return enqueueJob(ctx, { kind: 'web_search', accountId: account._id })
  },
})

/**
 * Answer a thread the listener cannot hear (on X and LinkedIn, where no
 * reader searches): its link and the text to answer become a reply the
 * operator asked for, which the writer drafts. Where the link names no
 * community, the reader says where the thread was said, when it can (a
 * forum topic's category).
 */
export const pasteThread = action({
  args: { accountId: v.id('accounts'), url: v.string(), text: v.string(), rules: v.optional(v.string()) },
  handler: async (ctx, args): Promise<Id<'replies'>> => hearPasted(ctx, args),
})

/** A thread the operator pasted, by its link and its text, heard as a reply they asked for. */
async function hearPasted(
  ctx: ActionCtx,
  args: { accountId: Id<'accounts'>; url: string; text: string; rules?: string }
): Promise<Id<'replies'>> {
  const { account, workspace, connection } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: args.accountId })
  const parsed = parseThreadLink(placeOf(account), args.url)
  if (parsed.kind === 'invalid') throw refusal(parsed.problem)
  const givenRules = args.rules === undefined ? null : args.rules.trim()
  if (givenRules === '') throw refusal('Paste the community’s rules, or leave the field empty.')
  const keys = await ctx.runQuery(internal.internal.keys.stored, {})
  const reader = actionReader(ctx, account, connection, keys)
  const said = parsed.community ?? (reader.community ? await reader.community(parsed.externalId) : null)
  const link = { ...parsed, community: said }
  if (link.community === null && givenRules !== null) throw refusal('This thread names no community, so it takes no rules.')
  // The writer answers only where it knows the community's rules (docs/plan.md, ground rule 3).
  if (link.community !== null) {
    // Rules the operator copied from the community's page are read in place of the reader's, which may not read them (Reddit without the app's keys).
    const rulesFrom = givenRules === null ? reader : { ...reader, rules: async () => givenRules }
    const { unread } = await readCommunityRules(ctx, { account, reader: rulesFrom, keys }, [link.community])
    const [failed] = unread
    if (failed) {
      const label = communityLabel(account.platform, failed.name)
      throw refusal(`Stepradar could not read the rules of ${label}: ${failed.error} Paste them with the thread instead.`)
    }
  }
  const text = args.text.trim()
  if (text === '') throw refusal('Paste the text you want to answer.')
  // A pasted thread is the operator's own pick, read for the niche only: the examples sort found threads.
  const [read] = await classifierProvider(keys).classify(classifyBriefOf(account, workspace, [{ origin: 'pasted', text }], []))
  if (read === undefined) throw new Error('the classifier read no pasted thread')
  return ctx.runMutation(internal.internal.replies.storePastedMutation, { accountId: account._id, link, text, fit: read.fit })
}

/**
 * A reply to a thread the classifier dropped, which the operator wants all
 * the same (core/dropped.ts): the writer answers only where it knows the
 * community's rules, so they are read first, as for a pasted thread.
 */
export const draftDropped = action({
  args: { droppedId: v.id('droppedThreads') },
  handler: async (ctx, args): Promise<Id<'replies'>> => {
    const row = await ctx.runQuery(internal.internal.replies.droppedRow, { droppedId: args.droppedId })
    const community = row.thread.community
    if (!row.snippet && community !== null) {
      const { account, connection } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: row.accountId })
      const keys = await ctx.runQuery(internal.internal.keys.stored, {})
      const reader = actionReader(ctx, account, connection, keys)
      const [failed] = (await readCommunityRules(ctx, { account, reader, keys }, [community])).unread
      if (failed) {
        const label = communityLabel(account.platform, failed.name)
        throw refusal(`Stepradar could not read the rules of ${label}: ${failed.error} Paste the thread with its rules instead.`)
      }
    }
    return ctx.runMutation(internal.internal.replies.replyFromDroppedMutation, { droppedId: args.droppedId })
  },
})

/** The operator copied a draft or opened the thread it answers. */
export const opened = mutation({
  args: { replyId: v.id('replies') },
  handler: async (ctx, args) => openReply(ctx, args.replyId, Date.now()),
})
