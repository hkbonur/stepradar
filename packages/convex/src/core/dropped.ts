import { droppedKeepMs, type FoundOrigin, type HeardFit, type ReplyThread } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { enqueueJob } from '../jobs/queue'
import { refusal } from '../lib/errors'
import { threadHasReply } from './replies'

/**
 * Dropped threads (CONTEXT.md, "Dropped thread"): the found threads the
 * classifier read and kept no reply for. The listener and the web search
 * remember each one for a while (shared `droppedKeepMs`), so a thread is read
 * and judged once, not every hour; the replies page lists them with why, and
 * the operator can draft a reply anyway.
 */

type Reader = { db: QueryCtx['db'] }

/** A found thread the classifier dropped, as a pass hands it to the store. */
export interface DroppedRead {
  externalId: string
  origin: FoundOrigin
  thread: ReplyThread
  names?: string
  fit: HeardFit
  reason: string
  snippet: boolean
}

/** How many forgotten rows one store deletes, so a store stays small however long the account went unread. */
const FORGET_PER_STORE = 50

/** How many dropped threads the replies page lists, newest first. */
const DROPPED_SHOWN = 30

/** The ids of the found threads the account dropped and still remembers: no pass reads them again. */
export async function droppedIds(ctx: Reader, accountId: Id<'accounts'>, now: number): Promise<Set<string>> {
  const rows = await ctx.db
    .query('droppedThreads')
    .withIndex('by_account_keep', (q) => q.eq('accountId', accountId).gt('keepUntil', now))
    .collect()
  return new Set(rows.map((row) => row.externalId))
}

/** Keeps what a pass dropped, each thread once per account, and forgets what is past its time. */
export async function storeDropped(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  dropped: DroppedRead[],
  args: { now: number; mock: boolean }
): Promise<void> {
  const forgotten = await ctx.db
    .query('droppedThreads')
    .withIndex('by_account_keep', (q) => q.eq('accountId', account._id).lte('keepUntil', args.now))
    .take(FORGET_PER_STORE)
  for (const row of forgotten) await ctx.db.delete(row._id)
  for (const read of dropped) {
    const fields = {
      ...read,
      droppedAt: args.now,
      keepUntil: args.now + droppedKeepMs(read.origin, account.platform),
      mock: args.mock,
    }
    // A row past its time that this store did not get to is read again like a new one, and kept anew.
    const known = await droppedRow(ctx, account._id, read.externalId)
    if (known === null) await ctx.db.insert('droppedThreads', { accountId: account._id, ...fields })
    else await ctx.db.replace(known._id, { accountId: account._id, ...fields })
  }
}

function droppedRow(ctx: Reader, accountId: Id<'accounts'>, externalId: string): Promise<Doc<'droppedThreads'> | null> {
  return ctx.db
    .query('droppedThreads')
    .withIndex('by_account_external', (q) => q.eq('accountId', accountId).eq('externalId', externalId))
    .first()
}

/** The account's dropped threads the replies page lists, newest first. */
export function droppedView(ctx: Reader, accountId: Id<'accounts'>): Promise<Doc<'droppedThreads'>[]> {
  return ctx.db
    .query('droppedThreads')
    .withIndex('by_account_dropped', (q) => q.eq('accountId', accountId))
    .order('desc')
    .take(DROPPED_SHOWN)
}

/** How many found threads the account dropped since a time: what Today says the listeners read and let pass. */
export async function droppedSince(ctx: Reader, accountId: Id<'accounts'>, since: number): Promise<number> {
  const rows = await ctx.db
    .query('droppedThreads')
    .withIndex('by_account_dropped', (q) => q.eq('accountId', accountId).gte('droppedAt', since))
    .collect()
  return rows.length
}

/** A dropped thread the operator acts on; a missing one was drafted or forgotten since the page read it. */
export async function droppedOf(ctx: Reader, droppedId: Id<'droppedThreads'>): Promise<Doc<'droppedThreads'>> {
  const row = await ctx.db.get(droppedId)
  if (!row) throw refusal('This thread is no longer on the list: it was drafted or forgotten since.')
  return row
}

/**
 * The operator wants a reply to a thread the classifier dropped: it becomes a
 * reply they asked for, written first and outside the day's budget, or one
 * that waits for their paste where only a snippet was read (Reddit without
 * its API), since the writer never drafts from a snippet. The thread keeps
 * where it was found, so the classifier reads it as an example once the
 * operator posts the reply or turns it down.
 */
export async function replyFromDropped(ctx: MutationCtx, droppedId: Id<'droppedThreads'>, now: number): Promise<Id<'replies'>> {
  const row = await droppedOf(ctx, droppedId)
  const account = await ctx.db.get(row.accountId)
  if (!account) throw new Error(`account ${row.accountId} not found`)
  if (await threadHasReply(ctx, account, row.externalId)) throw refusal('This thread already has a reply; it is on this page.')
  const replyId = await ctx.db.insert('replies', {
    accountId: account._id,
    origin: row.origin,
    inReplyTo: row.externalId,
    thread: row.thread,
    ...(row.names === undefined ? {} : { names: row.names }),
    fit: row.fit,
    status: row.snippet ? 'unread' : 'heard',
    text: '',
    operatorAsked: !row.snippet,
    heardAt: now,
    mock: row.mock,
  })
  await ctx.db.delete(row._id)
  if (!row.snippet) await enqueueJob(ctx, { kind: 'write_replies', accountId: account._id })
  return replyId
}
