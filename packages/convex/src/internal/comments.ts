import { v } from 'convex/values'
import { COMMENT_WINDOW_MS, placeOf, sameHandle, type ReadCommentsAsk, type RequestAnswer } from '@stepradar/shared'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import {
  commentTargets,
  commentsToAnswer,
  expireComments,
  knownComments,
  storeComments,
  type CommentTarget,
  type HeardComment,
} from '../core/comments'
import { refusal } from '../lib/errors'
import { providersMode } from '../lib/env'
import { heardCommentValidator } from '../lib/validators'
import { cannotRead, platformReader, type PlatformComment, type PlatformReader } from '../providers/platforms'
import { listens } from '../core/budget'
import { extensionReader, keepRulesRead } from './listening'
import { judgeAndStore, type HeardResult } from './replies'
import { asksDeadline } from '../core/model'

/**
 * The researcher's comment poll (docs/plan.md, slice 6): the comments under
 * the account's items posted within COMMENT_WINDOW_MS, read by its reader.
 * On Reddit the extension reads them instead (`hear`). Reading only.
 */
export const poll = internalAction({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<CommentsHeard> => {
    const asksBy = asksDeadline(Date.now())
    const accountId = args.accountId
    const { account, workspace } = await ctx.runQuery(internal.internal.data.getAccount, { accountId })
    const reader = platformReader(placeOf(account))
    // The schedule queues this only for a reader that reads comments, so one that cannot changed since.
    const readComments = reader.comments
    if (!readComments) throw refusal(cannotRead(placeOf(account), 'comments'))
    const now = Date.now()
    const { items, known } = await ctx.runQuery(internal.internal.comments.toRead, { accountId })
    const ids = items.map((item) => item.externalId)
    const read = ids.length > 0 ? await readComments({ items: ids, since: now - COMMENT_WINDOW_MS, known: new Set(known) }) : []
    // A comment is said where the item it answers is, when its reader does not say (a forum's post names no category).
    const whereSaid = new Map(items.map((item) => [item.externalId, item.community]))
    const heard = read.map((comment) => ({ comment, itemCommunity: whereSaid.get(comment.parentId) ?? null }))
    return storeAndAnswer(ctx, { account, workspace, reader }, heard, asksBy)
  },
})

/**
 * Hears the replies the extension read under the operator's comments in one
 * Reddit thread (ADR 0010, decision 3), as the poll hears a reader's: only a
 * reply right under one of the comments the request named is one of the
 * account's comments, and the subreddit's rules it brought are kept.
 */
export const hear = internalAction({
  args: { accountId: v.id('accounts'), requestId: v.id('requests') },
  handler: async (ctx, args): Promise<CommentsHeard> => {
    const asksBy = asksDeadline(Date.now())
    const { account, workspace } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: args.accountId })
    const { ask, answer } = await ctx.runQuery(internal.internal.comments.answeredRead, { requestId: args.requestId })
    const read = answer.rules === null ? [] : [{ subreddit: ask.subreddit, rules: answer.rules }]
    const items = new Set(ask.items.map((item) => item.externalId))
    const heard = answer.replies
      .filter((reply) => items.has(reply.parentId))
      .map((reply) => ({
        comment: {
          externalId: reply.externalId,
          parentId: reply.parentId,
          author: { handle: reply.author, name: reply.author },
          text: reply.text,
          url: reply.url,
          community: ask.subreddit,
          at: reply.postedAt,
        },
        itemCommunity: null,
      }))
    const result = await storeAndAnswer(ctx, { account, workspace, reader: extensionReader(account, read) }, heard, asksBy)
    await keepRulesRead(ctx, account, read, asksBy)
    return result
  },
})

/** What a read of comments did: how many it heard, and the pass that drafted their answers; none while replies are off. */
type CommentsHeard = { comments: number; drafting: HeardResult | null }

/**
 * Stores the comments heard, each once; the operator's own words under their
 * items (a reply in their own thread) are no comment to answer. Then every
 * waiting comment with no answer yet goes down the listener's path to an
 * answer draft, while the account answers people (a reply budget above 0);
 * with replies off, the operator answers it in their own words.
 */
async function storeAndAnswer(
  ctx: ActionCtx,
  source: { account: Doc<'accounts'>; workspace: Doc<'workspaces'>; reader: PlatformReader },
  read: { comment: PlatformComment; itemCommunity: string | null }[],
  asksBy: number
): Promise<CommentsHeard> {
  const { account } = source
  const heard = read
    .filter(({ comment }) => !sameHandle(comment.author.handle, account.handle))
    .map(({ comment, itemCommunity }) => ({ thread: heardOf(comment, itemCommunity), inReplyTo: comment.parentId }))
  await ctx.runMutation(internal.internal.comments.store, { accountId: account._id, heard, mock: providersMode() === 'mock' })
  if (!listens(account)) return { comments: heard.length, drafting: null }
  const unanswered: HeardComment[] = await ctx.runQuery(internal.internal.comments.unanswered, { accountId: account._id })
  const drafting = unanswered.length === 0 ? null : await judgeAndStore(ctx, source, unanswered, asksBy)
  return { comments: heard.length, drafting }
}

/** A comment as the listener's path hears it: a thread under the account's item, said where the platform says, else where the item was. */
function heardOf(comment: PlatformComment, itemCommunity: string | null): HeardComment {
  return {
    origin: 'comment',
    externalId: comment.externalId,
    url: comment.url,
    title: null,
    text: comment.text,
    postedAt: comment.at,
    author: comment.author,
    reach: null,
    community: comment.community ?? itemCommunity,
  }
}

/** The account's items to read under, and the comments read before. */
export const toRead = internalQuery({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<{ items: CommentTarget[]; known: string[] }> => ({
    items: await commentTargets(ctx, args.accountId, Date.now()),
    known: await knownComments(ctx, args.accountId, Date.now()),
  }),
})

/** The comments the extension read in one Reddit thread, with what it was asked. */
export const answeredRead = internalQuery({
  args: { requestId: v.id('requests') },
  handler: async (ctx, args): Promise<{ ask: ReadCommentsAsk; answer: Extract<RequestAnswer, { kind: 'read_comments' }> }> => {
    const request = await ctx.db.get(args.requestId)
    if (request?.status.kind !== 'answered') throw new Error(`request ${args.requestId} is not answered`)
    const { ask } = request
    const answer = request.status.answer
    if (ask.kind !== 'read_comments' || answer.kind !== 'read_comments') throw new Error(`request ${args.requestId} read no comments`)
    return { ask, answer }
  },
})

export const unanswered = internalQuery({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<HeardComment[]> => commentsToAnswer(ctx, args.accountId),
})

export const store = internalMutation({
  args: {
    accountId: v.id('accounts'),
    heard: v.array(v.object({ thread: heardCommentValidator, inReplyTo: v.string() })),
    mock: v.boolean(),
  },
  handler: async (ctx, args): Promise<void> => {
    const now = Date.now()
    await expireComments(ctx, args.accountId, now)
    await storeComments(ctx, args.accountId, args.heard, { now, mock: args.mock })
  },
})
