import { DAY_MS, POSTS_PER_COMMUNITY_PER_DAY, plainWords, replyProblems, type RequestAnswer } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import { communitiesOf, sameCommunity } from './communities'
import { disclosureProblems } from './disclosure'
import { tokenHash } from './extension'
import { markPostedByExtension } from './replies'
import { POST_TOO_LATE, askExtension, postTooLate, postsThroughExtension } from './requests'
import { workspaceOf } from './workspace'

/**
 * Submit (ADR 0009, decision 5): the operator approves a draft with one
 * click and the extension posts exactly that text. Every word still passes
 * the disclosure rules, a community takes a few replies a day from an
 * account at most, a reply is posted once, and only the studio that holds
 * the studio key can ask: the backend answers any page on the operator's
 * machine, and a page on another site must not post from their account.
 */

type Reader = { db: QueryCtx['db'] }

/** Keeps the key of the first studio that asks; any later one is refused, so a page that asks first after setup gets nothing. */
export async function claimStudioKey(ctx: MutationCtx, key: string, now: number): Promise<void> {
  if ((await ctx.db.query('studio').first()) !== null) {
    throw refusal(
      'This Stepradar has a studio key already, kept in the browser that claimed it. To move it, run `npx convex run internal/posting:resetStudioKey` and reload.'
    )
  }
  await ctx.db.insert('studio', { keyHash: await tokenHash(key), createdAt: now })
}

async function requireStudioKey(ctx: Reader, key: string): Promise<void> {
  const studio = await ctx.db.query('studio').first()
  if (studio === null || studio.keyHash !== (await tokenHash(key))) {
    throw refusal('This page does not hold the studio key, so it cannot post: open the studio in the browser that claimed it.')
  }
}

type PostRequest = Doc<'requests'> & { ask: Extract<Doc<'requests'>['ask'], { kind: 'post_reply' }> }

/** The account's requests to post, newest first: those of the last two weeks, and older ones whose draft still waits (core/requests.ts `forgetRequests`). */
async function postRequestsOf(ctx: Reader, accountId: Id<'accounts'>): Promise<PostRequest[]> {
  const requests = await ctx.db
    .query('requests')
    .withIndex('by_account_ask', (q) => q.eq('accountId', accountId).eq('ask.kind', 'post_reply'))
    .order('desc')
    .collect()
  return requests.filter((request): request is PostRequest => request.ask.kind === 'post_reply')
}

/** How many replies the account posted, or is posting, in a community within the last day. */
async function postedToday(ctx: Reader, accountId: Id<'accounts'>, community: string, now: number): Promise<number> {
  const posted = await ctx.db
    .query('replies')
    .withIndex('by_account_posted', (q) => q.eq('accountId', accountId).gte('posted.at', now - DAY_MS))
    .collect()
  const open = (await postRequestsOf(ctx, accountId)).filter(
    (request) => (request.status.kind === 'queued' || request.status.kind === 'claimed') && !postTooLate(request, now)
  )
  return (
    posted.filter((reply) => reply.thread.community !== null && sameCommunity(reply.thread.community, community)).length +
    open.filter((request) => sameCommunity(request.ask.subreddit, community)).length
  )
}

/**
 * Why Submit cannot post a reply, or null when it can: only on Reddit,
 * through the extension, and only a reply to a thread in a subreddit. The
 * studio offers Post to Reddit where this is null, and Submit refuses with
 * these words where it is not.
 */
export function whyNoSubmit(account: Doc<'accounts'>, reply: Pick<Doc<'replies'>, 'inReplyTo' | 'thread'>): string | null {
  if (!postsThroughExtension(account)) return 'Stepradar posts only on Reddit, through its extension: post this one yourself.'
  // The extension posts in the thread's own box; an answer to a comment belongs under it, which only the operator places.
  if (!reply.inReplyTo.startsWith('t3_')) return 'Stepradar posts only a reply to a thread: answer a comment yourself.'
  if (reply.thread.community === null) return 'This thread is in no subreddit, so the extension cannot post to it.'
  return null
}

/** The operator approves a draft, as they edited it: the extension posts it as a comment on its thread. */
export async function submitReply(
  ctx: MutationCtx,
  args: { replyId: Id<'replies'>; text: string; key: string },
  now: number
): Promise<void> {
  await requireStudioKey(ctx, args.key)
  const reply = await ctx.db.get(args.replyId)
  if (!reply) throw new Error(`reply ${args.replyId} not found`)
  if (reply.status !== 'draft') throw refusal('Only a draft waiting for you can be posted.')
  const account = await ctx.db.get(reply.accountId)
  if (!account) throw new Error(`account ${reply.accountId} not found`)
  const cannot = whyNoSubmit(account, reply)
  if (cannot !== null) throw refusal(cannot)
  const community = reply.thread.community
  if (community === null) throw new Error(`reply ${reply._id} has no subreddit past whyNoSubmit`)
  const latest = (await postRequestsOf(ctx, account._id)).find((request) => request.ask.replyId === reply._id)
  // A post that waited too long for the extension goes no further, so this Submit asks anew rather than finding it open.
  if (latest !== undefined && postTooLate(latest, now)) {
    await ctx.db.patch(latest._id, { status: { kind: 'failed', at: now, error: POST_TOO_LATE } })
  } else if (latest?.status.kind === 'queued' || latest?.status.kind === 'claimed') {
    throw refusal('Stepradar is posting it already.')
  }
  const text = args.text.trim()
  const workspace = await workspaceOf(ctx, account)
  const rules = (await communitiesOf(ctx, account._id)).find((known) => sameCommunity(known.name, community))
  const problems = [
    ...replyProblems(text, account.platform),
    // The operator approves it, so the sponsor dial leaves it to them; the other rules hold (core/disclosure.ts).
    ...disclosureProblems(text, {
      platform: account.platform,
      sponsorName: workspace.sponsorName,
      affiliationLine: account.affiliationLine,
      community: rules === undefined ? null : { name: rules.name, selfPromotion: rules.selfPromotion },
      week: { posted: 0, named: 0 },
      operatorAsked: true,
      threadNamesSponsor: false,
      ranked: reply.origin === 'ranked',
    }),
  ]
  if (problems.length > 0) throw refusal(problems.join(' '))
  if ((await postedToday(ctx, account._id, community, now)) >= POSTS_PER_COMMUNITY_PER_DAY) {
    throw refusal(
      `${account.handle} posted ${POSTS_PER_COMMUNITY_PER_DAY} replies in r/${community} today: post this one tomorrow, or yourself.`
    )
  }
  await askExtension(
    ctx,
    account._id,
    { kind: 'post_reply', replyId: reply._id, threadUrl: reply.thread.url, subreddit: community, text },
    now
  )
}

/** Where a reply the operator submitted stands, for the studio: being posted, failed with why, or posted in other words than approved. */
export type PostingState = { kind: 'posting' } | { kind: 'failed'; error: string } | { kind: 'differs'; approved: string; shown: string }

export async function postingStates(
  ctx: Reader,
  account: Doc<'accounts'>,
  now: number
): Promise<{ submits: boolean; posting: Record<string, PostingState> }> {
  return { submits: postsThroughExtension(account), posting: await postingByReply(ctx, account._id, now) }
}

/** Where each reply the account submitted stands, by the reply's id, from its latest request to post. */
export async function postingByReply(ctx: Reader, accountId: Id<'accounts'>, now: number): Promise<Record<string, PostingState>> {
  const posting: Record<string, PostingState> = {}
  const seen = new Set<string>()
  for (const request of await postRequestsOf(ctx, accountId)) {
    const replyId = request.ask.replyId
    if (seen.has(replyId)) continue
    seen.add(replyId)
    const state = stateOf(request, now)
    if (state !== null) posting[replyId] = state
  }
  return posting
}

/** What the studio says of the latest request to post a reply; nothing once it went out as approved. */
function stateOf(request: PostRequest, now: number): PostingState | null {
  // Chrome closed since Submit: nothing claims it to fail it, so it says so past its time rather than "Posting…" for good.
  if (postTooLate(request, now)) return { kind: 'failed', error: POST_TOO_LATE }
  switch (request.status.kind) {
    case 'queued':
    case 'claimed':
      return { kind: 'posting' }
    case 'failed':
      return { kind: 'failed', error: request.status.error }
    case 'answered': {
      const answer = request.status.answer
      // Reddit renders the draft's markdown, so the two are compared as the words a reader sees.
      if (answer.kind !== 'post_reply' || plainWords(answer.text) === plainWords(request.ask.text)) return null
      return { kind: 'differs', approved: request.ask.text, shown: answer.text }
    }
  }
}

/** What follows an answer: a post marks its reply posted; a read is heard by a listen job (the caller queues it). */
export async function heardPosted(
  ctx: MutationCtx,
  request: Doc<'requests'>,
  answer: Extract<RequestAnswer, { kind: 'post_reply' }>,
  now: number
): Promise<void> {
  if (request.ask.kind !== 'post_reply') throw new Error(`request ${request._id} asked no post`)
  const replyId = ctx.db.normalizeId('replies', request.ask.replyId)
  if (replyId === null) throw new Error(`request ${request._id} names no reply`)
  // The reply keeps the operator's words as approved; the link and id are the comment's.
  await markPostedByExtension(ctx, replyId, { permalink: answer.permalink, externalId: answer.externalId, text: request.ask.text }, now)
}
