import type { HeardThread, RedditPost, RequestAnswer } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import { listens } from '../core/budget'
import { sameCommunity } from '../core/communities'
import type { ProviderKeys } from '../core/keys'
import { hearRead } from '../core/replies'
import { providersMode } from '../lib/env'
import { heardFitValidator, replyThreadValidator } from '../lib/validators'
import { classifierProvider, classifyBriefOf } from '../providers/classifier'
import type { PlatformReader } from '../providers/platforms'
import { readCommunityRules } from './communities'
import { judgeAndStore, type HeardResult } from './replies'

/**
 * Listening through the extension (ADR 0009, decision 4): a listen job that
 * carries a request hears what the extension read, the way a sweep hears
 * what a reader found (internal/replies.ts `judgeAndStore`).
 */

/** A request to read, answered: a post is heard where it is answered (core/posting.ts), never by a listen job. */
type Answered = {
  ask: Exclude<Doc<'requests'>['ask'], { kind: 'post_reply' }>
  answer: Exclude<RequestAnswer, { kind: 'post_reply' }>
}

/** A request the extension answered, with what it read. */
export const answeredRequest = internalQuery({
  args: { requestId: v.id('requests') },
  handler: async (ctx, args): Promise<Answered> => {
    const request = await ctx.db.get(args.requestId)
    if (request?.status.kind !== 'answered') throw new Error(`request ${args.requestId} is not answered`)
    const { ask } = request
    const answer = request.status.answer
    if (ask.kind === 'post_reply' || answer.kind === 'post_reply') throw new Error(`request ${args.requestId} is a post, not a read`)
    return { ask, answer }
  },
})

/** A post the extension read whole, as the listener hears it: found by its sweep, or by the web search. */
function heardFromReddit(post: RedditPost, origin: 'search' | 'web'): HeardThread {
  const { score, ...thread } = post
  return { ...thread, reach: score, origin }
}

/**
 * What stands in for Reddit's reader: the subreddit's rules, when the
 * request asked for them and the extension could read them. Any other
 * community's rules are unread, so its posts wait for a sweep that reads them.
 */
function extensionReader(account: Doc<'accounts'>, request: Answered): PlatformReader {
  return {
    platform: account.platform,
    name: 'extension',
    rules: async (community) => {
      if (!sameCommunity(community, request.ask.subreddit) || request.answer.rules === null) {
        throw new Error(`The extension did not read the rules of r/${community}.`)
      }
      return request.answer.rules
    },
  }
}

/** What hearing one thread read whole did, in the words a sweep's result uses (core/jobs.ts `jobOutcome`). */
type ThreadHeard = { read: number; kept: number; switchers: number }

/** Hears what the extension read: one subreddit's new posts, judged and kept like a sweep's, or one thread found on the web, read whole. */
export const hear = internalAction({
  args: { accountId: v.id('accounts'), requestId: v.id('requests') },
  handler: async (ctx, args): Promise<HeardResult | ThreadHeard | { skipped: string }> => {
    const { account, workspace } = await ctx.runQuery(internal.internal.data.getAccount, { accountId: args.accountId })
    if (!listens(account)) return { skipped: 'replies are off' }
    const keys = await ctx.runQuery(internal.internal.keys.stored, {})
    const request = await ctx.runQuery(internal.internal.listening.answeredRequest, { requestId: args.requestId })
    if (request.answer.kind === 'read_thread') return hearThread(ctx, { account, workspace, keys }, request, request.answer.post)
    const known = new Set(await ctx.runQuery(internal.internal.replies.droppedKnown, { accountId: args.accountId }))
    const heard = request.answer.posts.filter((post) => !known.has(post.externalId)).map((post) => heardFromReddit(post, 'search'))
    return judgeAndStore(ctx, { account, workspace, reader: extensionReader(account, request), keys }, heard)
  },
})

/**
 * A thread the web search found, read whole: its community's rules first,
 * since the writer answers only where it knows them, then the classifier on
 * the whole text, for whether its author is stuck with a competitor; then
 * its reply goes to the writer. The snippet already kept it, so the
 * classifier's read does not drop it here, as for a paste.
 */
async function hearThread(
  ctx: ActionCtx,
  source: { account: Doc<'accounts'>; workspace: Doc<'workspaces'>; keys: ProviderKeys },
  request: Answered,
  post: RedditPost | null
): Promise<ThreadHeard | { skipped: string }> {
  const { account, workspace, keys } = source
  if (post === null) return { skipped: 'Reddit no longer shows the thread' }
  const { unread } = await readCommunityRules(ctx, { account, reader: extensionReader(account, request), keys }, [request.ask.subreddit])
  const [failed] = unread
  if (failed) return { skipped: `the rules of r/${failed.name} could not be read: it waits for your paste` }
  const heard = heardFromReddit(post, 'web')
  const examples = await ctx.runQuery(internal.internal.replies.examplesOf, { accountId: account._id })
  const [read] = await classifierProvider(ctx, keys).classify(
    classifyBriefOf(account, workspace, [{ origin: 'web', text: `${post.title}\n\n${post.text}` }], examples)
  )
  if (read === undefined) throw new Error('the classifier read no thread')
  const switchers: number = await ctx.runMutation(internal.internal.replies.storeSwitchersMutation, {
    accountId: account._id,
    found: read.stuckWith === null ? [] : [{ post: heard, stuckWith: read.stuckWith }],
    mock: providersMode() === 'mock',
  })
  const { origin: _origin, externalId, comments: _comments, names: _names, postedAt, author, ...thread } = heard
  const moved: boolean = await ctx.runMutation(internal.internal.listening.hearReadMutation, {
    accountId: account._id,
    externalId,
    thread: { ...thread, postedAt, author },
    fit: read.fit,
  })
  return { read: 1, kept: moved ? 1 : 0, switchers }
}

export const hearReadMutation = internalMutation({
  args: { accountId: v.id('accounts'), externalId: v.string(), thread: replyThreadValidator, fit: heardFitValidator },
  handler: async (ctx, args): Promise<boolean> => {
    const { accountId, ...read } = args
    return hearRead(ctx, accountId, read, Date.now())
  },
})
