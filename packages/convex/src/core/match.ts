import {
  MATCH_WINDOW_MS,
  itemTextOf,
  postedItemOf,
  sameThread,
  textSimilarity,
  type AccountPostSource,
  type ImportedPost,
  type Platform,
} from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { answerComments } from './comments'
import { insertAccountPosts } from './history'
import { postedSince } from './posted'
import { matchReply, repliesWithStatus } from './replies'

/**
 * The match (docs/plan.md, "Match rules"): which of the account's own items,
 * as its platform reader lists them, a reply came from. Drafts on Reddit and
 * Hacker News are meant to be rewritten, so a reply is found by what it
 * answers and when it went out; how alike the texts are only breaks a tie.
 * An item a link already named goes to that reply, whatever it says.
 */

/** A reply the match may find: a draft, or one the operator marked posted that no item was found for yet. */
export interface ReplyCandidate {
  id: Id<'replies'>
  /** The thread or comment it answers (the reply's `inReplyTo`). */
  inReplyTo: string
  writtenAt: number
  /** When the operator last copied it or opened its thread; null when never. */
  openedAt: number | null
  text: string
  /** The id the operator's link named, when they gave one. */
  externalId: string | null
}

/**
 * Matches the account's items to its replies. An item whose id a link named
 * goes to that reply. A comment goes to a reply with the same parent written
 * before it, on a forum one in the same topic (shared `sameThread`). Where
 * several pairs qualify, the closest texts pair first, then the draft opened
 * most recently, then the item posted first. Items whose ids are `known`
 * were found before and are left alone.
 */
export function matchItems(
  items: ImportedPost[],
  replies: ReplyCandidate[],
  context: { known: ReadonlySet<string>; platform: Platform }
): { id: Id<'replies'>; item: ImportedPost }[] {
  const byId = new Map(items.filter((item) => !context.known.has(item.externalId)).map((item) => [item.externalId, item]))
  const linked = replies.flatMap((reply) => {
    const item = reply.externalId === null ? undefined : byId.get(reply.externalId)
    return item === undefined ? [] : [{ id: reply.id, item }]
  })
  const taken = new Set(linked.map((pair) => pair.item.externalId))
  const open = [...byId.values()].filter((item) => !taken.has(item.externalId) && item.parentId !== null)
  return [
    ...linked,
    ...closestPairs(
      open,
      replies.filter((reply) => reply.externalId === null),
      context.platform
    ),
  ]
}

/** A comment came from a reply that answers what it answers, in one thread (shared `sameThread`), and was written before it was posted. */
function replyQualifies(item: ImportedPost, reply: ReplyCandidate, platform: Platform): boolean {
  if (item.parentId === null || reply.writtenAt > item.postedAt) return false
  return sameThread(platform, item.parentId, reply.inReplyTo)
}

/**
 * Pairs items with drafts one to one among the pairs that qualify: the
 * closest texts first, then the draft opened most recently, then the item
 * posted first.
 */
function closestPairs(items: ImportedPost[], drafts: ReplyCandidate[], platform: Platform): { id: Id<'replies'>; item: ImportedPost }[] {
  const pairs = items.flatMap((item) =>
    drafts
      .filter((draft) => replyQualifies(item, draft, platform))
      .map((draft) => ({ item, draft, similarity: textSimilarity(itemTextOf(item), draft.text), openedAt: draft.openedAt }))
  )
  pairs.sort((a, b) => b.similarity - a.similarity || (b.openedAt ?? -1) - (a.openedAt ?? -1) || a.item.postedAt - b.item.postedAt)
  const usedItems = new Set<string>()
  const usedDrafts = new Set<string>()
  const chosen: { id: Id<'replies'>; item: ImportedPost }[] = []
  for (const { item, draft } of pairs) {
    if (usedItems.has(item.externalId) || usedDrafts.has(draft.id)) continue
    usedItems.add(item.externalId)
    usedDrafts.add(draft.id)
    chosen.push({ id: draft.id, item })
  }
  return chosen
}

type Reader = { db: QueryCtx['db'] }

/**
 * Whether the match has anything to look for on the account: a waiting reply
 * draft, a comment waiting for the operator's answer, or a reply marked
 * posted within MATCH_WINDOW_MS. Indexed reads of one row each, since the
 * schedule asks every ten minutes.
 */
export async function awaitsMatch(ctx: Reader, accountId: Id<'accounts'>, now: number): Promise<boolean> {
  const since = now - MATCH_WINDOW_MS
  const draft = await ctx.db
    .query('replies')
    .withIndex('by_account_status', (q) => q.eq('accountId', accountId).eq('status', 'draft'))
    .first()
  if (draft !== null) return true
  const comment = await ctx.db
    .query('comments')
    .withIndex('by_account_status', (q) => q.eq('accountId', accountId).eq('status', 'new'))
    .first()
  if (comment !== null) return true
  const reply = await ctx.db
    .query('replies')
    .withIndex('by_account_posted', (q) => q.eq('accountId', accountId).gte('posted.at', since))
    .first()
  return reply !== null
}

/**
 * What the match looks for: every waiting reply draft, and the replies
 * marked posted within MATCH_WINDOW_MS that no item was found for yet.
 * `known` holds the ids found within the window, so no item is matched
 * twice.
 */
async function candidatesOf(ctx: Reader, accountId: Id<'accounts'>, now: number) {
  const posted = await postedSince(ctx, accountId, now - MATCH_WINDOW_MS)
  const unmatched = posted.filter((reply) => reply.status === 'posted' && reply.posted?.kind !== 'found')
  return {
    replies: [...(await repliesWithStatus(ctx, accountId, 'draft')), ...unmatched].map(replyCandidateOf),
    known: new Set(posted.flatMap((reply) => (reply.posted?.kind === 'found' ? [reply.posted.externalId] : []))),
  }
}

function replyCandidateOf(reply: Doc<'replies'>): ReplyCandidate {
  if (reply.writtenAt === undefined) throw new Error(`reply ${reply._id} at ${reply.status} was never written`)
  return {
    id: reply._id,
    inReplyTo: reply.inReplyTo,
    writtenAt: reply.writtenAt,
    openedAt: reply.openedAt ?? null,
    text: reply.text,
    externalId: postedItemOf(reply.posted)?.externalId ?? null,
  }
}

/** What one run of the match did. */
export interface MatchResult {
  replies: number
  /** Items read that were new to the account's history. */
  stored: number
  /** Comments the operator answered. */
  answered: number
}

/**
 * Matches the items the reader listed and stores what it found, in one
 * transaction with the read of what it looks for, so a reply the operator
 * moved meanwhile is never overwritten. Every item joins the account's
 * history, matched or not: a reply points at its item by id, and an item
 * none points at was posted without a draft.
 */
export async function storeMatches(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  items: ImportedPost[],
  args: { source: AccountPostSource; now: number }
): Promise<MatchResult> {
  const candidates = await candidatesOf(ctx, account._id, args.now)
  let replies = 0
  for (const { id, item } of matchItems(items, candidates.replies, { known: candidates.known, platform: account.platform }))
    if (await matchReply(ctx, account, id, item)) replies += 1
  const { added } = await insertAccountPosts(ctx, { accountId: account._id, source: args.source, posts: items })
  // An item under a comment is the operator's answer to it, drafted or not.
  const answered = await answerComments(
    ctx,
    account._id,
    items.flatMap((item) => (item.parentId === null ? [] : [item.parentId]))
  )
  return { replies, stored: added, answered }
}
