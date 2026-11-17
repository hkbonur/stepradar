import { REPLY_STATUSES, byChecklistRank, draftRank, foundByListener } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { accountRefOf, type AccountRef } from './accounts'
import { listens } from './budget'
import { NEXT_STEPS_SHOWN, nextSteps, nextStepsInput } from './steps'
import { replyRowsOf, repliesWithStatus, type ReplyRow } from './replies'
import { waitingSwitchers } from './switchers'
import { droppedSince } from './dropped'

/**
 * Today, the home page (docs/plan.md, "Studio screens"): what the operator
 * does next, in order. The comments that wait for an answer, the ones
 * closest to going cold first, each with its answer; the other reply drafts
 * that deserve the next minute most (shared `draftRank`); the people
 * stuck with a competitor (core/switchers.ts); the next steps; and the
 * checklist.
 */

type Reader = { db: QueryCtx['db'] }

/** How many waiting comments Today lists; the rest are counted. */
const COMMENTS_SHOWN = 10

/** How many reply drafts Today lists; the rest wait on each account's replies page. */
const DRAFTS_SHOWN = 5

/** How many threads found on the web Today lists for the operator to paste; the rest wait on each account's replies page. */
const UNREAD_SHOWN = 5

const DAY_MS = 86_400_000

/**
 * Where a waiting comment's answer stands: drafted for the operator to post,
 * being drafted, or not coming from the writer, since the account's replies
 * are off or the account is paused, so the operator answers in their own
 * words.
 */
export type CommentAnswer = { kind: 'draft'; reply: ReplyRow } | { kind: 'drafting' } | { kind: 'replies_off' } | { kind: 'paused' }

export interface WaitingComment {
  comment: Doc<'comments'>
  account: AccountRef
  answer: CommentAnswer
}

export async function todayView(ctx: Reader, now: number) {
  const accounts = await ctx.db.query('accounts').collect()
  const waiting: { comment: Doc<'comments'>; account: Doc<'accounts'>; answer: Doc<'replies'> | null }[] = []
  const drafts: Doc<'replies'>[] = []
  const found: Doc<'replies'>[] = []
  for (const account of accounts) {
    const comments = await ctx.db
      .query('comments')
      .withIndex('by_account_status', (q) => q.eq('accountId', account._id).eq('status', 'new'))
      .collect()
    for (const comment of comments) {
      const answer = await ctx.db
        .query('replies')
        .withIndex('by_account_target', (q) => q.eq('accountId', account._id).eq('inReplyTo', comment.externalId))
        .first()
      waiting.push({ comment, account, answer })
    }
    drafts.push(...(await repliesWithStatus(ctx, account._id, 'draft')))
    found.push(...(await repliesWithStatus(ctx, account._id, 'unread')))
  }

  // Every draft shows once: an answer with its comment, the rest in the list.
  const answers = new Set(waiting.flatMap(({ answer }) => (answer?.status === 'draft' ? [answer._id] : [])))
  const rows = new Map(replyRowsOf(drafts, now).map((row) => [row._id, row]))
  const rowOf = (replyId: Id<'replies'>) => {
    const row = rows.get(replyId)
    if (!row) throw new Error(`draft ${replyId} has no row`)
    return row
  }
  const comments: WaitingComment[] = waiting
    // The ones closest to going cold first.
    .sort((a, b) => a.comment.postedAt - b.comment.postedAt)
    .map(({ comment, account, answer }) => ({ comment, account: accountRefOf(account), answer: commentAnswerOf(account, answer, rowOf) }))
  const byId = new Map(accounts.map((account) => [account._id, account]))
  const ranked = drafts
    .filter((draft) => !answers.has(draft._id))
    .map((draft) => {
      const account = byId.get(draft.accountId)
      if (!account) throw new Error(`draft ${draft._id} has no account`)
      const reply = rowOf(draft._id)
      return { reply, account: accountRefOf(account), rank: draftRank(reply, account.platform, now) }
    })
    .sort((a, b) => b.rank - a.rank)
  // Found on the web, waiting for the paste (ADR 0008): the likeliest customer first, since such a thread goes cold on nobody's clock.
  const waitingPaste = replyRowsOf(found, now)
    .map((reply) => {
      const account = byId.get(reply.accountId)
      if (!account) throw new Error(`thread ${reply._id} has no account`)
      return { reply, account: accountRefOf(account) }
    })
    .sort((a, b) => b.reply.fit.score - a.reply.fit.score)

  const checklist = await ctx.db
    .query('checklistItems')
    .withIndex('by_status', (q) => q.eq('status', 'open'))
    .collect()

  return {
    comments: { shown: comments.slice(0, COMMENTS_SHOWN), total: comments.length },
    drafts: { shown: ranked.slice(0, DRAFTS_SHOWN), total: ranked.length },
    unread: { shown: waitingPaste.slice(0, UNREAD_SHOWN), total: waitingPaste.length },
    // The people stuck with a competitor, for the operator to write to (ADR 0007).
    switchers: await waitingSwitchers(ctx),
    // What to do next, by the rules (core/steps.ts), a link away: the comments step is left out, since Today lists them itself.
    nextSteps: nextSteps(await nextStepsInput(ctx, accounts), now)
      .filter((step) => step.kind !== 'comments')
      .slice(0, NEXT_STEPS_SHOWN),
    // The count, and the title of the item that holds back most (shared `byChecklistRank`), so the alert says what to do first.
    checklist: { total: checklist.length, first: [...checklist].sort(byChecklistRank)[0]?.title ?? null },
    listened: await listenedSince(ctx, accounts, now - DAY_MS),
  }
}

/**
 * What the listeners and the web search made of the last day, for Today's
 * lead, so a day with nothing to answer still says they read: how many found
 * threads they kept and how many they dropped (core/dropped.ts), and whether
 * any account listens at all.
 */
async function listenedSince(ctx: Reader, accounts: Doc<'accounts'>[], since: number) {
  let dropped = 0
  for (const account of accounts) dropped += await droppedSince(ctx, account._id, since)
  let kept = 0
  for (const status of REPLY_STATUSES) {
    const rows = await ctx.db
      .query('replies')
      .withIndex('by_status_heard', (q) => q.eq('status', status).gte('heardAt', since))
      .collect()
    kept += rows.filter((reply) => foundByListener(reply.origin) && !reply.operatorAsked).length
  }
  return { kept, dropped, listening: accounts.some((account) => !account.paused && listens(account)) }
}

function commentAnswerOf(
  account: Doc<'accounts'>,
  answer: Doc<'replies'> | null,
  rowOf: (replyId: Id<'replies'>) => ReplyRow
): CommentAnswer {
  if (answer?.status === 'draft') return { kind: 'draft', reply: rowOf(answer._id) }
  if (answer !== null) return { kind: 'drafting' }
  if (account.paused) return { kind: 'paused' }
  if (!listens(account)) return { kind: 'replies_off' }
  return { kind: 'drafting' }
}
