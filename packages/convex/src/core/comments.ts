import {
  COMMENT_STATUS_OF_ANSWER,
  COMMENT_WINDOW_MS,
  REPLY_FRESH_MS,
  postedItemOf,
  redditPostOf,
  subredditName,
  type HeardThread,
  type ReadCommentsAsk,
  type ReplyStatus,
} from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { communitiesToRead } from './communities'
import { askExtension } from './requests'

/**
 * Comments (shared comments.ts): which of the account's items the comment
 * poll reads under, the comments it stores, which of them still need an
 * answer drafted, and how each one's status follows its answer.
 */

type Reader = { db: QueryCtx['db'] }

/** A comment as the listener's path hears it: a thread to answer. */
export type HeardComment = HeardThread & { origin: 'comment' }

/** One of the account's items to read the comments under: its id on the platform, its link, and where it was said. */
export interface CommentTarget {
  externalId: string
  url: string | null
  community: string | null
}

/**
 * The account's items posted within COMMENT_WINDOW_MS, each once: its posted
 * replies with their id, and the items the match kept, which hold what it
 * posted without a draft, each with the community it was said in.
 */
export async function commentTargets(ctx: Reader, accountId: Id<'accounts'>, now: number): Promise<CommentTarget[]> {
  const since = now - COMMENT_WINDOW_MS
  const replies = await ctx.db
    .query('replies')
    .withIndex('by_account_posted', (q) => q.eq('accountId', accountId).gte('posted.at', since))
    .collect()
  const items = await ctx.db
    .query('accountItems')
    .withIndex('by_account_posted', (q) => q.eq('accountId', accountId).gte('postedAt', since))
    .collect()
  const targets = new Map<string, CommentTarget>()
  const add = (externalId: string, url: string | null | undefined, community: string | null | undefined) => {
    const known = targets.get(externalId)
    if (known === undefined || known.community === null) {
      targets.set(externalId, { externalId, url: url ?? known?.url ?? null, community: community ?? null })
    }
  }
  for (const reply of replies) {
    const item = postedItemOf(reply.posted)
    if (item) add(item.externalId, item.url, reply.thread.community)
  }
  for (const row of items) add(row.externalId, row.url, row.community)
  return [...targets.values()]
}

/**
 * Asks the extension to read the replies under the account's Reddit comments
 * posted within COMMENT_WINDOW_MS (ADR 0010, decision 3): one ask per thread,
 * naming each of the operator's comments in it, with the subreddit's rules
 * where they were not read this week. A thread already asked for and not yet
 * answered is not asked twice (core/requests.ts). Only a comment has replies
 * to read under it, by its link: a link to the thread itself names none.
 * Returns how many threads it asked about.
 */
export async function askToReadComments(ctx: MutationCtx, account: Doc<'accounts'>, now: number): Promise<number> {
  const threads = new Map<string, Omit<ReadCommentsAsk, 'rules'>>()
  for (const target of await commentTargets(ctx, account._id, now)) {
    if (!target.externalId.startsWith('t1_') || target.url === null) continue
    const threadId = redditPostOf(target.url)
    const subreddit = target.community ?? subredditName(target.url)
    if (threadId === null || subreddit === null) continue
    const thread = threads.get(threadId) ?? { threadId, subreddit, items: [] }
    thread.items.push({ externalId: target.externalId, url: target.url })
    threads.set(threadId, thread)
  }
  const subreddits = [...new Set([...threads.values()].map((thread) => thread.subreddit))]
  const rulesToRead = await communitiesToRead(ctx, account._id, subreddits, now)
  for (const thread of threads.values()) {
    await askExtension(ctx, account._id, { kind: 'read_comments', ...thread, rules: rulesToRead.includes(thread.subreddit) }, now)
  }
  return threads.size
}

/** The ids of the comments the poll stored within COMMENT_WINDOW_MS, which a reader skips reading again. */
export async function knownComments(ctx: Reader, accountId: Id<'accounts'>, now: number): Promise<string[]> {
  const rows = await ctx.db
    .query('comments')
    .withIndex('by_account_posted', (q) => q.eq('accountId', accountId).gte('postedAt', now - COMMENT_WINDOW_MS))
    .collect()
  return rows.map((row) => row.externalId)
}

/** Whether the comment `externalId` still waits for its answer: one the operator let go or answered meanwhile gets none. */
export async function commentWaits(ctx: Reader, accountId: Id<'accounts'>, externalId: string): Promise<boolean> {
  return (await commentOf(ctx, accountId, externalId))?.status === 'new'
}

/** One of the account's comments by the platform's id; null when no poll stored it. */
function commentOf(ctx: Reader, accountId: Id<'accounts'>, externalId: string): Promise<Doc<'comments'> | null> {
  return ctx.db
    .query('comments')
    .withIndex('by_account_external', (q) => q.eq('accountId', accountId).eq('externalId', externalId))
    .first()
}

/**
 * Stores the comments heard, each once: waiting for its answer while it is
 * fresh enough to answer (shared REPLY_FRESH_MS), let go when the poll first
 * reads it later than that, so a comment days old gets no draft.
 */
export async function storeComments(
  ctx: MutationCtx,
  accountId: Id<'accounts'>,
  heard: { thread: HeardComment; inReplyTo: string }[],
  args: { now: number; mock: boolean }
): Promise<void> {
  for (const { thread, inReplyTo } of heard) {
    if ((await commentOf(ctx, accountId, thread.externalId)) !== null) continue
    const isFresh = args.now - thread.postedAt <= REPLY_FRESH_MS.comment
    await ctx.db.insert('comments', {
      accountId,
      externalId: thread.externalId,
      inReplyTo,
      author: thread.author,
      text: thread.text,
      url: thread.url,
      community: thread.community ?? undefined,
      postedAt: thread.postedAt,
      status: isFresh ? 'new' : 'let_go',
      heardAt: args.now,
      mock: args.mock,
    })
  }
}

/**
 * The account's waiting comments with no answer yet, as threads for the
 * listener's path: a pass that failed, or left one out until its
 * community's rules can be read, is taken up by the next poll.
 */
export async function commentsToAnswer(ctx: Reader, accountId: Id<'accounts'>): Promise<HeardComment[]> {
  const waiting = await ctx.db
    .query('comments')
    .withIndex('by_account_status', (q) => q.eq('accountId', accountId).eq('status', 'new'))
    .collect()
  const unanswered: HeardComment[] = []
  for (const comment of waiting) {
    const answer = await ctx.db
      .query('replies')
      .withIndex('by_account_target', (q) => q.eq('accountId', accountId).eq('inReplyTo', comment.externalId))
      .first()
    if (answer === null) unanswered.push(heardOf(comment))
  }
  return unanswered
}

function heardOf(comment: Doc<'comments'>): HeardComment {
  return {
    origin: 'comment',
    externalId: comment.externalId,
    url: comment.url,
    title: null,
    text: comment.text,
    postedAt: comment.postedAt,
    author: comment.author,
    reach: null,
    community: comment.community ?? null,
    comments: null,
  }
}

/**
 * A comment follows its answer (shared COMMENT_STATUS_OF_ANSWER): waiting
 * while the answer is, answered when it went out, let go when it was passed
 * on. One the operator answered stays answered.
 */
export async function followAnswer(
  ctx: MutationCtx,
  accountId: Id<'accounts'>,
  commentId: string,
  answer: ReplyStatus | null
): Promise<void> {
  const comment = await commentOf(ctx, accountId, commentId)
  if (comment === null || comment.status === 'answered') return
  const status = answer === null ? 'let_go' : COMMENT_STATUS_OF_ANSWER[answer]
  if (status !== comment.status) await ctx.db.patch(comment._id, { status })
}

/**
 * The account's waiting comments with no answer, past the time a comment
 * stays fresh (shared REPLY_FRESH_MS), are let go: no pass drafted one in
 * time (replies off, the account paused, the community's rules unread), and
 * an answer now would come too late.
 */
export async function expireComments(ctx: MutationCtx, accountId: Id<'accounts'>, now: number): Promise<number> {
  const waiting = await ctx.db
    .query('comments')
    .withIndex('by_account_status', (q) => q.eq('accountId', accountId).eq('status', 'new'))
    .collect()
  let expired = 0
  for (const comment of waiting) {
    if (now - comment.postedAt <= REPLY_FRESH_MS.comment) continue
    const answer = await ctx.db
      .query('replies')
      .withIndex('by_account_target', (q) => q.eq('accountId', accountId).eq('inReplyTo', comment.externalId))
      .first()
    if (answer !== null) continue
    await ctx.db.patch(comment._id, { status: 'let_go' })
    expired += 1
  }
  return expired
}

/** The account's comments among `externalIds` are answered: an item of the operator's under each went out, drafted or not. */
export async function answerComments(ctx: MutationCtx, accountId: Id<'accounts'>, externalIds: string[]): Promise<number> {
  let answered = 0
  for (const externalId of new Set(externalIds)) {
    const comment = await commentOf(ctx, accountId, externalId)
    if (comment === null || comment.status === 'answered') continue
    await ctx.db.patch(comment._id, { status: 'answered' })
    answered += 1
  }
  return answered
}
