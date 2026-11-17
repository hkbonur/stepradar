import { accountInWords, grouped, handleOf, placeLabel, placeOf, postedItemOf, reachOf, staleAt } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { leakOf, leakText, type AccountLeak } from './growth'
import { wentOutYet } from './posted'
import { repliesWithStatus } from './replies'

/**
 * Next steps: what the operator does next, derived on read by rules, at most
 * three, each with its numbers and where to do it. Today shows them; the
 * morning digest leads with the first.
 */

type Reader = { db: QueryCtx['db'] }

/** How many steps Today shows. */
export const NEXT_STEPS_SHOWN = 3

/** A draft this close to going stale is worth a step. */
const DRAFT_STALE_SOON_MS = 6 * 3_600_000

/** A reply is taking off when its reach grew at least this much since the read before, and at least doubled. */
const TAKING_OFF_MIN = 100

export type NextStep =
  | { kind: 'comments'; accountId: Id<'accounts'>; text: string; url: string; waiting: number }
  | { kind: 'first_post'; accountId: Id<'accounts'>; text: string; url: string }
  | { kind: 'taking_off'; accountId: Id<'accounts'>; text: string; url: string; reach: number; grew: number }
  | { kind: 'draft'; accountId: Id<'accounts'>; text: string; url: string; staleInHours: number }
  | { kind: 'leak'; accountId: Id<'accounts'>; text: string; url: string }

/** The draft that can be a new account's first: a reply, on the account's replies page, or a post, on its own page. */
type FirstDraft = { kind: 'reply' } | { kind: 'post'; postId: Id<'posts'> }

/** What the rules read, gathered once (`nextStepsInput`). */
export interface NextStepsInput {
  comments: { account: Doc<'accounts'>; waiting: number }[]
  /** An account no draft of which went out yet, and the draft it can start with. */
  firstDrafts: { account: Doc<'accounts'>; draft: FirstDraft }[]
  takingOff: { account: Doc<'accounts'>; reply: Doc<'replies'>; reach: number; grew: number }[]
  drafts: { account: Doc<'accounts'>; reply: Doc<'replies'>; staleAt: number }[]
  /** An account whose funnel leaks (core/growth.ts `leakOf`). */
  leaks: { account: Doc<'accounts'>; leak: AccountLeak }[]
}

/**
 * The steps, in the order the plan ranks them, the most pressing of each
 * kind first:
 *
 * 1. comments waiting on the operator;
 * 2. a new account's first draft;
 * 3. a thread the operator took part in that is taking off;
 * 4. a draft about to go stale;
 * 5. where an account's funnel leaks.
 *
 * Today shows the first NEXT_STEPS_SHOWN.
 */
export function nextSteps(input: NextStepsInput, now: number): NextStep[] {
  const steps: NextStep[] = []
  for (const { account, waiting } of [...input.comments].sort((a, b) => b.waiting - a.waiting)) {
    if (waiting === 0) continue
    steps.push({
      kind: 'comments',
      accountId: account._id,
      text: `Answer ${counted(waiting, 'comment', 'comments')} for ${accountInWords(account)}: the drafts wait under each.`,
      url: '/',
      waiting,
    })
  }
  for (const { account, draft } of input.firstDrafts) {
    steps.push({
      kind: 'first_post',
      accountId: account._id,
      text: `No draft of ${handleOf(account)}'s has gone out yet: post one on ${placeLabel(placeOf(account))} yourself, then mark it posted.`,
      url: draft.kind === 'reply' ? `/accounts/${account._id}/replies` : `/posts/${draft.postId}`,
    })
  }
  const [rising] = [...input.takingOff].sort((a, b) => b.grew - a.grew)
  if (rising) {
    steps.push({
      kind: 'taking_off',
      accountId: rising.account._id,
      text: `Your reply on ${rising.reply.thread.title ?? 'a thread'} is taking off: ${grouped(rising.reach)} reach, up ${grouped(rising.grew)} since the read before. Answer what comes in.`,
      url: postedItemOf(rising.reply.posted)?.url ?? rising.reply.thread.url,
      reach: rising.reach,
      grew: rising.grew,
    })
  }
  const [soonest] = input.drafts.filter((draft) => draft.staleAt - now <= DRAFT_STALE_SOON_MS).sort((a, b) => a.staleAt - b.staleAt)
  if (soonest) {
    const hours = Math.max(0, Math.floor((soonest.staleAt - now) / 3_600_000))
    steps.push({
      kind: 'draft',
      accountId: soonest.account._id,
      text: `A draft for ${accountInWords(soonest.account)} goes stale ${hours === 0 ? 'within the hour' : `in ${counted(hours, 'hour', 'hours')}`}: post it or let it go.`,
      url: `/accounts/${soonest.account._id}/replies`,
      staleInHours: hours,
    })
  }
  for (const { account, leak } of input.leaks) {
    steps.push({ kind: 'leak', accountId: account._id, text: leakText(account, leak), url: `/reports/${account._id}` })
  }
  return steps
}

/** What the next steps read of the accounts, from their indexes. */
export async function nextStepsInput(ctx: Reader, accounts: readonly Doc<'accounts'>[], now: number): Promise<NextStepsInput> {
  const input: NextStepsInput = {
    comments: [],
    firstDrafts: [],
    takingOff: [],
    drafts: [],
    leaks: [],
  }
  for (const account of accounts) {
    const comments = await ctx.db
      .query('comments')
      .withIndex('by_account_status', (q) => q.eq('accountId', account._id).eq('status', 'new'))
      .collect()
    input.comments.push({ account, waiting: comments.length })
    const replyDrafts = await repliesWithStatus(ctx, account._id, 'draft')
    for (const reply of replyDrafts) input.drafts.push({ account, reply, staleAt: staleAt(reply, account.platform) })
    const firstDraft = await firstDraftOf(ctx, account, replyDrafts.length)
    if (firstDraft !== null) input.firstDrafts.push({ account, draft: firstDraft })
    input.takingOff.push(...(await takingOff(ctx, account)))
    const leak = await leakOf(ctx, account, now)
    if (leak !== null) input.leaks.push({ account, leak })
  }
  return input
}

/**
 * The draft a new account starts with, while nothing of it went out yet: a
 * reply, as replies go stale soonest, else the post due soonest; null when
 * none waits.
 */
async function firstDraftOf(ctx: Reader, account: Doc<'accounts'>, replyDrafts: number): Promise<FirstDraft | null> {
  if (await wentOutYet(ctx, account._id)) return null
  if (replyDrafts > 0) return { kind: 'reply' }
  const posts = await ctx.db
    .query('posts')
    .withIndex('by_account_status', (q) => q.eq('accountId', account._id).eq('status', 'draft'))
    .collect()
  const [soonest] = posts.sort((a, b) => a.scheduledAt - b.scheduledAt)
  return soonest === undefined ? null : { kind: 'post', postId: soonest._id }
}

/**
 * The account's replies in their measurement window whose reach grew between
 * their last two reads by at least TAKING_OFF_MIN and at least doubled: a
 * thread the operator took part in that is taking off.
 */
async function takingOff(ctx: Reader, account: Doc<'accounts'>): Promise<NextStepsInput['takingOff']> {
  const out: NextStepsInput['takingOff'] = []
  for (const reply of await repliesWithStatus(ctx, account._id, 'posted')) {
    const numbers = reply.numbers
    if (numbers?.before === undefined) continue
    const before = reachOf(numbers.before) ?? 0
    const reach = reachOf(numbers.counts) ?? 0
    const grew = reach - before
    if (grew >= TAKING_OFF_MIN && reach >= 2 * before) out.push({ account, reply, reach, grew })
  }
  return out
}

function counted(count: number, one: string, many: string): string {
  return `${grouped(count)} ${count === 1 ? one : many}`
}
