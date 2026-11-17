import { accountTitle, communityLabel, parseThreadLink, placeLabel, placeOf } from '@stepradar/shared'
import { v } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import { mutation, query, action, type ActionCtx } from '../_generated/server'
import { listens } from '../core/formats'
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
      // Whether the analyst reads a posted reply's numbers there; where it cannot, the page says so instead of waiting.
      readsCounts: reader.counts !== undefined,
      ...(await repliesView(ctx, account, Date.now())),
    }
  },
})

/** The operator posted a draft by hand, in these words; the link, when given, is how the analyst finds its numbers. */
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
    const reader = await accountReader(ctx, account)
    if (!reader.search) throw refusal(cannotRead(placeOf(account), 'search'))
    return enqueueJob(ctx, { kind: 'listen', accountId: account._id })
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
  handler: async (ctx, args): Promise<Id<'replies'>> => hearPicked(ctx, args),
})

/**
 * Answer the thread of a signal (the Signals page, and a suggestion to
 * reply): the reader reads the whole thread, which the signal keeps only the
 * first lines of, and it becomes a reply the operator asked for, like a
 * pasted thread. Where no reader reads it, the operator pastes it instead.
 */
export const answerSignal = action({
  args: { signalId: v.id('signals') },
  handler: async (ctx, args): Promise<Id<'replies'>> => {
    const signal: Doc<'signals'> | null = await ctx.runQuery(internal.internal.replies.signalOf, { signalId: args.signalId })
    if (signal === null) throw refusal('This signal is gone: it aged out or its account was deleted.')
    const { account, connection } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: signal.accountId })
    const place = placeOf(account)
    const parsed = parseThreadLink(place, signal.url)
    if (parsed.kind !== 'link') throw refusal(`${accountTitle(account)} cannot answer this one: it is no thread on ${placeLabel(place)}.`)
    const keys = await ctx.runQuery(internal.internal.keys.stored, {})
    const read = actionReader(ctx, account, connection, keys).text
    if (!read) throw refusal(`Stepradar cannot read threads on ${placeLabel(place)}: open the thread and paste it on the replies page.`)
    const text = await read(parsed.externalId)
    if (text === null) throw refusal(`This thread is gone from ${placeLabel(place)}.`)
    const title = signal.title.trim()
    return hearPicked(ctx, { accountId: account._id, url: signal.url, text: title === '' ? text : `${title}\n\n${text}` })
  },
})

/** A thread the operator picked, by its link and its text, heard as a reply they asked for (`pasteThread`, `answerSignal`). */
async function hearPicked(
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

/** The operator copied a draft or opened the thread it answers. */
export const opened = mutation({
  args: { replyId: v.id('replies') },
  handler: async (ctx, args) => openReply(ctx, args.replyId, Date.now()),
})
