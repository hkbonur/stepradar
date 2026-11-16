import {
  DISCUSSION_SIGNALS,
  SIGNAL_SOURCE_LABELS,
  isThreadSource,
  parseThreadLink,
  placeOf,
  signalFreshness,
  type DiscussionTurn,
  type SuggestionKind,
} from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import type { DiscussedSignal } from '../providers/llm/types'
import { postedLately } from './history'

/**
 * Suggestions (ADR 0006): a discussion the operator asks the agents for,
 * and the short list drawn from it. A round is one ask: it waits while the
 * agents discuss, then holds what each said and the suggestions, each on a
 * stored signal. Nothing here creates a post or a reply: the operator takes
 * a suggestion through the same paths as a signal's Make a post and Draft a
 * reply.
 */

type Reader = { db: QueryCtx['db'] }

/** What a discussion reads of one account. */
export interface DiscussionMaterial {
  /** The account's freshest signals not dismissed and not answered yet, each under the short id the agents cite it by. */
  signals: (DiscussedSignal & { signalId: Id<'signals'> })[]
  /** What the account posted lately, replies then posts, newest first, in the words that went out. */
  posted: string[]
  /** The threads a reply already waits on or went out to, by title, so none is suggested twice. */
  answered: string[]
}

/** The round the account's discussion is writing; a second ask while one runs is refused. */
export async function openRound(ctx: MutationCtx, account: Doc<'accounts'>, now: number): Promise<Id<'suggestionRounds'>> {
  const latest = await latestRound(ctx, account._id)
  if (latest?.status.kind === 'discussing')
    throw refusal('The agents are already discussing this account: their suggestions come in a minute.')
  return ctx.db.insert('suggestionRounds', {
    accountId: account._id,
    askedAt: now,
    status: { kind: 'discussing' },
    turns: [],
    suggestions: [],
    mock: false,
  })
}

export async function latestRound(ctx: Reader, accountId: Id<'accounts'>): Promise<Doc<'suggestionRounds'> | null> {
  return ctx.db
    .query('suggestionRounds')
    .withIndex('by_account', (q) => q.eq('accountId', accountId))
    .order('desc')
    .first()
}

export async function discussionMaterial(ctx: Reader, account: Doc<'accounts'>, now: number): Promise<DiscussionMaterial> {
  const listed: Doc<'signals'>[] = []
  for (const status of ['new', 'used'] as const) {
    listed.push(
      ...(await ctx.db
        .query('signals')
        .withIndex('by_account_status', (q) => q.eq('accountId', account._id).eq('status', status))
        .collect())
    )
  }
  const replies = await ctx.db
    .query('replies')
    .withIndex('by_account_status', (q) => q.eq('accountId', account._id))
    .collect()
  const live = replies.filter((reply) => reply.status !== 'skipped')
  const answered = new Set(live.map((reply) => reply.inReplyTo))
  const place = placeOf(account)
  // What a reply of this account can answer: a thread or a comment where the account takes part, by the id its link names.
  const answerable = new Map<Id<'signals'>, string>()
  for (const signal of listed) {
    if (!isThreadSource(signal.source) && signal.source !== 'comments') continue
    const link = parseThreadLink(place, signal.url)
    if (link.kind === 'link') answerable.set(signal._id, link.externalId)
  }
  const freshest = listed
    .filter((signal) => {
      const id = answerable.get(signal._id)
      return id === undefined || !answered.has(id)
    })
    .map((signal) => ({ signal, freshness: signalFreshness(signal, now) }))
    .sort((a, b) => b.freshness - a.freshness || b.signal.foundAt - a.signal.foundAt)
    .slice(0, DISCUSSION_SIGNALS)
  const [repliesPosted, postsPosted] = await Promise.all([postedLately(ctx, account._id, 'reply'), postedLately(ctx, account._id, 'post')])
  const history = await ctx.db
    .query('accountPosts')
    .withIndex('by_account_posted', (q) => q.eq('accountId', account._id))
    .order('desc')
    .take(5)
  return {
    signals: freshest.map(({ signal }, index) => ({
      signalId: signal._id,
      id: `s${index + 1}`,
      source: SIGNAL_SOURCE_LABELS[signal.source],
      thread: answerable.has(signal._id),
      title: signal.title,
      summary: signal.summary,
      ageHours: Math.max(0, Math.round((now - (signal.publishedAt ?? signal.foundAt)) / 3_600_000)),
    })),
    posted: [...repliesPosted.texts, ...postsPosted.texts, ...history.map((post) => post.parts.join('\n\n'))],
    answered: live.flatMap((reply) => (reply.thread.title === null ? [] : [reply.thread.title])),
  }
}

/** One suggestion as a round keeps it. */
export interface StoredSuggestion {
  kind: SuggestionKind
  signalId: Id<'signals'>
  title: string
  why: string
}

export async function closeRound(
  ctx: MutationCtx,
  roundId: Id<'suggestionRounds'>,
  result: { turns: DiscussionTurn[]; suggestions: StoredSuggestion[]; mock: boolean }
): Promise<void> {
  await ctx.db.patch(roundId, { status: { kind: 'ready' }, turns: result.turns, suggestions: result.suggestions, mock: result.mock })
}

export async function failRound(ctx: MutationCtx, roundId: Id<'suggestionRounds'>, error: string): Promise<void> {
  await ctx.db.patch(roundId, { status: { kind: 'failed', error } })
}

/** The operator took a suggestion (made its post, or asked for its reply): it stays listed, marked taken. */
export async function takeSuggestion(
  ctx: MutationCtx,
  roundId: Id<'suggestionRounds'>,
  signalId: Id<'signals'>,
  now: number
): Promise<void> {
  const round = await ctx.db.get(roundId)
  if (!round) throw new Error(`suggestion round ${roundId} not found`)
  if (!round.suggestions.some((suggestion) => suggestion.signalId === signalId))
    throw new Error(`round ${roundId} suggests nothing on signal ${signalId}`)
  await ctx.db.patch(roundId, {
    suggestions: round.suggestions.map((suggestion) => (suggestion.signalId === signalId ? { ...suggestion, takenAt: now } : suggestion)),
  })
}
