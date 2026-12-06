import { redditPostOf, type GooglePlace, type RequestAnswer, sameCommunity } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { enqueueJob } from '../jobs/queue'
import { providersMode } from '../lib/env'
import { mockThreadsAnswer } from '../providers/platforms/mock/ranked'
import { listens } from './budget'
import { communitiesOf, communitiesToRead } from './communities'
import { askExtension } from './requests'
import { requireWorkspace } from './workspace'

/**
 * Ranked threads (CONTEXT.md, ADR 0018): the Reddit threads Google shows on
 * its first page for a backlink search, and those the newest AI answers
 * cite. Buyers keep arriving at them from Google long after their author
 * asked, so each is read once by the extension, whole and with whether it
 * still takes replies, and heard by the listener as a thread of its own
 * origin, however old. A backlink pass reads Google; this keeps what it
 * passed by.
 */

type Reader = { db: QueryCtx['db'] }

/** How many ranked threads a pass asks the extension to read, the best placed first: a few pages more, at a person's pace. */
export const RANKED_THREADS_PER_PASS = 5

/** A Reddit thread Google showed, at its best place. */
interface RankedFound {
  externalId: string
  url: string
  title: string
  subreddit: string
  google: GooglePlace
}

/** The subreddit a Reddit link is in; null for none. */
function subredditOf(url: string): string | null {
  return /^https?:\/\/(?:[a-z]+\.)?reddit\.com\/r\/([A-Za-z0-9_]+)\//i.exec(url)?.[1] ?? null
}

/**
 * The Reddit threads in a backlink pass's answer and in the newest AI answer
 * for each AI question, each once by its post: a cited one at its place in
 * the AI Overview, as a backlink pass reads it first (ADR 0015, decision 6),
 * else at its best position.
 */
async function rankedIn(
  ctx: Reader,
  answer: Extract<RequestAnswer, { kind: 'search_google' }>,
  aiQuestions: readonly string[]
): Promise<RankedFound[]> {
  const best = new Map<string, RankedFound>()
  const consider = (url: string, title: string, google: GooglePlace) => {
    const externalId = redditPostOf(url)
    const subreddit = subredditOf(url)
    if (externalId === null || subreddit === null) return
    const known = best.get(externalId)
    // The thread's own page, which shows its comment box, where Google may link a comment under it.
    const thread = `https://www.reddit.com/r/${subreddit}/comments/${externalId.slice('t3_'.length)}/`
    if (known === undefined || (known.google.aiOverview !== true && google.position < known.google.position))
      best.set(externalId, { externalId, url: thread, title, subreddit, google })
  }
  for (const question of aiQuestions) {
    const newest = await ctx.db
      .query('aiAnswers')
      .withIndex('by_question', (q) => q.eq('question', question))
      .order('desc')
      .first()
    if (newest?.overview.kind !== 'shown') continue
    for (const [index, { title, link }] of newest.overview.citations.entries())
      if (link.kind === 'resolved') consider(link.url, title, { position: index + 1, query: question, aiOverview: true })
  }
  for (const { query, results } of answer.searches)
    for (const result of results)
      if (result.link.kind === 'resolved') consider(result.link.url, result.title, { position: result.position, query })
  return [...best.values()]
}

/**
 * The Reddit account that answers in a subreddit: the one that listens in
 * it, else the workspace's only Reddit account with a reply budget; null
 * when there is none, or several and none listens there.
 */
function answererIn(accounts: readonly Doc<'accounts'>[], subreddit: string): Doc<'accounts'> | null {
  const reddit = accounts.filter((account) => account.platform === 'reddit' && listens(account))
  const listening = reddit.find((account) => (account.listensIn ?? []).some((name) => sameCommunity(name, subreddit)))
  if (listening !== undefined) return listening
  const [only, ...others] = reddit
  return only !== undefined && others.length === 0 ? only : null
}

/**
 * Keeps the ranked threads a backlink pass's answer shows, each for good, and
 * asks the extension to read the best placed of those not read yet, at most
 * RANKED_THREADS_PER_PASS, one request per Reddit account that answers them.
 * A thread no account answers waits, unasked, for a pass that has one. In
 * mock mode the mock's threads stand in for the extension's read, answered
 * at once. Says how many it asked to read.
 */
export async function keepRankedThreads(ctx: MutationCtx, searchRequest: Doc<'requests'>, now: number): Promise<number> {
  if (searchRequest.status.kind !== 'answered' || searchRequest.status.answer.kind !== 'search_google')
    throw new Error(`request ${searchRequest._id} is no answered search of Google`)
  const workspace = await requireWorkspace(ctx)
  const waiting: { row: Doc<'rankedThreads'>; subreddit: string }[] = []
  for (const found of await rankedIn(ctx, searchRequest.status.answer, workspace.aiQuestions ?? [])) {
    const { subreddit, ...thread } = found
    const kept = await ctx.db
      .query('rankedThreads')
      .withIndex('by_external', (q) => q.eq('externalId', found.externalId))
      .first()
    if (kept !== null && kept.requestId !== null) continue
    const rowId =
      kept?._id ?? (await ctx.db.insert('rankedThreads', { workspaceId: workspace._id, ...thread, foundAt: now, requestId: null }))
    const row = await ctx.db.get(rowId)
    if (row !== null) waiting.push({ row, subreddit })
  }
  const accounts = await ctx.db
    .query('accounts')
    .withIndex('by_workspace', (q) => q.eq('workspaceId', workspace._id))
    .collect()
  const answered = waiting.flatMap(({ row, subreddit }) => {
    const account = answererIn(accounts, subreddit)
    return account === null ? [] : [{ row, accountId: account._id }]
  })
  const byAccount = new Map<Id<'accounts'>, Doc<'rankedThreads'>[]>()
  const toRead = answered.sort((a, b) => a.row.google.position - b.row.google.position).slice(0, RANKED_THREADS_PER_PASS)
  for (const { row, accountId } of toRead) byAccount.set(accountId, [...(byAccount.get(accountId) ?? []), row])
  for (const [accountId, rows] of byAccount) {
    const requestId = await askToRead(ctx, accountId, rows, now)
    for (const row of rows) await ctx.db.patch(row._id, { requestId })
  }
  return [...byAccount.values()].flat().length
}

/** Asks the extension to read ranked threads for an account, with the rules of each subreddit it has not read this week. */
async function askToRead(ctx: MutationCtx, accountId: Id<'accounts'>, rows: Doc<'rankedThreads'>[], now: number): Promise<Id<'requests'>> {
  const met = (await communitiesOf(ctx, accountId)).map((community) => community.name)
  const stale = await communitiesToRead(ctx, accountId, met, now)
  const ask = { kind: 'read_threads' as const, urls: rows.map((row) => row.url), rulesFresh: met.filter((name) => !stale.includes(name)) }
  if (providersMode() === 'real') return askExtension(ctx, accountId, ask, now)
  const requestId = await ctx.db.insert('requests', {
    accountId,
    ask,
    status: { kind: 'answered', at: now, answer: mockThreadsAnswer(rows, now) },
    createdAt: now,
  })
  await enqueueJob(ctx, { kind: 'listen', accountId, requestId })
  return requestId
}

/** Where Google shows each thread a read_threads request read, by its post's id, for the listener to keep on its reply. */
export async function rankedPlaces(ctx: Reader, requestId: Id<'requests'>): Promise<Map<string, GooglePlace>> {
  const rows = await ctx.db
    .query('rankedThreads')
    .withIndex('by_request', (q) => q.eq('requestId', requestId))
    .collect()
  return new Map(rows.map((row) => [row.externalId, row.google]))
}

/**
 * Ranked threads the listener held back, since their subreddit's rules
 * could not be read: they are forgotten, so a later pass that shows them
 * reads them again, rules and all.
 */
export async function forgetHeldBack(ctx: MutationCtx, externalIds: readonly string[]): Promise<void> {
  for (const externalId of externalIds) {
    const row = await ctx.db
      .query('rankedThreads')
      .withIndex('by_external', (q) => q.eq('externalId', externalId))
      .first()
    if (row !== null) await ctx.db.delete(row._id)
  }
}

/** The extension could not read the ranked threads it was asked for: they are forgotten, so a later pass asks again. */
export async function forgetUnread(ctx: MutationCtx, requestId: Id<'requests'>): Promise<void> {
  const rows = await ctx.db
    .query('rankedThreads')
    .withIndex('by_request', (q) => q.eq('requestId', requestId))
    .collect()
  for (const row of rows) await ctx.db.delete(row._id)
}
