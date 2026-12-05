import {
  REPLY_EVENTS,
  REPLY_STATUS_LABELS,
  asksAboutSponsor,
  canApplyReply,
  fitVerdict,
  heardVerdict,
  replyProblems,
  type HeardFit,
  type HeardThread,
  type HeardVerdict,
  type ReplyStatus,
  staleAt,
  type AccountItem,
  type Posted,
  asksForLink,
  itemTextOf,
  placeOf,
  placeLabel,
  foundPosted,
  saidPosted,
  wentOutAt,
  parsePostedLink,
  type PlatformPlace,
  CLASSIFIER_EXAMPLES_PER_VERDICT,
  type ClassifierExample,
  foundByListener,
  CLASSIFIER_EXAMPLE_TEXT_MAX,
  SKIP_WHY_LABELS,
  type SkipWhy,
  discourseItemOf,
  keptDiscussion,
  type DiscussionPost,
} from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import { dayKey, instantAt } from './dates'
import { commentWaits, followAnswer } from './comments'
import { workspaceOf } from './workspace'
import { droppedIds } from './dropped'
import { enqueueJob } from '../jobs/queue'

/**
 * Replies (shared replies.ts): what the listener keeps, what becomes
 * of a written reply, and the daily reply budget. Every written reply waits
 * as a draft until the operator posts it by hand and says so (ADR 0004), or
 * presses Submit on Reddit, which has the extension post it (ADR 0009).
 */

type Reader = { db: QueryCtx['db'] }

/** The account's replies at one status. */
export function repliesWithStatus(ctx: Reader, accountId: Id<'accounts'>, status: ReplyStatus): Promise<Doc<'replies'>[]> {
  return ctx.db
    .query('replies')
    .withIndex('by_account_status', (q) => q.eq('accountId', accountId).eq('status', status))
    .collect()
}

/** The account's replies the operator posted. */
export function postedReplies(ctx: Reader, accountId: Id<'accounts'>): Promise<Doc<'replies'>[]> {
  return repliesWithStatus(ctx, accountId, 'posted')
}

/** How many of the operator's posted texts the writer reads. */
const POSTED_LATELY = 5

/**
 * The account's last POSTED_LATELY posted replies, newest first, in the words
 * that went out (the operator's, or the platform's once the match found
 * them): the writer moves toward them.
 */
export async function postedLately(ctx: Reader, accountId: Id<'accounts'>): Promise<string[]> {
  const latest = (await postedReplies(ctx, accountId)).sort((a, b) => wentOutAt(b) - wentOutAt(a)).slice(0, POSTED_LATELY)
  return latest.map((reply) => reply.text)
}

const STALE_REASON = 'Went stale: nobody posted it while the thread still took answers.'

/** How a writer's pass on a thread its platform no longer shows begins: nothing is left to draft there. */
const GONE_REASON = 'The thread is gone from'

/** The writer's pass on a thread its platform no longer shows. */
export function goneReason(place: PlatformPlace): string {
  return `${GONE_REASON} ${placeLabel(place)}.`
}

/** A reply's moves, each an event of the shared table (REPLY_EVENTS) with the fields it carries. */
type ReplyEvent =
  | { type: 'written'; text: string; note: string; at: number }
  | { type: 'passed'; reason: string; at: number }
  | { type: 'stale' }
  | { type: 'posted'; text: string; posted: Posted }
  | { type: 'matched'; item: AccountItem }
  | { type: 'skipped'; why: SkipWhy | undefined }
  | { type: 'asked'; at: number }

function replyFields(event: ReplyEvent): Partial<Doc<'replies'>> {
  switch (event.type) {
    case 'written':
      return { text: event.text, judgeNote: event.note, writtenAt: event.at }
    case 'passed':
      return { skipReason: event.reason, writtenAt: event.at }
    case 'stale':
      return { skipReason: STALE_REASON }
    case 'posted':
      return { text: event.text, posted: event.posted }
    case 'matched':
      return { text: itemTextOf(event.item), posted: foundPosted(event.item) }
    case 'skipped':
      return {
        skipReason: event.why === undefined ? 'You passed on it.' : `You passed on it: ${SKIP_WHY_LABELS[event.why].toLowerCase()}.`,
        skipWhy: event.why,
      }
    case 'asked':
      // Heard anew, so it is written first and goes stale from now, and no budget counts the pass it was.
      return {
        operatorAsked: true,
        skipReason: undefined,
        skipWhy: undefined,
        text: '',
        judgeNote: undefined,
        heardAt: event.at,
        writtenAt: undefined,
      }
  }
}

/** Moves a reply, or refuses with the event's own words (shared REPLY_EVENTS). */
async function moveReply(ctx: MutationCtx, reply: Doc<'replies'>, event: ReplyEvent): Promise<ReplyStatus> {
  const rule = REPLY_EVENTS[event.type]
  if (!canApplyReply(reply.status, event.type)) {
    if ('refusal' in rule) throw refusal(rule.refusal(REPLY_STATUS_LABELS[reply.status].toLowerCase()))
    throw new Error(`a reply at ${reply.status} cannot take "${event.type}"`)
  }
  await ctx.db.patch(reply._id, { status: rule.to, ...replyFields(event) })
  // An answer to a comment carries its comment along (shared COMMENT_STATUS_OF_ANSWER).
  if (answersComment(reply)) await followAnswer(ctx, reply.accountId, reply.inReplyTo, rule.to)
  return rule.to
}

/** Whether a reply answers a comment, whose status follows it. */
function answersComment(reply: Pick<Doc<'replies'>, 'origin'>): boolean {
  return reply.origin === 'comment'
}

/** Loads a reply the operator acts on; a missing one is a bug, since the studio only names replies it read. */
async function replyOf(ctx: Reader, replyId: Id<'replies'>): Promise<Doc<'replies'>> {
  const reply = await ctx.db.get(replyId)
  if (!reply) throw new Error(`reply ${replyId} not found`)
  return reply
}

/** How many found posts one sweep keeps, the ones with the most reach first, so drafts never pile up past a day's budget. */
const REPLY_SEARCH_PER_SWEEP = 3

/** How many heard posts one write_replies job writes. */
export const REPLY_WRITES_PER_RUN = 10

/** Replies the writer drafted since midnight on the operator's computer (the workspace's timezone), passed-on posts aside: what the budget counts. */
export async function repliesDraftedToday(ctx: Reader, account: Doc<'accounts'>, now: number): Promise<number> {
  const { timezone } = await workspaceOf(ctx, account)
  const midnight = instantAt(dayKey(now, timezone), 0, timezone)
  const rows = await ctx.db
    .query('replies')
    .withIndex('by_account_written', (q) => q.eq('accountId', account._id).gte('writtenAt', midnight))
    .collect()
  return rows.filter((reply) => reply.status !== 'skipped').length
}

/** A heard thread as a pass hands it to the store: the classifier's read, and the comments read with it where they were. */
export interface HeardRow {
  post: HeardThread
  fit: HeardFit
  discussion?: DiscussionPost[]
}

export interface HeardOutcome {
  kept: number
  stale: number
}

/** Whether the account has a reply to this very item. */
async function hasReplyTo(ctx: Reader, accountId: Id<'accounts'>, externalId: string): Promise<boolean> {
  const row = await ctx.db
    .query('replies')
    .withIndex('by_account_target', (q) => q.eq('accountId', accountId).eq('inReplyTo', externalId))
    .first()
  return row !== null
}

/** The threads posted since `since` that the account has a reply to, by their ids: what a sweep need not read again. */
export async function answeredSince(ctx: Reader, accountId: Id<'accounts'>, since: number): Promise<string[]> {
  const replies = await ctx.db
    .query('replies')
    .withIndex('by_account_target', (q) => q.eq('accountId', accountId))
    .collect()
  return replies.filter((reply) => (reply.thread.postedAt ?? 0) >= since).map((reply) => reply.inReplyTo)
}

/**
 * Whether the account has a reply to the thread an item is in: to the item
 * itself, or on a forum to another post of its topic (shared `sameThread`)
 * that still waits, went out, or that the operator turned down with why. A
 * draft that went stale or that the writer or the judge passed on does not
 * close the topic: a later post in it, one naming a competitor, is read anew.
 */
export async function threadHasReply(ctx: Reader, account: Doc<'accounts'>, externalId: string): Promise<boolean> {
  if (await hasReplyTo(ctx, account._id, externalId)) return true
  const item = account.platform === 'forum' ? discourseItemOf(externalId) : null
  if (item === null) return false
  // A topic's items are its id and its id followed by "/" and a number: "0" sorts right after "/".
  const topic = String(item.topicId)
  const inTopic = await ctx.db
    .query('replies')
    .withIndex('by_account_target', (q) => q.eq('accountId', account._id).gte('inReplyTo', topic).lt('inReplyTo', `${topic}0`))
    .collect()
  return inTopic.some(closesTopic)
}

/** A reply that answers for its whole topic: one still waiting or posted, or one the operator turned down and said why. */
function closesTopic(reply: Doc<'replies'>): boolean {
  return reply.status !== 'skipped' || reply.skipWhy !== undefined
}

/**
 * The found threads among the ids the account read before, which no pass
 * reads again: the ones it dropped and still remembers (core/dropped.ts), and
 * the ones with a reply in their thread (`threadHasReply`).
 */
async function readBefore(ctx: Reader, account: Doc<'accounts'>, externalIds: readonly string[], now: number): Promise<Set<string>> {
  const dropped = await droppedIds(ctx, account._id, now)
  const read = new Set<string>()
  for (const externalId of externalIds)
    if (dropped.has(externalId) || (await threadHasReply(ctx, account, externalId))) read.add(externalId)
  return read
}

/**
 * The rules' verdict on each heard post (shared `heardVerdict`): whose it is,
 * how old, and whether it was read before: a found thread by `readBefore`, a
 * comment by its own answer, since another answer in its topic
 * says nothing of it. The listener asks before the classifier reads, so the
 * classifier reads only what the rules keep, and the store asks again as it
 * stores.
 */
export async function ruledHeard(
  ctx: Reader,
  account: Doc<'accounts'>,
  posts: HeardThread[],
  now: number
): Promise<{ post: HeardThread; verdict: HeardVerdict }[]> {
  const found = posts.filter((post) => foundByListener(post.origin)).map((post) => post.externalId)
  const answered = await readBefore(ctx, account, found, now)
  for (const post of posts)
    if (!foundByListener(post.origin) && (await hasReplyTo(ctx, account._id, post.externalId))) answered.add(post.externalId)
  const context = { accountHandle: account.handle, answered, now }
  return posts.map((post) => ({ post, verdict: heardVerdict(post, context) }))
}

/**
 * What the listener heard becomes rows: a post worth answering is heard and
 * waits for the writer, everything else is dropped unseen, by the rules
 * (`ruledHeard`) or by the classifier's read (shared `fitVerdict`). Every row keeps the read;
 * the writer spends the reply budget by it (shared `draftRank`). Of the found
 * posts the likeliest customers are kept first (ADR 0007), at most
 * REPLY_SEARCH_PER_SWEEP a sweep; a comment under the account's item is
 * always kept. Drafts nobody posted while their thread took answers go stale first (shared `staleAt`).
 */
export async function storeHeard(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  args: { heard: HeardRow[]; now: number; mock: boolean }
): Promise<HeardOutcome> {
  // The pass judged these while the operator could still let a comment go or answer it: those get no answer now.
  const heard = []
  for (const row of args.heard)
    if (!answersComment(row.post) || (await commentWaits(ctx, account._id, row.post.externalId))) heard.push(row)
  return storeJudged(ctx, account, { ...args, heard })
}

async function storeJudged(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  args: { heard: HeardRow[]; now: number; mock: boolean }
): Promise<HeardOutcome> {
  const stale = await skipStale(ctx, account, args.now)
  const ruled = await ruledHeard(
    ctx,
    account,
    args.heard.map(({ post }) => post),
    args.now
  )
  const { sponsorName } = await workspaceOf(ctx, account)
  // The rules first, then the classifier's read of what they keep.
  const judged = args.heard.map(({ post, fit, discussion }, index) => {
    const verdict = ruled[index]?.verdict
    if (verdict === undefined) throw new Error(`the rules judged ${ruled.length} of ${args.heard.length} heard posts`)
    return {
      post,
      fit,
      discussion,
      verdict: verdict.kind === 'keep' ? fitVerdict(fit, post.origin, asksAboutSponsor(post, sponsorName)) : verdict,
    }
  })
  // A ranked thread is read once (core/rankedThreads.ts), so the sweep's cap never holds one back.
  const found = judged
    .filter(({ post, verdict }) => verdict.kind === 'keep' && post.origin === 'search')
    .sort((a, b) => b.fit.score - a.fit.score)
    .slice(0, REPLY_SEARCH_PER_SWEEP)
  let kept = 0
  for (const { post, fit, discussion, verdict } of judged) {
    if (verdict.kind === 'drop') continue
    if (post.origin === 'search' && !found.some((candidate) => candidate.post === post)) continue
    const { origin, externalId, names, google, ...thread } = post
    await ctx.db.insert('replies', {
      accountId: account._id,
      origin,
      inReplyTo: externalId,
      thread,
      names,
      ...(google === undefined ? {} : { google }),
      ...(discussion === undefined ? {} : { discussion: keptDiscussion(discussion) }),
      fit,
      status: 'heard',
      text: '',
      operatorAsked: false,
      heardAt: args.now,
      mock: args.mock,
    })
    kept += 1
  }
  for (const { post } of args.heard) {
    if (!answersComment(post)) continue
    const answer = await ctx.db
      .query('replies')
      .withIndex('by_account_target', (q) => q.eq('accountId', account._id).eq('inReplyTo', post.externalId))
      .first()
    await followAnswer(ctx, account._id, post.externalId, answer?.status ?? null)
  }
  return { kept, stale }
}

/**
 * Drafts, and heard posts the budget left unwritten, past their time (shared
 * `staleAt`) are passed on: the conversation moved on.
 */
async function skipStale(ctx: MutationCtx, account: Doc<'accounts'>, now: number): Promise<number> {
  let stale = 0
  for (const status of ['heard', 'draft'] as const) {
    for (const reply of await repliesWithStatus(ctx, account._id, status)) {
      if (now <= staleAt(reply)) continue
      await moveReply(ctx, reply, { type: 'stale' })
      stale += 1
    }
  }
  return stale
}

/** What the writer made of a heard post: the reply, or why the account passes on it. */
export type WrittenReply = { kind: 'reply'; text: string; note: string } | { kind: 'skip'; reason: string }

/**
 * A written reply waits for the operator as a draft. A post the operator
 * passed on meanwhile stays passed on.
 */
export async function storeWritten(ctx: MutationCtx, replyId: Id<'replies'>, written: WrittenReply, now: number): Promise<ReplyStatus> {
  const reply = await replyOf(ctx, replyId)
  if (!canApplyReply(reply.status, 'written')) return reply.status
  if (written.kind === 'skip') return moveReply(ctx, reply, { type: 'passed', reason: written.reason, at: now })
  return moveReply(ctx, reply, { type: 'written', text: written.text, note: written.note, at: now })
}

/**
 * The link the operator gave for what they posted, read against the
 * account's place: none, or the item's link and id. A link that names no
 * item on the platform is refused.
 */
function postedLinkOf(place: PlatformPlace, url: string | undefined): { url: string; externalId: string } | null {
  const link = parsePostedLink(place, url)
  if (link.kind === 'invalid') throw refusal(link.problem)
  if (link.kind === 'none') return null
  return { url: link.url, externalId: link.externalId }
}

/**
 * The operator posted a draft by hand and says so, with the words they
 * posted (the draft, or their edit of it) and its link when they have it
 * (`postedLinkOf`).
 */
export async function markReplyPosted(
  ctx: MutationCtx,
  replyId: Id<'replies'>,
  posted: { text: string; url: string | undefined },
  now: number
): Promise<void> {
  const reply = await replyOf(ctx, replyId)
  const account = await ctx.db.get(reply.accountId)
  if (!account) throw new Error(`account ${reply.accountId} of reply ${reply._id} not found`)
  // The operator answers for what they post themselves, the sponsor included; only the platform's own rules hold.
  const problems = replyProblems(posted.text, account.platform)
  if (problems.length > 0) throw refusal(problems.join(' '))
  await moveReply(ctx, reply, {
    type: 'posted',
    text: posted.text.trim(),
    posted: saidPosted(now, postedLinkOf(placeOf(account), posted.url)),
  })
}

/**
 * The extension posted a draft the operator approved (ADR 0009, decision 5):
 * it keeps the words the operator approved, with the comment's link and id.
 * A reply the operator marked posted by hand meanwhile stays as it is.
 */
export async function markPostedByExtension(
  ctx: MutationCtx,
  replyId: Id<'replies'>,
  comment: { permalink: string; externalId: string; text: string },
  now: number
): Promise<void> {
  const reply = await ctx.db.get(replyId)
  if (reply?.status !== 'draft') return
  const link = { url: comment.permalink, externalId: comment.externalId }
  await moveReply(ctx, reply, { type: 'posted', text: comment.text, posted: saidPosted(now, link) })
}

/**
 * The match found a reply among the account's own items (core/match.ts): it
 * is posted in the platform's words, time, id and link. A reply the operator
 * moved meanwhile stays where it is.
 */
export async function matchReply(ctx: MutationCtx, replyId: Id<'replies'>, item: AccountItem): Promise<boolean> {
  const reply = await replyOf(ctx, replyId)
  if (!canApplyReply(reply.status, 'matched')) return false
  await moveReply(ctx, reply, { type: 'matched', item })
  return true
}

/** The operator copied a draft or opened its thread: the match orders its candidates by when (docs/plan.md, slice 5). */
export async function openReply(ctx: MutationCtx, replyId: Id<'replies'>, now: number): Promise<void> {
  const reply = await replyOf(ctx, replyId)
  if (reply.status !== 'draft') return
  await ctx.db.patch(reply._id, { openedAt: now })
}

/**
 * The operator lets a comment go that waits for its answer: its answer,
 * waiting or being written, is passed on with it, so no draft lingers for a
 * comment nobody will answer.
 */
export async function letGoOfComment(ctx: MutationCtx, commentId: Id<'comments'>, now: number): Promise<void> {
  const comment = await ctx.db.get(commentId)
  if (!comment) throw new Error(`comment ${commentId} not found`)
  if (comment.status !== 'new') throw refusal('Only a comment that waits for its answer can be let go.')
  const answer = await ctx.db
    .query('replies')
    .withIndex('by_account_target', (q) => q.eq('accountId', comment.accountId).eq('inReplyTo', comment.externalId))
    .first()
  if (answer?.status === 'draft') await moveReply(ctx, answer, { type: 'skipped', why: undefined })
  if (answer?.status === 'heard') await moveReply(ctx, answer, { type: 'passed', reason: 'You let the comment go.', at: now })
  await ctx.db.patch(commentId, { status: 'let_go' })
}

/**
 * Whether the writer or the judge passed on a found thread the listener kept
 * (CONTEXT.md, Reply): the pass is the one move from heard to skipped that
 * stamps when it was written and leaves no text (core `passed`), unlike a
 * draft the operator skipped or that went stale. One whose thread is gone
 * has nothing left to draft.
 */
export function passedByWriter(reply: Doc<'replies'>): reply is PassedReply {
  if (reply.status !== 'skipped' || !foundByListener(reply.origin)) return false
  if (reply.text !== '' || reply.writtenAt === undefined) return false
  return reply.skipReason !== undefined && reply.skipReason !== STALE_REASON && !reply.skipReason.startsWith(GONE_REASON)
}

/** A reply the writer or the judge passed on, with why and when. */
type PassedReply = Doc<'replies'> & { skipReason: string; writtenAt: number }

/** The found threads the writer or the judge passed on since a time, newest first: what the account's page offers to draft anyway. */
export async function passedSince(ctx: Reader, accountId: Id<'accounts'>, since: number): Promise<PassedReply[]> {
  const written = await ctx.db
    .query('replies')
    .withIndex('by_account_written', (q) => q.eq('accountId', accountId).gte('writtenAt', since))
    .order('desc')
    .collect()
  return written.filter(passedByWriter)
}

/**
 * The operator wants a reply to a found thread the writer or the judge
 * passed on (`passedByWriter`): it is heard again as one they asked for,
 * written first and outside the day's budget, and kept with the judge's
 * doubt said (internal/replies.ts `writeOne`). The community's rules were
 * read when the listener kept it.
 */
export async function draftAnyway(ctx: MutationCtx, replyId: Id<'replies'>, now: number): Promise<void> {
  const reply = await replyOf(ctx, replyId)
  if (!passedByWriter(reply)) throw refusal('Only a thread the writer or the judge passed on can be drafted anyway.')
  await moveReply(ctx, reply, { type: 'asked', at: now })
  await enqueueJob(ctx, { kind: 'write_replies', accountId: reply.accountId })
}

/** The operator passes on a draft. */
export async function skipReply(ctx: MutationCtx, replyId: Id<'replies'>, why: SkipWhy | undefined): Promise<void> {
  await moveReply(ctx, await replyOf(ctx, replyId), { type: 'skipped', why })
}

/**
 * The account's found threads the operator judged, newest first, at most
 * CLASSIFIER_EXAMPLES_PER_VERDICT of each: a reply they posted answered a
 * customer, a draft they skipped as not a customer did not. A draft that went
 * stale or was skipped for another reason says nothing about its author.
 */
export async function classifierExamples(ctx: Reader, accountId: Id<'accounts'>): Promise<ClassifierExample[]> {
  const asText = (reply: Doc<'replies'>) =>
    `${reply.thread.title === null ? '' : `${reply.thread.title}\n\n`}${reply.thread.text}`.slice(0, CLASSIFIER_EXAMPLE_TEXT_MAX)
  const newest = (replies: Doc<'replies'>[]) =>
    replies
      .filter((reply) => foundByListener(reply.origin))
      .sort((a, b) => b.heardAt - a.heardAt)
      .slice(0, CLASSIFIER_EXAMPLES_PER_VERDICT)
  const customers = newest(await postedReplies(ctx, accountId))
  const others = newest((await repliesWithStatus(ctx, accountId, 'skipped')).filter((reply) => reply.skipWhy === 'not_a_customer'))
  return [
    ...customers.map((reply) => ({ text: asText(reply), customer: true })),
    ...others.map((reply) => ({ text: asText(reply), customer: false })),
  ]
}

/** A reply as the inbox shows it: the row, and whether it asks for its link. */
export type ReplyRow = Doc<'replies'> & { asksForLink: boolean }

/** The inbox's reply rows, each with whether it asks for its link. */
export function replyRowsOf(rows: Doc<'replies'>[], now: number): ReplyRow[] {
  return rows.map((reply) => ({ ...reply, asksForLink: asksForLink(reply, now) }))
}
